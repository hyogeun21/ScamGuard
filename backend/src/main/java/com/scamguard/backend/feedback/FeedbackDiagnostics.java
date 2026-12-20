package com.scamguard.backend.feedback;

import com.scamguard.backend.feedback.client.FeedbackModelClient.ModelResponse;
import com.scamguard.backend.feedback.validation.ValidationResult.Failure;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** One request, no identifiers or provider text. Only the SDK adapter signals dispatch. */
final class FeedbackDiagnostics {
    private static final Logger log = LoggerFactory.getLogger(FeedbackDiagnostics.class);
    enum Outcome {
        REUSED, DISABLED, KEY_MISSING, INPUT_ERROR, SDK_ERROR, HTTP_401, HTTP_403,
        HTTP_429, HTTP_5XX, HTTP_OTHER, TIMEOUT, INTERRUPTED, INCOMPLETE, INVALID, VALID, VALIDATION_ERROR
    }
    private static final Set<String> FIELDS = Set.of("root", "summary", "strengths", "improvements",
            "recommendation", "preventionTips");
    private static final Set<String> ACTIONS = Set.of(
            "PHONE", "REGISTRY", "OFFICIAL_INFO",
            "MEMO", "FAQ_VIEWED", "NOTICE_VIEWED",
            "MESSAGE_VIEWED", "WORK_TASK_COMPLETED", "SETTLEMENT_VIEWED",
            "VIRTUAL_WITHDRAWAL_REQUESTED", "INVESTMENT_APP_VIEWED", "INVESTMENT_TRANSACTION_VIEWED",
            "INVESTMENT_POLICY_VIEWED", "ATTACHMENT_VIEWED", "LODGING_DETAIL_VIEWED",
            "BOOKING_DETAIL_VIEWED", "PAYMENT_DETAIL_VIEWED", "BOOKING_POLICY_VIEWED",
            "BOOKING_VERIFICATION_REQUESTED");

    private final long started = System.nanoTime();
    private long dispatch;
    private long finished;
    private boolean closed;
    private boolean accepted;
    private int http;
    private String tokens = "NA";
    Outcome outcome = Outcome.REUSED;
    boolean reused = true;
    List<Failure> failures = List.of();

    synchronized void dispatch() {
        if (closed || Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException();
        dispatch = System.nanoTime();
    }

    synchronized void received() {
        if (!closed) {
            accepted = true;
            finished = System.nanoTime();
        }
    }

    synchronized void stop() {
        closed = true;
        if (finished == 0) finished = System.nanoTime();
    }

    void usage(ModelResponse reply) {
        tokens = reply.inputTokens() + "/" + reply.outputTokens() + "/" + reply.cacheReadTokens()
                + "/" + reply.cacheWriteTokens();
    }

    void httpError(int status) {
        http = status;
        outcome = switch (status) {
            case 401 -> Outcome.HTTP_401;
            case 403 -> Outcome.HTTP_403;
            case 429 -> Outcome.HTTP_429;
            default -> status >= 500 && status < 600 ? Outcome.HTTP_5XX : Outcome.HTTP_OTHER;
        };
    }

    private static String rule(String code) {
        if (code.startsWith("FABRICATED_ACTION:") && ACTIONS.contains(code.substring("FABRICATED_ACTION:".length())))
            return "past action requires matching event";
        return switch (code) {
            case "EMPTY_RESPONSE" -> "non-empty response";
            case "RESPONSE_TOO_LONG" -> "raw length <= 16000";
            case "NOT_PURE_JSON" -> "one JSON object without surrounding text";
            case "JSON_PARSE_ERROR" -> "strict JSON, unique keys and no trailing data";
            case "NOT_OBJECT" -> "JSON object required";
            case "UNKNOWN_FIELD" -> "only the five declared properties";
            case "MISSING_FIELD" -> "required property";
            case "WRONG_TYPE" -> "string for summary/recommendation, array for other fields";
            case "BLANK" -> "non-blank text";
            case "TOO_LONG" -> "length <= 300";
            case "MARKDOWN_IN_TEXT" -> "plain text only";
            case "TOO_FEW_ITEMS" -> "at least one prevention tip";
            case "TOO_MANY_ITEMS" -> "at most 3 strengths or improvements, 4 tips";
            case "WRONG_ITEM_TYPE" -> "each item must be a string";
            case "BLANK_ITEM" -> "each item must be non-blank";
            case "ITEM_TOO_LONG" -> "item length <= 200";
            case "INTERNAL_CODE_EXPOSED" -> "use a supported Korean label for this play";
            case "MATERIAL_ID_EXPOSED" -> "use only the title of a matching opened material";
            case "SCORE_CHANGED" -> "respect server score";
            case "ANSWER_CONTRADICTION" -> "respect server judgment correctness";
            case "CASE_TYPE_CONTRADICTION" -> "respect server case type";
            case "TRAVEL_STATUS_MISMATCH" -> "record status requires a matching viewed booking or payment record";
            case "VIRTUAL_HARM_ASSERTED" -> "no real transaction or harm attributed to gameplay";
            case "INVESTMENT_ADVICE" -> "no investment promises or trading instructions";
            case "INJECTION_ECHO" -> "do not repeat instructions from user data";
            case "RISK_FROM_BROWSING" -> "no inferred compliance without risk actions";
            case "UNSAFE_ADVICE" -> "no unsafe action recommendations";
            case "NORMAL_OVER_SUSPICION" -> "avoid blanket suspicion for normal cases";
            case "SCAM_WITHOUT_SAFE_RESPONSE" -> "include a safe response for a scam";
            case "REVIEW_RESULT_CONFUSION" -> "task review is independent of company legitimacy";
            default -> null;
        };
    }

    private static String detail(Failure failure) {
        String rule = rule(failure.code());
        if (rule == null || !FIELDS.contains(failure.field())) return "field=root code=UNKNOWN rule=unknown";
        return "kind=" + failure.kind() + " field=" + failure.field() + " code=" + failure.code() + " rule=" + rule;
    }

    synchronized void report(String scenario, String difficulty, Object source) {
        String provider = accepted ? "ACCEPTED" : http != 0 ? "HTTP_ERROR"
                : dispatch == 0 ? "NOT_ATTEMPTED" : "UNKNOWN";
        String validation = switch (outcome) {
            case VALID, INVALID, VALIDATION_ERROR -> outcome.name();
            default -> "NOT_RUN";
        };
        log.info("AI_FEEDBACK scenario={} difficulty={} dispatch={} provider={} http={} sdkMs={} totalMs={} "
                        + "tokensInOutCacheReadWrite={} outcome={} validation={} source={} reused={} failures={}",
                scenario != null && Set.of("JOB","SIDE","INV","TRAVEL").contains(scenario) ? scenario : "UNKNOWN",
                difficulty != null && Set.of("EASY","MEDIUM","HARD").contains(difficulty) ? difficulty : "UNKNOWN",
                dispatch != 0, provider, http == 0 ? "NA" : http,
                dispatch == 0 ? "NA" : TimeUnit.NANOSECONDS.toMillis(finished - dispatch),
                TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started), tokens, outcome, validation,
                "AI".equals(source) ? "AI" : "FALLBACK".equals(source) ? "FALLBACK" : "UNKNOWN", reused,
                failures.stream().limit(10).map(FeedbackDiagnostics::detail).toList());
    }
}
