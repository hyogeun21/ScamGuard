package com.scamguard.ai.api;

import com.scamguard.ai.domain.AiFeedbackRepository;
import com.scamguard.ai.domain.PlayDecisionRepository;
import com.scamguard.ai.domain.PlayEvaluation;
import com.scamguard.ai.domain.PlayEvaluationRepository;
import com.scamguard.ai.domain.PlaySession;
import com.scamguard.ai.domain.PlaySessionRepository;
import com.scamguard.ai.domain.ScenarioCaseRepository;
import com.scamguard.ai.feedback.input.JsonColumns;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@RestController
public class ResultController {
    private final PlaySessionRepository sessions;
    private final ScenarioCaseRepository cases;
    private final PlayDecisionRepository decisions;
    private final PlayEvaluationRepository evaluations;
    private final AiFeedbackRepository feedbacks;
    private final JsonMapper mapper;

    public ResultController(PlaySessionRepository sessions, ScenarioCaseRepository cases, PlayDecisionRepository decisions,
                            PlayEvaluationRepository evaluations, AiFeedbackRepository feedbacks, JsonMapper mapper) {
        this.sessions = sessions;
        this.cases = cases;
        this.decisions = decisions;
        this.evaluations = evaluations;
        this.feedbacks = feedbacks;
        this.mapper = mapper;
    }

    public record Feedback(String summary, List<String> strengths, List<String> improvements,
                           String recommendation, List<String> preventionTips, String feedbackSource) {}

    public record ResultResponse(String status, String actualCaseType, String judgment, String responseAction,
                                 boolean decisionCorrect, int score, List<String> completedChecks,
                                 List<String> missedChecks, List<String> riskActions, String outcome,
                                 Feedback feedback) {}

    @GetMapping("/api/sessions/{sessionId}/results")
    public ResultResponse results(@PathVariable UUID sessionId) {
        PlaySession session = sessions.findById(sessionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "세션 없음"));
        PlayEvaluation ev = evaluations.findBySessionId(sessionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "아직 평가가 확정되지 않았습니다"));
        var decision = decisions.findBySessionId(sessionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "최종 판단이 없습니다"));
        String caseType = cases.findById(session.getCaseId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "사례 정보가 없습니다")).getCaseType();

        Feedback feedback = feedbacks.findByEvaluationId(ev.getEvaluationId())
                .map(f -> new Feedback(f.getSummary(), JsonColumns.stringList(mapper, f.getStrengths()),
                        JsonColumns.stringList(mapper, f.getImprovements()), f.getRecommendation(),
                        JsonColumns.stringList(mapper, f.getPreventionTips()), f.getFeedbackSource()))
                .orElse(null);

        return new ResultResponse(feedback == null ? "EVALUATING" : "COMPLETED", caseType, decision.getJudgment(),
                decision.getResponseAction(), ev.isDecisionCorrect(), ev.getScore(),
                JsonColumns.stringList(mapper, ev.getCompletedChecks()), JsonColumns.stringList(mapper, ev.getMissedChecks()),
                JsonColumns.stringList(mapper, ev.getRiskActions()), ev.getOutcome(), feedback);
    }
}
