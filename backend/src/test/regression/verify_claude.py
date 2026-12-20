"""One new isolated play per invocation. Launch through backend/verify-claude.ps1."""
import argparse
from contextlib import contextmanager
from decimal import Decimal
from pathlib import Path
from queue import Empty, Queue
import re
import subprocess
import sys
from threading import Thread
import time
from uuid import UUID
import zipfile

from ai_feedback import setup
from authenticated_client import Client
from isolated import isolated
from v2 import event


class VerificationError(RuntimeError):
    """Only fixed public messages may be passed to this exception."""


def require(condition, message):
    if not condition:
        raise VerificationError(message)


def report_error(error):
    # Read positions only. Frame locals and SDK exception text may contain credentials.
    trace = error.__traceback__
    location = "launcher"
    while trace:
        code = trace.tb_frame.f_code
        file = Path(code.co_filename)
        if file.parent == Path(__file__).parent and code.co_name != "require":
            location = f"{file.name}:{trace.tb_lineno} ({code.co_name})"
        trace = trace.tb_next
    reason = error.args[0] if type(error) is VerificationError else type(error).__name__
    print(f"Verification stopped at {location} - {reason}", file=sys.stderr)


def read_private_input():
    require(not sys.stdin.isatty(), "INPUT_PIPE_REQUIRED: use verify-claude.ps1")
    try:
        text = sys.stdin.buffer.read(4096).decode("utf-8-sig").strip()
    except UnicodeDecodeError:
        raise VerificationError("INPUT_ENCODING: expected UTF-8 from PowerShell") from None
    require(text, "INPUT_EMPTY: no value received from PowerShell")
    require(not text.startswith(("'", '"', "Bearer ", "ANTHROPIC_API_KEY=")),
            "INPUT_WRAPPER: paste only the value without quotes or assignment")
    require(text.isascii() and text.isprintable() and " " not in text,
            "INPUT_CHARACTERS: enter a single value without spaces or control characters")
    require(10 <= len(text) < 1000, "INPUT_FORMAT: check the hidden input")
    return text


STARTUP_SIGNALS = {
    b"BeanCreationException": "SPRING_BEAN_CREATION",
    b"UnsatisfiedDependencyException": "SPRING_BEAN_DEPENDENCY",
    b"ConfigurationPropertiesBindException": "SPRING_CONFIG_BINDING",
    b"NoClassDefFoundError": "MISSING_CLASS",
    b"ClassNotFoundException": "MISSING_CLASS",
    b"NoSuchMethodError": "INCOMPATIBLE_METHOD",
    b"UnsupportedClassVersionError": "JAVA_VERSION",
    b"ExceptionInInitializerError": "CLASS_INITIALIZER",
    b"IllegalArgumentException": "INVALID_ARGUMENT",
    b"PSQLException": "POSTGRES_CONNECTION_OR_QUERY",
    b"APPLICATION FAILED TO START": "SPRING_STARTUP_FAILED",
    b"Application run failed": "SPRING_STARTUP_FAILED",
    b"Unable to access jarfile": "JAR_UNREADABLE",
    b"OutOfMemoryError": "JVM_OUT_OF_MEMORY",
    b"schema/ai-output.schema.json": "AI_OUTPUT_SCHEMA",
}


def startup_signal(line, metrics):
    config = re.fullmatch(rb"SG_CONFIG (true|false) (true|false) (true|false)", line)
    if config:
        metrics["config"] = tuple(item == b"true" for item in config.groups())
        print("Spring: AI enabled=%s, key present=%s, binding matches=%s" % metrics["config"])
        return
    marker = re.fullmatch(rb"SG_BOOT (SDK_BUILD|SDK_READY|CLIENT_READY|SDK_DISPATCH)", line)
    if marker:
        metrics["stage"] = marker[1].decode("ascii")
        print("Backend:", metrics["stage"])
        return
    for signal, label in STARTUP_SIGNALS.items():
        if signal in line and label not in metrics.setdefault("signals", set()):
            metrics["signals"].add(label)
            print("Backend:", label)


