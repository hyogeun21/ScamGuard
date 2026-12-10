package com.scamguard.ai.feedback;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.scamguard.ai.api.ResultController;
import com.scamguard.ai.domain.AiFeedbackRepository;
import com.scamguard.ai.domain.PlayEvaluation;
import com.scamguard.ai.domain.PlayEvaluationRepository;
import com.scamguard.ai.domain.PlaySessionRepository;
import com.scamguard.ai.feedback.client.FeedbackModelClient.ModelResponse;
import com.scamguard.ai.support.ScriptedModelClient;
import com.scamguard.ai.support.TestData;
import com.scamguard.ai.support.TestModelConfig;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Import;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest
@Import(TestModelConfig.class)
@DisplayName("AI 실패 시 기본 해설·타임아웃·중복 처리")
class FallbackAndFailureTest {
    @Autowired FeedbackService service;
    @Autowired ScriptedModelClient model;
    @Autowired TestData data;
    @Autowired AiFeedbackRepository feedbacks;
    @Autowired PlayEvaluationRepository evaluations;
    @Autowired PlaySessionRepository sessions;
    @Autowired ResultController results;
    @Autowired ApplicationEventPublisher events;
    @Autowired JsonMapper mapper;

    @BeforeEach
    void reset() {
        model.reset();
    }

    private String validResponse() {
        return mapper.writeValueAsString(Map.of(
                "summary", "공식 홈페이지와 공식 연락처 문의로 운영 여부를 확인하고 사기라고 판단했습니다.",
                "strengths", List.of("공식 홈페이지를 열어 연락처를 확인했습니다.", "공식 연락처로 운영 여부를 문의했습니다."),
                "improvements", List.of(),
                "recommendation", "금전이나 개인정보 요청은 공식 연락처로 사실을 확인한 뒤 대응하세요.",
                "preventionTips", List.of("공식 홈페이지와 연락처를 직접 확인하세요.")));
    }

    @Test
    void 정상_응답이면_AI로_저장되고_세션이_완료된다() {
        var s = data.seedSimple("JOB", "SCAM", "MEDIUM");
        model.respondText(validResponse());

        FeedbackResult r = service.generateFor(s.sessionId());

        assertThat(r.source()).isEqualTo("AI");
        assertThat(r.fallbackReason()).isNull();
        assertThat(r.feedback().getSummary()).contains("사기라고 판단");
        assertThat(feedbacks.findByEvaluationId(s.evaluationId())).get()
                .satisfies(f -> assertThat(f.getFeedbackSource()).isEqualTo("AI"));
        assertThat(sessions.findById(s.sessionId()).orElseThrow().getStatus()).isEqualTo("COMPLETED");
        assertThat(model.lastPrompt().systemScenario()).contains("id=\"JOB\"");
    }

    @Test
    void API_오류면_FALLBACK() {
        var s = data.seedSimple("SIDE", "SCAM", "EASY");
        model.respond(p -> { throw new RuntimeException("503 overloaded"); });
        FeedbackResult r = service.generateFor(s.sessionId());
        assertFallback(r, "MODEL_ERROR", s.evaluationId());
        assertThat(r.feedback().getSummary()).contains("재택부업 사기");
    }

