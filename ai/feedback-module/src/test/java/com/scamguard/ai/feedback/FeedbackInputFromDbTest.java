package com.scamguard.ai.feedback;

import static org.assertj.core.api.Assertions.assertThat;

import com.scamguard.ai.domain.PlayEvaluationRepository;
import com.scamguard.ai.feedback.input.FeedbackInputAssembler;
import com.scamguard.ai.feedback.model.FeedbackInput;
import com.scamguard.ai.feedback.model.PerformedAction;
import com.scamguard.ai.feedback.prompt.PromptBuilder;
import com.scamguard.ai.feedback.prompt.PromptBundle;
import com.scamguard.ai.support.Fixtures;
import com.scamguard.ai.support.TestData;
import com.scamguard.ai.support.TestData.Event;
import com.scamguard.ai.support.TestModelConfig;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

@SpringBootTest
@Import(TestModelConfig.class)
@DisplayName("DB 행동 기반 AI 입력 구성")
class FeedbackInputFromDbTest {
    @Autowired TestData data;
    @Autowired FeedbackInputAssembler assembler;
    @Autowired PlayEvaluationRepository evaluations;
    @Autowired PromptBuilder prompts;

    private FeedbackInput assemble(TestData.Seeded s) {
        return assembler.assemble(evaluations.findById(s.evaluationId()).orElseThrow());
    }

    @Test
    void 행동_순서와_의미_확인한_사실이_입력에_들어가고_평가값은_그대로_복사된다() {
        String content = """
                {"caseSummary": "실제 기업의 채용담당자를 사칭한 비공식 서류 제출 요청 사례",
                 "evidence": [{"evidenceId": "JOB_EVIDENCE_004", "fact": "메시지의 제출 경로가 공식 제출 경로와 다름"}],
                 "messages": [{"messageId": "JOB_MSG_003", "title": "서류 제출 요청"}],
                 "computerPages": [{"pageId": "JOB_PAGE_004", "title": "서류 제출 안내", "keyFact": "서류는 공식 채용 사이트로만 접수"}],
                 "preventionTips": ["서류 제출 요청은 공식 채용 채널을 통해 확인한다."]}""";
        TestData.Seeded s = data.seed("JOB", "SCAM", "MEDIUM", content,
                List.of(new Event("OBJECT_INTERACTED", "SMARTPHONE", null, "{}"),
                        Event.of("MESSAGE_VIEWED", "JOB_MSG_003"),
                        Event.of("MESSAGE_VIEWED", "JOB_MSG_003"),
                        Event.of("OFFICIAL_INFO_VIEWED", "JOB_PAGE_004")),
                "{}", "SCAM", "REJECT_AND_REPORT", "제출 경로가 달랐습니다. 제 번호는 010-9999-8888 입니다.",
                true, 85, "[\"공식 서류 제출 경로 확인\"]", "[\"채용담당자 신원에 대한 공식 문의\"]", "[]", "SAFE_HALT");

        FeedbackInput in = assemble(s);

        assertThat(in.scenarioId()).isEqualTo("JOB");
        assertThat(in.caseType()).isEqualTo("SCAM");
        assertThat(in.caseSummary()).contains("사칭");
        assertThat(in.verifiedFacts()).singleElement()
                .satisfies(f -> assertThat(f.evidenceId()).isEqualTo("JOB_EVIDENCE_004"));
        assertThat(in.performedActions()).extracting(PerformedAction::order).containsExactly(1, 2, 4);
        assertThat(in.performedActions()).extracting(PerformedAction::eventName)
                .containsExactly("OBJECT_INTERACTED", "MESSAGE_VIEWED", "OFFICIAL_INFO_VIEWED");
        assertThat(in.performedActions().get(0).description()).contains("내부 정보를 모두 확인했다는 뜻은 아님");
        assertThat(in.performedActions().get(1).description()).contains("서류 제출 요청");
        assertThat(in.performedActions().get(2).description()).contains("서류 제출 안내", "공식 채용 사이트로만 접수");
        assertThat(in.decisionCorrect()).isTrue();
        assertThat(in.score()).isEqualTo(85);
        assertThat(in.completedChecks()).containsExactly("공식 서류 제출 경로 확인");
        assertThat(in.missedChecks()).containsExactly("채용담당자 신원에 대한 공식 문의");
        assertThat(in.outcome()).isEqualTo("SAFE_HALT");
        assertThat(in.preventionTips()).containsExactly("서류 제출 요청은 공식 채용 채널을 통해 확인한다.");
        assertThat(in.reason()).doesNotContain("010-9999-8888");
        String json = Fixtures.MAPPER.writeValueAsString(in);
        assertThat(json).doesNotContain(TestData.USER_ID.toString(), s.sessionId().toString(), "메모 원문", "scoreRules");
    }

