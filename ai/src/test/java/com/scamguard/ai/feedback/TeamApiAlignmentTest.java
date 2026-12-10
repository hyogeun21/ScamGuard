package com.scamguard.ai.feedback;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.scamguard.ai.api.FeedbackController;
import com.scamguard.ai.domain.PlayEvaluationRepository;
import com.scamguard.ai.feedback.input.FeedbackInputAssembler;
import com.scamguard.ai.feedback.model.FeedbackInput;
import com.scamguard.ai.feedback.model.PerformedAction;
import com.scamguard.ai.support.ScriptedModelClient;
import com.scamguard.ai.support.TestData;
import com.scamguard.ai.support.TestData.Event;
import com.scamguard.ai.support.TestModelConfig;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest
@Import(TestModelConfig.class)
@DisplayName("팀 API 명세 연동")
class TeamApiAlignmentTest {
    @Autowired TestData data;
    @Autowired FeedbackInputAssembler assembler;
    @Autowired PlayEvaluationRepository evaluations;
    @Autowired FeedbackController controller;
    @Autowired ScriptedModelClient model;
    @Autowired JsonMapper mapper;

    @BeforeEach
    void reset() {
        model.reset();
    }

    private FeedbackInput assemble(TestData.Seeded s) {
        return assembler.assemble(evaluations.findById(s.evaluationId()).orElseThrow());
    }

    private TestData.Seeded seed(List<Event> events, String responseAction, String outcome) {
        return data.seed("JOB", "SCAM", "EASY", TestData.content("JOB", "SCAM", "채용 사칭 사례"), events, "{}",
                "SCAM", responseAction, "공식 제출 경로와 달라 의심했습니다.", true, 60,
                "[\"공식 제출 경로 확인\"]", "[]", "[]", outcome);
    }

    @Test
    void 확정된_이벤트_이름과_대응_코드를_그대로_전달한다() {
        FeedbackInput in = assemble(seed(List.of(
                Event.of("COMPUTER_PAGE_VIEWED", "JOB_PAGE_002"),
                Event.of("OFFICIAL_INFO_VIEWED", "JOB_PAGE_002")), "STOP_AND_REPORT", "CORRECT"));

        assertThat(in.performedActions()).extracting(PerformedAction::eventName)
                .containsExactly("COMPUTER_PAGE_VIEWED", "OFFICIAL_INFO_VIEWED");
        assertThat(in.performedActions().get(0).description()).contains("컴퓨터 일반 페이지");
        assertThat(in.responseAction()).isEqualTo("STOP_AND_REPORT");
        assertThat(in.outcome()).isEqualTo("CORRECT");
    }

    @Test
    void 이전_설계의_이름은_확정된_이름으로_바꿔_전달한다() {
        FeedbackInput in = assemble(seed(List.of(
                Event.of("WEB_PAGE_VIEWED", "JOB_PAGE_002")), "REJECT_AND_REPORT", "SAFE_HALT"));

        assertThat(in.performedActions()).extracting(PerformedAction::eventName).containsExactly("COMPUTER_PAGE_VIEWED");
        assertThat(in.responseAction()).isEqualTo("STOP_AND_REPORT");
        assertThat(seedAction("PROCEED_OFFICIAL")).isEqualTo("CONTINUE_OFFICIAL");
        assertThat(seedAction("FOLLOW_UNVERIFIED_REQUEST")).isEqualTo("SUBMIT_UNVERIFIED");
        assertThat(seedAction("VERIFY_OFFICIAL")).isEqualTo("VERIFY_OFFICIAL");
    }

    private String seedAction(String code) {
        return assemble(seed(List.of(), code, "SAFE_HALT")).responseAction();
    }

    @Test
    void 피드백_생성_API는_명세_형식으로_응답하고_다시_호출해도_같은_피드백을_준다() {
        TestData.Seeded s = data.seedSimple("JOB", "SCAM", "MEDIUM");
        model.respondText(mapper.writeValueAsString(Map.of(
                "summary", "공식 홈페이지와 공식 연락처 문의로 운영 여부를 확인하고 사기라고 판단했습니다.",
                "strengths", List.of("공식 홈페이지를 열어 연락처를 확인했습니다."),
                "improvements", List.of(),
                "recommendation", "개인정보 요청은 공식 연락처로 사실을 확인한 뒤 대응하세요.",
                "preventionTips", List.of("공식 홈페이지와 연락처를 직접 확인하세요."))));

        FeedbackController.FeedbackResponse first = controller.create(s.sessionId());
        FeedbackController.FeedbackResponse second = controller.create(s.sessionId());

        assertThat(first.sessionId()).isEqualTo(s.sessionId());
        assertThat(first.feedbackSource()).isEqualTo("AI");
        assertThat(first.strengths()).hasSize(1);
        assertThat(first.preventionTips()).isNotEmpty();
        assertThat(second.feedbackId()).isEqualTo(first.feedbackId());
        assertThat(model.calls()).isEqualTo(1);
    }

    @Test
    void 없는_세션은_404() {
        assertThatThrownBy(() -> controller.create(UUID.randomUUID()))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void 평가가_없으면_409() {
        TestData.Seeded s = data.seedSimple("TRAVEL", "NORMAL", "EASY");
        evaluations.deleteById(s.evaluationId());

        assertThatThrownBy(() -> controller.create(s.sessionId()))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
    }
}