    @Test
    void 응답_시간_초과면_제한_시간_안에_FALLBACK() {
        var s = data.seedSimple("INV", "NORMAL", "HARD");
        model.respond(p -> {
            try {
                Thread.sleep(Duration.ofSeconds(5));
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            return ScriptedModelClient.text(validResponse());
        });
        long t0 = System.currentTimeMillis();
        FeedbackResult r = service.generateFor(s.sessionId());
        long elapsed = System.currentTimeMillis() - t0;
        assertFallback(r, "TIMEOUT", s.evaluationId());
        assertThat(elapsed).isLessThan(4000);
        assertThat(r.feedback().getSummary()).contains("정상적인 상황");
    }

    @Test
    void 깨진_JSON이면_FALLBACK() {
        var s = data.seedSimple("TRAVEL", "SCAM", "HARD");
        model.respondText("{\"summary\": \"사기라고 판단했습니다\", \"strengths\": [");
        FeedbackResult r = service.generateFor(s.sessionId());
        assertFallback(r, "VALIDATION_FAILED", s.evaluationId());
        assertThat(r.violations()).containsAnyOf("NOT_PURE_JSON", "JSON_PARSE_ERROR");
    }

    @Test
    void 필수_필드가_빠지면_FALLBACK() {
        var s = data.seedSimple("JOB", "NORMAL", "EASY");
        model.respondText("{\"summary\": \"정상이라고 판단했습니다.\", \"strengths\": [], \"improvements\": []}");
        FeedbackResult r = service.generateFor(s.sessionId());
        assertFallback(r, "VALIDATION_FAILED", s.evaluationId());
        assertThat(r.violations()).contains("MISSING_FIELD:recommendation", "MISSING_FIELD:preventionTips");
    }

    @Test
    void 평가와_모순되는_내용이면_FALLBACK() {
        var s = data.seedSimple("INV", "SCAM", "MEDIUM");
        model.respondText(validResponse().replace("사기라고 판단했습니다.", "사기라고 판단했고 100점입니다."));
        FeedbackResult r = service.generateFor(s.sessionId());
        assertFallback(r, "VALIDATION_FAILED", s.evaluationId());
        assertThat(r.violations()).contains("SCORE_CHANGED");
    }

    @Test
    void 거절_또는_토큰_한도_초과면_FALLBACK() {
        var s1 = data.seedSimple("JOB", "SCAM", "HARD");
        model.respond(p -> new ModelResponse("", "refusal", "claude-opus-5-5", 10, 0, 0));
        assertFallback(service.generateFor(s1.sessionId()), "STOP_REASON_REFUSAL", s1.evaluationId());

        var s2 = data.seedSimple("JOB", "SCAM", "EASY");
        model.respond(p -> new ModelResponse("{\"summary\": \"", "max_tokens", "claude-opus-5-5", 10, 4000, 0));
        assertFallback(service.generateFor(s2.sessionId()), "STOP_REASON_MAX_TOKENS", s2.evaluationId());
    }

    @Test
    void 같은_평가에_두_번_호출해도_피드백은_1건이고_모델도_한_번만_호출된다() {
        var s = data.seedSimple("TRAVEL", "NORMAL", "MEDIUM");
        model.respondText(validResponse().replace("사기라고", "정상이라고"));
        FeedbackResult first = service.generateFor(s.sessionId());
        FeedbackResult second = service.generateFor(s.sessionId());
        assertThat(second.reused()).isTrue();
        assertThat(second.feedback().getFeedbackId()).isEqualTo(first.feedback().getFeedbackId());
        assertThat(model.calls()).isEqualTo(1);
        assertThat(feedbacks.findAll().stream().filter(f -> f.getEvaluationId().equals(s.evaluationId()))).hasSize(1);
    }

    @Test
    void 기본_평가가_없으면_AI를_호출하지_않는다() {
        assertThatThrownBy(() -> service.generateFor(UUID.randomUUID()))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("기본 평가");
        assertThat(model.calls()).isZero();
    }

    @Test
    void 결과_조회는_피드백_전에는_EVALUATING_후에는_피드백을_구분해_제공한다() {
        var s = data.seedSimple("SIDE", "NORMAL", "MEDIUM");
        var before = results.results(s.sessionId());
        assertThat(before.status()).isEqualTo("EVALUATING");
        assertThat(before.feedback()).isNull();
        assertThat(before.score()).isEqualTo(80);

        model.respond(p -> { throw new IllegalStateException("Claude API 비활성화"); });
        service.generateFor(s.sessionId());
        var after = results.results(s.sessionId());
        assertThat(after.status()).isEqualTo("COMPLETED");
        assertThat(after.actualCaseType()).isEqualTo("NORMAL");
        assertThat(after.feedback().feedbackSource()).isEqualTo("FALLBACK");
        assertThat(after.feedback().preventionTips()).isNotEmpty();
        assertThat(after.score()).isEqualTo(80);
    }

    @Test
    void 평가_완료_이벤트로_비동기_생성된다() throws InterruptedException {
        var s = data.seedSimple("INV", "SCAM", "EASY");
        model.respondText(validResponse());
        events.publishEvent(new EvaluationCompletedEvent(s.sessionId()));
        for (int i = 0; i < 50 && feedbacks.findByEvaluationId(s.evaluationId()).isEmpty(); i++) {
            Thread.sleep(100);
        }
        assertThat(feedbacks.findByEvaluationId(s.evaluationId())).isPresent();
    }

    private void assertFallback(FeedbackResult r, String reason, UUID evaluationId) {
        assertThat(r.source()).isEqualTo("FALLBACK");
        assertThat(r.fallbackReason()).isEqualTo(reason);
        assertThat(feedbacks.findByEvaluationId(evaluationId)).get()
                .satisfies(f -> assertThat(f.getFeedbackSource()).isEqualTo("FALLBACK"));
        PlayEvaluation ev = evaluations.findById(evaluationId).orElseThrow();
        assertThat(ev.getScore()).isEqualTo(80);
        assertThat(ev.isDecisionCorrect()).isTrue();
        assertThat(r.feedback().getPreventionTips()).isNotBlank();
    }
}
