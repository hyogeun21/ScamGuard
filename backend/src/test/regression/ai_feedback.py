"""Exercise the test-only model on a disposable PostgreSQL cluster, then restart the real JAR."""
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import time

from psycopg.types.json import Jsonb
from authenticated_client import Client
import db_roles as roles
from inv_travel import catalog
from ui_reader import install_both_revisions
from isolated import isolated


credentials = {role: secrets.token_urlsafe(32) for role in (roles.APP, roles.READER)}


def setup(port, password, directory):
    runtime = install_both_revisions(port, password, directory, credentials)
    with roles.connect(port, roles.ADMIN, password) as admin:
        for _, case, uid in catalog():
            admin.execute("""
                INSERT INTO scenario_case(case_id,scenario_id,case_type,difficulty,content,evaluation_rules)
                VALUES (%s,%s,%s,%s,%s,%s)
                """, (uid, case["scenarioId"], case["caseType"], case["difficulty"],
                      Jsonb(case["content"]), Jsonb(case["evaluationRules"])))
    return runtime


def verify(env, port, stop):
    api = Client(port)
    account = api.signup()
    session = api("POST", "sessions/start", dict(scenarioId="JOB", difficulty="EASY"), 201)
    path = "sessions/" + session["sessionId"] + "/"
    api("POST", path + "decision", dict(judgment="NORMAL", responseAction="VERIFY_OFFICIAL",
                                        reason="공식 확인"), 201)
    feedback = api("POST", path + "feedback")
    assert feedback["feedbackSource"] == "FALLBACK"
    stop()
    runtime = {k: v for k, v in env.items() if k not in ("PGPASSWORD", "ANTHROPIC_API_KEY")}
    runtime["SCAMGUARD_AI_ENABLED"] = "false"
    subprocess.run(["cmd.exe", "/c", "gradlew.bat", "--console=plain", "test", "--tests", "*FeedbackPipelineTests",
                    "--rerun-tasks"], cwd="backend", check=True, env=dict(runtime, SCAMGUARD_AI_CATALOG_TEST="true"))
    jar, = [p for p in Path("backend/build/libs").glob("*.jar") if not p.name.endswith("-plain.jar")]
    with tempfile.TemporaryDirectory() as folder:
        log = Path(folder) / "restart.log"
        with log.open("wb") as output, subprocess.Popen(
                [Path(env["JAVA_HOME"]) / "bin/java.exe", "-jar", jar, "--server.address=127.0.0.1",
                 "--server.port=0", "--scamguard.ai.enabled=false", "--scamguard.seed.job-enabled=false",
                 "--scamguard.seed.side-enabled=false", "--scamguard.seed.inv-enabled=false",
                 "--scamguard.seed.travel-enabled=false"], env=runtime, stdout=output, stderr=subprocess.STDOUT) as server:
            try:
                for _ in range(240):
                    match = re.search(r"Tomcat started on port (\d+)", log.read_text("utf8", errors="replace"))
                    if match:
                        break
                    assert server.poll() is None
                    time.sleep(0.5)
                assert match and int(match[1]) != 8080
                restarted = Client(int(match[1]))
                restarted.token()
                restarted("POST", "auth/login", {key: account[key] for key in ("loginId", "password")})
                restarted.token()
                assert restarted("GET", path + "result")["feedback"]["feedbackId"] == feedback["feedbackId"]
                assert restarted("POST", path + "feedback") == feedback
                print("Saved feedback restored after JAR restart and fresh login.")
            finally:
                server.terminate()


if __name__ == "__main__":
    with isolated(catalog=True, revision="2.0.1", extended=True, runtime_setup=setup, on_ready=verify) as (query, _, pg):
        assert query("SELECT count(*) FROM ai_feedback WHERE feedback_source='AI'") == "220"
        assert query("SELECT count(*) FROM ai_feedback WHERE feedback_source='FALLBACK'") == "10"
        with roles.connect(pg, roles.READER, credentials[roles.READER]) as reader:
            assert reader.execute("SHOW transaction_read_only").fetchone()[0] == "on"
            counts = reader.execute("SELECT feedback_source,count(*) FROM scamguard_analysis.ai_feedback GROUP BY 1")
            assert dict(counts.fetchall()) == {"AI": 220, "FALLBACK": 10}
        print("72 cases x 3 investigation paths, single-flight generation and fallback verified.")
