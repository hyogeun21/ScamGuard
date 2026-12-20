package com.scamguard.backend.feedback;

import static org.junit.jupiter.api.Assertions.*;

import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.scamguard.backend.feedback.client.*;
import com.scamguard.backend.feedback.input.EventDescriber;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler.Evaluation;
import com.scamguard.backend.feedback.prompt.PromptBuilder;
import com.scamguard.backend.feedback.validation.FeedbackResponseValidator;
import com.scamguard.backend.support.Fixtures;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.time.Duration;
import java.util.List;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.slf4j.LoggerFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.AfterEach;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ModelFeedbackGeneratorTests {
    private final FeedbackResponseValidator validator = new FeedbackResponseValidator(Fixtures.MAPPER);
    private final PromptBuilder prompts = new PromptBuilder(Fixtures.MAPPER);
    private final String mockKey = UUID.randomUUID().toString();

    private final Logger log = (Logger) LoggerFactory.getLogger(FeedbackDiagnostics.class);
    private final ListAppender<ILoggingEvent> captured = new ListAppender<>();

    @BeforeEach
    void capture() {
        captured.start();
        log.addAppender(captured);
    }

    @AfterEach
    void release() {
        log.detachAppender(captured);
        captured.stop();
        for (var entry : captured.list) {
            String line = entry.getFormattedMessage();
            assertFalse(line.contains(mockKey) || line.contains("untrusted") || line.contains("raw-input")
                    || line.contains("<play_record>") || line.contains("Authorization") || line.contains("세부 비밀"));
        }
    }

    private String diagnostic(FeedbackDiagnostics trace) {
        trace.report("JOB", "EASY", "FALLBACK");
        return captured.list.getLast().getFormattedMessage();
    }

    private AiProperties config(boolean enabled, String key, Duration timeout) {
        return new AiProperties(enabled, key, "claude-haiku-5-5", "low", 2500, timeout);
    }

    @Test
    void disabledAndMissingKeyNeverDispatch() {
        for (var config : List.of(config(false, mockKey, Duration.ofSeconds(1)),
                config(true, "", Duration.ofSeconds(1)), config(true, null, Duration.ofSeconds(1)))) {
            assertInstanceOf(DisabledFeedbackModelClient.class, new AiConfig().feedbackModelClient(config, Fixtures.MAPPER));
            var calls = new AtomicInteger();
            var generator = new ModelFeedbackGenerator(prompt -> {
                calls.incrementAndGet();
                throw new IllegalStateException();
            }, config, prompts, validator);
            var trace = new FeedbackDiagnostics();
            assertTrue(generator.generate(Fixtures.play("JOB-SCAM").input(), trace).isEmpty());
            assertTrue(diagnostic(trace).contains("outcome=" + (config.enabled() ? "KEY_MISSING" : "DISABLED")));
            assertEquals(0, calls.get());
            assertFalse(config.toString().contains(mockKey));
        }
    }

    @Test
    void sdkErrorsAreBoundedAndNotRetried() throws Exception {
        var calls = new AtomicInteger();
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var code = new AtomicInteger(200);
        byte[] sample;
        try (var in = getClass().getResourceAsStream("/fixtures/sample-messages-response.json")) {
            sample = in.readAllBytes();
        }
        server.createContext("/v1/messages", exchange -> {
            try (exchange) {
                calls.incrementAndGet();
                exchange.getRequestBody().readAllBytes();
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                if (code.get() == 200) {
                    exchange.sendResponseHeaders(200, sample.length);
                    exchange.getResponseBody().write(sample);
                } else {
                    byte[] error = ("untrusted " + mockKey).getBytes(java.nio.charset.StandardCharsets.UTF_8);
                    exchange.sendResponseHeaders(code.get(), error.length);
                    exchange.getResponseBody().write(error);
                }
            }
        });
        server.start();
        var config = config(true, mockKey, Duration.ofSeconds(12));
        var sdk = AnthropicOkHttpClient.builder().apiKey(mockKey).maxRetries(0).timeout(config.timeout())
                .baseUrl("http://127.0.0.1:" + server.getAddress().getPort()).build();
        var generator = new ModelFeedbackGenerator(new ClaudeFeedbackClient(sdk, config, Fixtures.MAPPER),
                config, prompts, validator);
        var input = Fixtures.play("JOB-SCAM").input();
        try {
            var trace = new FeedbackDiagnostics();
            assertTrue(generator.generate(input, trace).isPresent());
            trace.report("JOB", "EASY", "AI");
            var line = captured.list.getLast().getFormattedMessage();
            assertTrue(line.contains("dispatch=true provider=ACCEPTED"));
            assertTrue(line.contains("tokensInOutCacheReadWrite=612/418/3190/0 outcome=VALID"));
            assertTrue(line.matches(".*sdkMs=[0-9]+ totalMs=[0-9]+ .*"));
            assertEquals(1, calls.get());
            for (int status : List.of(401, 403, 429, 500, 503)) {
                code.set(status);
                trace = new FeedbackDiagnostics();
                assertTrue(generator.generate(input, trace).isEmpty());
                String failure = diagnostic(trace);
                assertTrue(failure.contains("dispatch=true provider=HTTP_ERROR http=" + status));
                assertTrue(failure.contains("outcome=HTTP_" + (status >= 500 ? "5XX" : status)));
            }
            assertEquals(6, calls.get());
        } finally {
            server.stop(0);
        }
        var disconnected = new FeedbackDiagnostics();
        assertTrue(generator.generate(input, disconnected).isEmpty());
        assertTrue(diagnostic(disconnected).contains("outcome=SDK_ERROR"));
    }

    @Test
    void slowOrTruncatedResponsesAreDiscarded() {
        var config = config(true, mockKey, Duration.ofMillis(150));
        var slow = new ModelFeedbackGenerator(prompt -> {
            try {
                Thread.sleep(3000);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            }
            return new FeedbackModelClient.ModelResponse(Fixtures.play("JOB-SCAM").goodRaw(), "end_turn", "fixture", 0, 0, 0, 0);
        }, config, prompts, validator);
        var play = Fixtures.play("JOB-SCAM");
        var trace = new FeedbackDiagnostics();
        assertTimeout(Duration.ofSeconds(2), () -> assertTrue(slow.generate(play.input(), trace).isEmpty()));
        assertTrue(diagnostic(trace).contains("outcome=TIMEOUT"));
        var truncated = new ModelFeedbackGenerator(prompt -> new FeedbackModelClient.ModelResponse(
                play.goodRaw(), "max_tokens", "fixture", 0, 0, 0, 0), config, prompts, validator);
        var incomplete = new FeedbackDiagnostics();
        assertTrue(truncated.generate(play.input(), incomplete).isEmpty());
        assertTrue(diagnostic(incomplete).contains("outcome=INCOMPLETE"));
    }

    @Test
    void privateContentAndUnknownFieldsAreNeverDiagnosticValues() {
        var enabled = config(true, mockKey, Duration.ofSeconds(3));
        var generator = new ModelFeedbackGenerator(prompt -> new FeedbackModelClient.ModelResponse(
                "{\"untrusted\":\"세부 비밀\"}", "end_turn", mockKey, 1, 2, 3, 4), enabled, prompts, validator);
        var trace = new FeedbackDiagnostics();
        assertTrue(generator.generate(Fixtures.play("JOB-SCAM").input(), trace).isEmpty());
        assertTrue(diagnostic(trace).contains("kind=FORMAT field=root code=UNKNOWN_FIELD rule="));
        trace = new FeedbackDiagnostics();
        assertTrue(generator.generate(null, trace).isEmpty());
        assertTrue(diagnostic(trace).contains("outcome=INPUT_ERROR"));
        var broken = new ModelFeedbackGenerator(prompt -> { throw new IllegalStateException("untrusted " + mockKey); },
                enabled, prompts, validator);
        var failed = new FeedbackDiagnostics();
        assertTrue(broken.generate(Fixtures.play("JOB-SCAM").input(), failed).isEmpty());
        failed.report("untrusted", "raw-input", "untrusted");
        assertTrue(captured.list.getLast().getFormattedMessage().contains("scenario=UNKNOWN difficulty=UNKNOWN"));
    }

    @ParameterizedTest
    @CsvSource({
            "FAQ_VIEWED,INV_FAQ_001,공식 자료 FAQ를 확인했습니다.",
            "PHONE_INQUIRY_SELECTED,INV_CALL_001,공식 문의를 했습니다.",
            "DETAIL_VIEWED,INV_PAGE_002,금융업 등록 조회를 했습니다.",
            "WORK_TASK_COMPLETED,SIDE_TASK_001,업무를 수행했습니다.",
            "INVESTMENT_TRANSACTION_VIEWED,INV_TX_001,거래 내역을 확인했습니다.",
            "INVESTMENT_POLICY_VIEWED,INV_POLICY_001,출금 정책을 확인했습니다.",
            "VIRTUAL_WITHDRAWAL_REQUESTED,INV_WITHDRAWAL,가상 출금을 요청했습니다.",
            "ATTACHMENT_VIEWED,TRAVEL_ATTACHMENT_001,첨부 자료를 확인했습니다.",
            "LODGING_DETAIL_VIEWED,TRAVEL_LODGING_001,숙소 상세 정보를 확인했습니다.",
            "PAYMENT_DETAIL_VIEWED,TRAVEL_PAYMENT_001,공식 자료에서 결제 기록을 확인했습니다.",
            "BOOKING_DETAIL_VIEWED,TRAVEL_BOOKING_001,예약 기록을 확인했습니다.",
            "BOOKING_POLICY_VIEWED,TRAVEL_POLICY_001,환불 정책을 확인했습니다.",
            "BOOKING_VERIFICATION_REQUESTED,TRAVEL_BOOKING_CHECK,가상 예약 확인 요청을 했습니다."
    })
    void specificActionsRequireTheirOwnEvidence(String event, String target, String claim) {
        var mapper = Fixtures.MAPPER;
        var content = mapper.createObjectNode().put("contentVersion","2.0").put("contentRevision","2.0.1");
        content.putArray("preventionTips").add("공식 경로를 확인하세요.");
        content.putArray("evidence").addObject().put("id","E1").put("sourceId",target)
                .put("sourceType", "PHONE_INQUIRY").put("fact","공식 답변");
        if (target.startsWith("INV_")) {
            content.putArray("computerPages").addObject().put("id", target)
                    .put("pageType", event.equals("FAQ_VIEWED") ? "FAQ" : "DETAIL").put("title", "안내");
            content.putArray("phoneInquiries").addObject().put("id", target).put("questionText", "문의 내용");
            content.putObject("investmentApp").putArray("transactions").addObject().put("id", target);
            content.putObject("investmentWithdrawalPolicy").put("id", target);
            content.putObject("investmentWithdrawalRules").put("targetId", target);
        }
        if (target.startsWith("SIDE_")) content.putArray("workTasks").addObject().put("id", target);
        if (target.startsWith("TRAVEL_")) {
            content.putArray("attachments").addObject().put("id", "TRAVEL_ATTACHMENT_001");
            content.putObject("bookingPolicy").put("id", "TRAVEL_POLICY_001");
            content.putArray("lodgingListings").addObject().put("id", "TRAVEL_LODGING_001");
            content.putObject("bookingDetails").put("id", "TRAVEL_BOOKING_001").put("bookingStatus", "CONFIRMED");
            content.putObject("paymentDetails").put("id", "TRAVEL_PAYMENT_001").put("bookingId", "TRAVEL_BOOKING_001")
                    .put("paymentStatus", "PAID");
            content.putObject("bookingVerificationRules").put("targetId", "TRAVEL_BOOKING_CHECK").put("resultStatus", "PENDING");
        }
        var evaluation = new Evaluation(target.split("_")[0], "NORMAL","EASY","2.0","NORMAL",
                "VERIFY_OFFICIAL","",true,"CORRECT",60,30,0,30,
                mapper.createArrayNode(),mapper.createArrayNode(),mapper.createArrayNode());
        var output = mapper.createObjectNode().put("summary",claim).put("recommendation","공식 경로로 확인하세요.");
        output.putArray("strengths");
        output.putArray("improvements");
        output.putArray("preventionTips").add("공식 경로를 확인하세요.");
        var assembler = new FeedbackInputAssembler();
        var none = assembler.assemble(evaluation, content, mapper.createObjectNode(), List.of());
        assertFalse(validator.validate(output.toString(),none).valid());
        String status = switch (event) {
            case "BOOKING_DETAIL_VIEWED" -> "CONFIRMED";
            case "PAYMENT_DETAIL_VIEWED" -> "PAID";
            default -> "PENDING";
        };
        var action = EventDescriber.describe(1,event,target,status);
        var seen = assembler.assemble(evaluation, content, mapper.createObjectNode(), List.of(action));
        assertTrue(validator.validate(output.toString(),seen).valid());
        assertTrue(action.description().contains(status));
        assertEquals(event.equals("PHONE_INQUIRY_SELECTED"), !seen.verifiedFacts().isEmpty());
        assertFalse(validator.validate(output.toString()+output,seen).valid());
    }
}