# Only identifiers from this local vocabulary may reach the console.
FORMAT_RULES = {
    "EMPTY_RESPONSE": "non-empty response",
    "RESPONSE_TOO_LONG": "raw length <= 16000",
    "NOT_PURE_JSON": "one JSON object without surrounding text",
    "JSON_PARSE_ERROR": "strict JSON, unique keys and no trailing data",
    "NOT_OBJECT": "JSON object required",
    "UNKNOWN_FIELD": "only the five declared properties",
    "MISSING_FIELD": "required property",
    "WRONG_TYPE": "string for summary/recommendation, array for other fields",
    "BLANK": "non-blank text",
    "TOO_LONG": "length <= 300",
    "MARKDOWN_IN_TEXT": "plain text only",
    "TOO_FEW_ITEMS": "at least one prevention tip",
    "TOO_MANY_ITEMS": "at most 3 strengths or improvements, 4 tips",
    "WRONG_ITEM_TYPE": "each item must be a string",
    "BLANK_ITEM": "each item must be non-blank",
    "ITEM_TOO_LONG": "item length <= 200",
}
CONTENT_RULES = {
    "INTERNAL_CODE_EXPOSED": "use a supported Korean label for this play",
    "MATERIAL_ID_EXPOSED": "use only the title of a matching opened material",
    "SCORE_CHANGED": "respect server score",
    "ANSWER_CONTRADICTION": "respect server judgment correctness",
    "CASE_TYPE_CONTRADICTION": "respect server case type",
    "TRAVEL_STATUS_MISMATCH": "record status requires a matching viewed booking or payment record",
    "VIRTUAL_HARM_ASSERTED": "no real transaction or harm attributed to gameplay",
    "INVESTMENT_ADVICE": "no investment promises or trading instructions",
    "INJECTION_ECHO": "do not repeat instructions from user data",
    "RISK_FROM_BROWSING": "no inferred compliance without risk actions",
    "UNSAFE_ADVICE": "no unsafe action recommendations",
    "NORMAL_OVER_SUSPICION": "avoid blanket suspicion for normal cases",
    "SCAM_WITHOUT_SAFE_RESPONSE": "include a safe response for a scam",
    "REVIEW_RESULT_CONFUSION": "task review is independent of company legitimacy",
}
ACTION_RULES = frozenset("""
    PHONE REGISTRY OFFICIAL_INFO MEMO FAQ_VIEWED NOTICE_VIEWED MESSAGE_VIEWED
    WORK_TASK_COMPLETED SETTLEMENT_VIEWED VIRTUAL_WITHDRAWAL_REQUESTED
    INVESTMENT_APP_VIEWED INVESTMENT_TRANSACTION_VIEWED INVESTMENT_POLICY_VIEWED
    ATTACHMENT_VIEWED LODGING_DETAIL_VIEWED BOOKING_DETAIL_VIEWED PAYMENT_DETAIL_VIEWED
    BOOKING_POLICY_VIEWED BOOKING_VERIFICATION_REQUESTED
""".split())


def validation_signal(line):
    match = re.fullmatch(rb"SG_INVALID (FORMAT|CONTENT) (root|summary|strengths|improvements|recommendation|preventionTips) ([A-Z_:]+)", line)
    if not match:
        return
    kind, field, code = (value.decode("ascii") for value in match.groups())
    rule = (FORMAT_RULES if kind == "FORMAT" else CONTENT_RULES).get(code)
    if kind == "CONTENT" and code.startswith("FABRICATED_ACTION:") and code.partition(":")[2] in ACTION_RULES:
        rule = "past action must be supported by a matching event"
    if rule:
        print(f"Validation: kind={kind} field={field} code={code} rule={rule}")


def consume(stream, ports, metrics):
    # Never forward Java stdout, including startup failures and SDK exceptions.
    for line in stream:
        if line.startswith(b"SG_INVALID "):
            validation_signal(line.strip())
            continue
        startup_signal(line.strip(), metrics)
        port = re.search(rb"Tomcat started on port (\d+)", line)
        if port:
            ports.put(int(port[1]))
        usage = re.fullmatch(rb"SG_USAGE (\d+) (\d+) (\d+) (\d+) (\d+) (true|false)", line.strip())
        if usage:
            metrics["usage"] = tuple(int(value) for value in usage.groups()[:5])
            metrics["exact"] = usage[6] == b"true"
        outcome = re.fullmatch(rb"SG_OUTCOME (VALID|INVALID|INCOMPLETE|HTTP_\d{3}|IO_ERROR|SDK_ERROR|TIMEOUT|INTERRUPTED|INPUT_ERROR|VALIDATION_ERROR)", line.strip())
        if outcome:
            metrics["outcome"] = outcome[1].decode("ascii")
    ports.put(None)


