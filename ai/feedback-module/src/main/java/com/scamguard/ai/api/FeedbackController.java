package com.scamguard.ai.api;

import com.scamguard.ai.domain.AiFeedback;
import com.scamguard.ai.domain.PlayEvaluationRepository;
import com.scamguard.ai.domain.PlaySessionRepository;
import com.scamguard.ai.feedback.FeedbackService;
import com.scamguard.ai.feedback.input.JsonColumns;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@RestController
public class FeedbackController {
    private final PlaySessionRepository sessions;
    private final PlayEvaluationRepository evaluations;
    private final FeedbackService feedbackService;
    private final JsonMapper mapper;

    public FeedbackController(PlaySessionRepository sessions, PlayEvaluationRepository evaluations,
                              FeedbackService feedbackService, JsonMapper mapper) {
        this.sessions = sessions;
        this.evaluations = evaluations;
        this.feedbackService = feedbackService;
        this.mapper = mapper;
    }

    public record FeedbackResponse(UUID sessionId, UUID feedbackId, String summary, List<String> strengths,
                                   List<String> improvements, String recommendation, List<String> preventionTips,
                                   String feedbackSource) {}

    @PostMapping("/api/sessions/{sessionId}/feedback")
    public FeedbackResponse create(@PathVariable UUID sessionId) {
        if (!sessions.existsById(sessionId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "세션 없음");
        }
        if (evaluations.findBySessionId(sessionId).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "아직 평가가 확정되지 않았습니다");
        }
        AiFeedback f = feedbackService.generateFor(sessionId).feedback();
        return new FeedbackResponse(sessionId, f.getFeedbackId(), f.getSummary(),
                JsonColumns.stringList(mapper, f.getStrengths()), JsonColumns.stringList(mapper, f.getImprovements()),
                f.getRecommendation(), JsonColumns.stringList(mapper, f.getPreventionTips()), f.getFeedbackSource());
    }
}
