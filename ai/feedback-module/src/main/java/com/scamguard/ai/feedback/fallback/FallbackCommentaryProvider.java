package com.scamguard.ai.feedback.fallback;

import com.scamguard.ai.feedback.model.FeedbackInput;
import com.scamguard.ai.feedback.model.FeedbackOutput;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
public class FallbackCommentaryProvider {
    private final JsonNode templates;

    public FallbackCommentaryProvider(JsonMapper mapper) {
        try (InputStream in = new ClassPathResource("fallback/fallback-commentary.json").getInputStream()) {
            this.templates = mapper.readTree(in);
        } catch (IOException e) {
            throw new IllegalStateException("기본 해설 파일을 읽을 수 없음", e);
        }
    }

    public FeedbackOutput build(FeedbackInput in) {
        JsonNode t = templates.path(String.valueOf(in.scenarioId())).path(String.valueOf(in.caseType()));
        if (t.isMissingNode()) {
            t = templates.path("DEFAULT").path("SCAM".equals(in.caseType()) ? "SCAM" : "NORMAL");
        }
        String verdict = in.decisionCorrect()
                ? "최종 판단이 실제 결과와 일치했습니다. "
                : "최종 판단이 실제 결과와 달랐습니다. ";
        String summary = verdict + t.path("summary").asString();

        List<String> strengths = in.completedChecks().stream().limit(3)
                .map(c -> "수행한 검증으로 인정됨: " + c).toList();
        List<String> improvements = in.missedChecks().stream().limit(3)
                .map(c -> "다음에는 이 확인 절차도 진행해 보세요: " + c).toList();

        List<String> tips = new ArrayList<>();
        in.preventionTips().stream().filter(s -> s != null && !s.isBlank()).limit(4).forEach(tips::add);
        if (tips.isEmpty()) {
            t.path("defaultTips").forEach(n -> tips.add(n.asString()));
        }
        return new FeedbackOutput(summary, strengths, improvements, t.path("recommendation").asString(),
                tips.subList(0, Math.min(4, tips.size())));
    }
}
