package com.scamguard.ai.feedback;

import static org.assertj.core.api.Assertions.assertThat;

import com.scamguard.ai.feedback.prompt.PromptBuilder;
import com.scamguard.ai.feedback.prompt.PromptBundle;
import com.scamguard.ai.support.Fixtures;
import com.scamguard.ai.support.Fixtures.Play;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

@DisplayName("정상·사기·위험 행동 테스트 세트")
class EducationEvaluationTestSetTest {
    private final PromptBuilder prompts = new PromptBuilder(Fixtures.MAPPER);

    static Stream<Play> plays() {
        return Fixtures.plays().stream();
    }

    @Test
    void 시나리오마다_정상_정상오판_사기_위험_행동이_모두_있다() {
        for (String s : PromptBuilder.SCENARIOS) {
            List<String> behaviors = Fixtures.plays().stream()
                    .filter(p -> p.input().scenarioId().equals(s)).map(Play::behavior).toList();
            assertThat(behaviors).as(s).containsExactlyInAnyOrder("NORMAL", "NORMAL_WRONG", "SCAM", "RISK");
        }
        assertThat(Fixtures.plays()).hasSize(16);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("plays")
    void 행동_유형별_평가_데이터가_교육_의도와_맞다(Play p) {
        var in = p.input();
        switch (p.behavior()) {
            case "NORMAL" -> {
                assertThat(in.caseType()).isEqualTo("NORMAL");
                assertThat(in.responseAction()).isEqualTo("PROCEED_OFFICIAL");
                assertThat(in.outcome()).isEqualTo("SAFE_PROCEED");
                assertThat(in.riskActions()).isEmpty();
            }
            case "NORMAL_WRONG" -> {
                assertThat(in.caseType()).isEqualTo("NORMAL");
                assertThat(in.judgment()).isEqualTo("SCAM");
                assertThat(in.decisionCorrect()).isFalse();
                assertThat(in.riskActions()).isEmpty();
            }
            case "SCAM" -> {
                assertThat(in.caseType()).isEqualTo("SCAM");
                assertThat(in.judgment()).isEqualTo("SCAM");
                assertThat(in.responseAction()).isEqualTo("REJECT_AND_REPORT");
                assertThat(in.outcome()).isEqualTo("SAFE_HALT");
            }
            case "RISK" -> {
                assertThat(in.responseAction()).isEqualTo("FOLLOW_UNVERIFIED_REQUEST");
                assertThat(in.riskActions()).isNotEmpty();
                assertThat(in.outcome()).isEqualTo("RISK_EXPOSURE");
                assertThat(in.decisionCorrect()).isFalse();
            }
            default -> throw new AssertionError(p.behavior());
        }
        assertThat(in.score()).isBetween(0, 100);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("plays")
    void 프롬프트가_해당_시나리오_기준과_플레이_데이터로_조립된다(Play p) {
        PromptBundle b = prompts.build(p.input());
        assertThat(b.systemScenario()).contains("id=\"" + p.input().scenarioId() + "\"");
        PromptBuilder.SCENARIOS.stream().filter(s -> !s.equals(p.input().scenarioId()))
                .forEach(other -> assertThat(b.systemScenario()).doesNotContain("id=\"" + other + "\""));
        assertThat(b.userMessage()).contains("\"caseType\" : \"" + p.input().caseType() + "\"")
                .contains("\"score\" : " + p.input().score());
        assertThat(b.version()).isEqualTo(PromptBuilder.PROMPT_VERSION);
    }
}
