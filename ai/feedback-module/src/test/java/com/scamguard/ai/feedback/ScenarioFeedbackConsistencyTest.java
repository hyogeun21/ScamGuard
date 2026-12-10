package com.scamguard.ai.feedback;

import static org.assertj.core.api.Assertions.assertThat;

import com.scamguard.ai.feedback.fallback.FallbackCommentaryProvider;
import com.scamguard.ai.feedback.model.FeedbackOutput;
import com.scamguard.ai.feedback.validation.FeedbackResponseValidator;
import com.scamguard.ai.feedback.validation.ValidationResult;
import com.scamguard.ai.support.Fixtures;
import com.scamguard.ai.support.Fixtures.Bad;
import com.scamguard.ai.support.Fixtures.Play;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

@DisplayName("시나리오별 피드백 일관성")
class ScenarioFeedbackConsistencyTest {
    private final FeedbackResponseValidator validator = new FeedbackResponseValidator(Fixtures.MAPPER);
    private final FallbackCommentaryProvider fallback = new FallbackCommentaryProvider(Fixtures.MAPPER);

    static Stream<Play> plays() {
        return Fixtures.plays().stream();
    }

    static Stream<Arguments> badResponses() {
        return Fixtures.plays().stream()
                .flatMap(p -> p.bad().stream().map(b -> Arguments.of(p.id() + " → " + b.expect(), p, b)));
    }

    @ParameterizedTest(name = "{0} 모범 응답 통과")
    @MethodSource("plays")
    void 모범_응답은_통과한다(Play p) {
        ValidationResult r = validator.validate(p.goodRaw(), p.input());
        assertThat(r.valid()).as(p.id() + " " + r.violations()).isTrue();
        if ("RISK".equals(p.behavior()) && p.input().completedChecks().isEmpty()) {
            assertThat(r.output().strengths()).isEmpty();
        }
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("badResponses")
    void 시나리오별_함정_응답은_걸러진다(String name, Play p, Bad bad) {
        ValidationResult r = validator.validate(bad.raw(), p.input());
        assertThat(r.valid()).isFalse();
        assertThat(r.violations()).as(name).contains(bad.expect());
    }

    @ParameterizedTest(name = "{0} 기본 해설")
    @MethodSource("plays")
    void 같은_입력의_기본_해설도_검증을_통과하고_정답과_일치한다(Play p) {
        FeedbackOutput out = fallback.build(p.input());
        String raw = Fixtures.MAPPER.writeValueAsString(out);
        ValidationResult r = validator.validate(raw, p.input());
        assertThat(r.valid()).as(p.id() + " " + r.violations()).isTrue();
        assertThat(out.summary()).startsWith(p.input().decisionCorrect() ? "최종 판단이 실제 결과와 일치" : "최종 판단이 실제 결과와 달랐");
        String typeWord = "SCAM".equals(p.input().caseType()) ? "사기" : "정상";
        assertThat(out.summary()).contains(typeWord);
        assertThat(out.strengths()).hasSize(Math.min(3, p.input().completedChecks().size()));
        assertThat(out.improvements()).hasSize(Math.min(3, p.input().missedChecks().size()));
    }
}