    @Test
    void 재택부업_검수결과와_가상출금_결과는_사기판단과_구분되어_전달된다() {
        String content = """
                {"caseSummary": "출금 단계에서 추가 입금을 요구한 재택부업 사기",
                 "evidence": [],
                 "scenarioData": {"tasks": [{"taskId": "SIDE_TASK_001", "title": "첫 번째 상품·주문 데이터 검수"}],
                                  "settlements": [{"settlementId": "SIDE_SETTLEMENT_001", "title": "첫 업무 보수·정산 내역"}]},
                 "preventionTips": []}""";
        TestData.Seeded s = data.seed("SIDE", "SCAM", "HARD", content,
                List.of(new Event("TASK_SUBMITTED", "COMPUTER", "SIDE_TASK_001", "{\"reviewResult\":\"NO_ERROR\"}"),
                        Event.of("VIRTUAL_WITHDRAWAL_REQUESTED", "SIDE_SETTLEMENT_001")),
                "{\"virtualTransactionResults\": {\"SIDE_SETTLEMENT_001\": \"출금 보류: 수수료 추가 입금 요구\"}}",
                "SCAM", "REJECT_AND_REPORT", "출금하려면 돈을 더 내라고 했습니다.", true, 90,
                "[\"가상 출금 조건 확인\"]", "[]", "[]", "SAFE_HALT");

        FeedbackInput in = assemble(s);
        assertThat(in.performedActions().get(0).description())
                .contains("첫 번째 상품·주문 데이터 검수", "제출한 검수 결과: NO_ERROR", "검수 결과는 부업의 사기 여부 판단이 아님");
        assertThat(in.performedActions().get(1).description())
                .contains("실제 금융 거래·피해가 아님", "출금 보류: 수수료 추가 입금 요구");
    }

    static Stream<Arguments> allTypes() {
        return PromptBuilder.SCENARIOS.stream().flatMap(s -> Stream.of("NORMAL", "SCAM")
                .flatMap(t -> Stream.of("EASY", "MEDIUM", "HARD").map(d -> Arguments.of(s, t, d))));
    }

    @ParameterizedTest(name = "{0}/{1}/{2}")
    @MethodSource("allTypes")
    void 기본_24개_유형_모두_공통_구조로_입력과_프롬프트가_만들어진다(String scenario, String type, String difficulty) {
        FeedbackInput in = assemble(data.seedSimple(scenario, type, difficulty));
        assertThat(in.scenarioId()).isEqualTo(scenario);
        assertThat(in.caseType()).isEqualTo(type);
        assertThat(in.difficulty()).isEqualTo(difficulty);
        assertThat(in.performedActions()).hasSize(3);
        assertThat(in.performedActions().get(2).description()).contains("공식 답변");
        PromptBundle p = prompts.build(in);
        assertThat(p.systemScenario()).contains("id=\"" + scenario + "\"");
        assertThat(p.userMessage()).contains("\"difficulty\" : \"" + difficulty + "\"");
    }
}