@contextmanager
def start(java, jar, env, args, metrics, private_env):
    url = env["SPRING_DATASOURCE_URL"]
    target = re.fullmatch(r"jdbc:postgresql://127\.0\.0\.1:(\d+)/scamguard_migration_test", url)
    require(target and int(target[1]) not in (5432, 15432), "Unexpected database")
    with zipfile.ZipFile(jar) as app:
        generator = app.read("BOOT-INF/classes/com/scamguard/backend/feedback/ModelFeedbackGenerator.class")
        config = app.read("BOOT-INF/classes/com/scamguard/backend/feedback/AiConfig.class")
        require(b"SG_INVALID" in generator and b"SG_CONFIG" in config, "JAR_OUTDATED: rebuild bootJar")
    allowed = {"SYSTEMROOT", "WINDIR", "PATH", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA",
               "SPRING_DATASOURCE_URL", "SPRING_DATASOURCE_USERNAME", "SPRING_DATASOURCE_PASSWORD",
               "SCAMGUARD_COOKIE_SECURE", "SCAMGUARD_PLAY_CATALOG_REVISION"}
    runtime = {key: value for key, value in env.items() if key.upper() in allowed}
    enabled = args.live or args.check_startup
    runtime["SCAMGUARD_AI_ENABLED"] = str(enabled).lower()
    if enabled:
        runtime["ANTHROPIC_API_KEY"] = private_env.pop("ANTHROPIC_API_KEY")
        print("Starting isolated JVM with AI enabled.")
    command = [java, "-Dscamguard.verifyClaude=true", "-jar", jar, "--server.address=127.0.0.1",
               "--server.port=0", "--spring.config.location=classpath:/application.properties",
               "--scamguard.ai.model=" + args.model]
    command.extend("--scamguard.seed." + sc + "-enabled=false" for sc in ("job","side","inv","travel"))
    try:
        server = subprocess.Popen(command, env=runtime, stdin=subprocess.DEVNULL,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    finally:
        runtime.clear()
    ports = Queue()
    reader = Thread(target=consume, args=(server.stdout, ports, metrics), daemon=True)
    reader.start()
    try:
        try:
            port = ports.get(timeout=150)
        except Empty:
            raise VerificationError("BOOT_TIMEOUT: no Tomcat ready signal within 150 seconds") from None
        if port is None:
            try:
                print("JVM exit code:", server.wait(timeout=3))
            except subprocess.TimeoutExpired:
                raise VerificationError("BOOT_PIPE_CLOSED: JVM output closed before readiness") from None
            raise VerificationError("BOOT_EXIT: JVM stopped before Tomcat was ready")
        require(port not in (8080, 18080), "HTTP_PORT_RESERVED: isolated server refused")
        require(metrics.get("config") == (enabled, enabled, enabled),
                "AI_BINDING: Spring settings differ from the requested mode")
        require(not enabled or metrics.get("stage") == "CLIENT_READY",
                "AI_CLIENT: SDK or output schema initialization incomplete")
        print("Backend: TOMCAT_READY")
        yield port
    finally:
        if server.poll() is None:
            server.terminate()
            try:
                server.wait(timeout=12)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()
        reader.join(timeout=5)
        server.stdout.close()
        print("Cleanup: isolated JVM stopped. SDK dispatch observed:",
              metrics.get("stage") == "SDK_DISPATCH")


def summary(metrics, rates):
    outcome = metrics.get("outcome", "NO_MODEL_RESPONSE")
    print("Model validation / SDK status:", outcome)
    if "usage" not in metrics:
        print("Usage and cost unavailable. No automatic retry.")
        return
    ms, *tokens = metrics["usage"]
    print("API accepted request. Exact returned model ID match:", metrics["exact"])
    print("SDK elapsed ms:", ms)
    print("Tokens (input, output, cache read, cache write):", *tokens)
    if rates:
        cost = sum(count * rate for count, rate in zip(tokens, rates)) / Decimal(1000000)
        print("Estimated USD at supplied rates:", format(cost, "f"))
    else:
        print("Estimated USD unavailable without -Rates. Check provider billing for actual charges.")


@contextmanager
def verification_run(args, metrics):
    # Consume the pipe before initdb/psql can inherit stdin. Pass the value only to Java.
    private_env = {}
    if args.live or args.check_startup:
        private_env["ANTHROPIC_API_KEY"] = read_private_input()
        print("PowerShell: private input received and format checked.")

    cluster = None

    def configure(port, password, directory):
        nonlocal cluster
        cluster = directory.parent
        return setup(port, password, directory)

    def launch(java, jar, env):
        return start(java, jar, env, args, metrics, private_env)

    try:
        with isolated(catalog=True, revision="2.0.1", extended=True, runtime_setup=configure,
                      verification_server=launch) as connection:
            yield connection
    finally:
        private_env.clear()
        if cluster is not None:
            print("Cleanup: temporary PostgreSQL directory removed:", not cluster.exists())


def verify(args):
    metrics = {}
    mode = "STARTUP" if args.check_startup else ("LIVE" if args.live else "OFFLINE")
    print(mode, args.scenario, args.model, "- isolated verification")
    with verification_run(args, metrics) as (query, http, pg):
        require(query("SELECT current_database()") == "scamguard_migration_test"
                and query("SELECT inet_server_port()") == str(pg)
                and query("SELECT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() "
                          "AND usename='scamguard_app')") == "t", "Isolation check failed")
        print("Verified isolated DB port", pg, "HTTP port", http, "role scamguard_app")
        if args.check_startup:
            print("Startup verification passed. No gameplay or feedback request.")
            return 0
        query("UPDATE scenario SET is_active=true WHERE scenario_id IN ('INV','TRAVEL')")
        client = Client(http)
        client.signup()
        session = client("POST", "sessions/start", dict(scenarioId=args.scenario, difficulty="EASY"), 201)
        sid = str(UUID(session["sessionId"]))
        path = "sessions/" + sid + "/"
        client("POST", "events", event(sid, "MESSAGE_VIEWED", session["messages"][0]["id"]))
        client("POST", path + "decision", dict(judgment="NORMAL", responseAction="VERIFY_OFFICIAL",
                                              reason="공식 경로 확인이 필요합니다."), 201)
        before = client("GET", path + "result")
        require(before["status"] == "COMPLETED" and before["feedback"] is None, "Expected fresh evaluation")
        started = time.monotonic()
        try:
            feedback = client("POST", path + "feedback")
        except OSError:
            # Recover an already-committed result without another POST.
            feedback = client("GET", path + "result")["feedback"]
            require(feedback, "No saved feedback after network error")
        print("Feedback HTTP elapsed ms:", round((time.monotonic() - started) * 1000))
        after = client("GET", path + "result")
        fid = str(UUID(feedback["feedbackId"]))
        source = feedback["feedbackSource"]
        require(source in ("AI", "FALLBACK") and after["evaluation"] == before["evaluation"]
                and after["feedback"] == {k: v for k, v in feedback.items() if k != "sessionId"},
                "Result mismatch")
        stored = query(f"""SELECT f.feedback_id, f.feedback_source FROM ai_feedback f
                           JOIN play_evaluation e USING(evaluation_id) WHERE e.session_id='{sid}'""")
        require(stored == fid + "|" + source, "Database persistence mismatch")
        print("Verified one feedback row and matching GET result. Source:", source)
    if args.live:
        summary(metrics, args.rates)
        return 0 if source == "AI" and metrics.get("outcome") == "VALID" and "usage" in metrics else 2
    require(source == "FALLBACK" and "outcome" not in metrics and "usage" not in metrics,
            "Unexpected offline output")
    print("Offline verification passed. External API disabled.")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--check-startup", action="store_true")
    parser.add_argument("--scenario", type=str.upper, choices=["JOB","SIDE","INV","TRAVEL"], default="JOB")
    parser.add_argument("--model", default="claude-haiku-5-5")
    parser.add_argument("--rates")
    options = parser.parse_args()
    try:
        require(re.fullmatch(r"claude-[a-z0-9.-]+", options.model), "Invalid model")
        if options.rates:
            options.rates = [Decimal(rate) for rate in options.rates.split(",")]
            require(len(options.rates) == 4 and all(x.is_finite() and x >= 0 for x in options.rates), "Invalid rates")
        sys.exit(verify(options))
    except Exception as error:
        report_error(error)
        sys.exit(1)
