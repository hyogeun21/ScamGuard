package com.scamguard.ai.feedback.input;

import com.scamguard.ai.domain.ActionEvent;
import com.scamguard.ai.domain.ActionEventRepository;
import com.scamguard.ai.domain.PlayDecision;
import com.scamguard.ai.domain.PlayDecisionRepository;
import com.scamguard.ai.domain.PlayEvaluation;
import com.scamguard.ai.domain.PlaySession;
import com.scamguard.ai.domain.PlaySessionRepository;
import com.scamguard.ai.domain.PlaySessionStateRepository;
import com.scamguard.ai.domain.ScenarioCase;
import com.scamguard.ai.domain.ScenarioCaseRepository;
import com.scamguard.ai.feedback.model.FeedbackInput;
import com.scamguard.ai.feedback.model.PerformedAction;
import com.scamguard.ai.feedback.model.VerifiedFact;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
public class FeedbackInputAssembler {
    public static final int MAX_ACTIONS = 40;

    private final ScenarioCaseRepository caseRepository;
    private final PlaySessionRepository sessionRepository;
    private final PlaySessionStateRepository stateRepository;
    private final ActionEventRepository eventRepository;
    private final PlayDecisionRepository decisionRepository;
    private final JsonMapper mapper;

    public FeedbackInputAssembler(ScenarioCaseRepository caseRepository, PlaySessionRepository sessionRepository,
                                  PlaySessionStateRepository stateRepository, ActionEventRepository eventRepository,
                                  PlayDecisionRepository decisionRepository, JsonMapper mapper) {
        this.caseRepository = caseRepository;
        this.sessionRepository = sessionRepository;
        this.stateRepository = stateRepository;
        this.eventRepository = eventRepository;
        this.decisionRepository = decisionRepository;
        this.mapper = mapper;
    }

    @Transactional(readOnly = true)
    public FeedbackInput assemble(PlayEvaluation evaluation) {
        UUID sessionId = evaluation.getSessionId();
        PlaySession session = sessionRepository.findById(sessionId)
                .orElseThrow(() -> new IllegalStateException("play_session 없음: " + sessionId));
        ScenarioCase sc = caseRepository.findById(session.getCaseId())
                .orElseThrow(() -> new IllegalStateException("scenario_case 없음: " + session.getCaseId()));
        PlayDecision decision = decisionRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new IllegalStateException("play_decision 없음: " + sessionId));

        JsonNode content = JsonColumns.read(mapper, sc.getContent());
        JsonNode state = stateRepository.findById(sessionId)
                .map(s -> JsonColumns.read(mapper, s.getStateData()))
                .orElse(mapper.createObjectNode());

        return new FeedbackInput(
                sc.getScenarioId(),
                sc.getCaseType(),
                sc.getDifficulty(),
                text(content, "caseSummary"),
                verifiedFacts(content),
                performedActions(eventRepository.findBySessionIdOrderBySequenceNoAsc(sessionId), content, state),
                JsonColumns.stringList(mapper, evaluation.getCompletedChecks()),
                JsonColumns.stringList(mapper, evaluation.getMissedChecks()),
                JsonColumns.stringList(mapper, evaluation.getRiskActions()),
                decision.getJudgment(),
                ReasonSanitizer.sanitize(decision.getReason()),
                EventCodes.responseAction(decision.getResponseAction()),
                evaluation.isDecisionCorrect(),
                evaluation.getScore(),
                evaluation.getOutcome(),
                preventionTips(content));
    }

    private List<VerifiedFact> verifiedFacts(JsonNode content) {
        List<VerifiedFact> facts = new ArrayList<>();
        JsonNode evidence = content.get("evidence");
        if (evidence != null && evidence.isArray()) {
            for (JsonNode e : evidence) {
                String id = text(e, "evidenceId");
                String fact = text(e, "fact");
                if (fact != null) {
                    facts.add(new VerifiedFact(id, fact));
                }
            }
        }
        return facts;
    }

    private List<PerformedAction> performedActions(List<ActionEvent> events, JsonNode content, JsonNode state) {
        ContentIndex index = new ContentIndex(content);
        JsonNode tx = state.path("virtualTransactionResults");
        Set<String> seen = new HashSet<>();
        List<PerformedAction> out = new ArrayList<>();
        int order = 0;
        for (ActionEvent ev : events) {
            order++;
            String eventName = EventCodes.event(ev.getEventName());
            String target = ev.getTargetId() != null ? ev.getTargetId() : ev.getObjectId();
            if (!seen.add(eventName + "|" + target)) {
                continue;
            }
            JsonNode eventData = JsonColumns.read(mapper, ev.getEventData());
            String txResult = target != null && tx.has(target) ? tx.get(target).asString() : null;
            String desc = EventDescriber.describe(eventName, index.find(target).orElse(null), eventData, txResult);
            out.add(new PerformedAction(order, eventName, target, desc));
        }
        return trim(out);
    }

    static List<PerformedAction> trim(List<PerformedAction> actions) {
        if (actions.size() <= MAX_ACTIONS) {
            return actions;
        }
        List<PerformedAction> kept = new ArrayList<>(actions.stream()
                .filter(a -> !"OBJECT_INTERACTED".equals(a.eventName())).toList());
        if (kept.size() > MAX_ACTIONS) {
            kept = new ArrayList<>(kept.subList(kept.size() - MAX_ACTIONS, kept.size()));
        }
        return kept;
    }

    @Transactional(readOnly = true)
    public FeedbackInput minimal(PlayEvaluation evaluation) {
        PlaySession session = sessionRepository.findById(evaluation.getSessionId())
                .orElseThrow(() -> new IllegalStateException("play_session 없음: " + evaluation.getSessionId()));
        ScenarioCase sc = caseRepository.findById(session.getCaseId())
                .orElseThrow(() -> new IllegalStateException("scenario_case 없음: " + session.getCaseId()));
        var decision = decisionRepository.findBySessionId(evaluation.getSessionId());
        return new FeedbackInput(sc.getScenarioId(), sc.getCaseType(), sc.getDifficulty(), null, List.of(), List.of(),
                JsonColumns.stringListOrEmpty(mapper, evaluation.getCompletedChecks()),
                JsonColumns.stringListOrEmpty(mapper, evaluation.getMissedChecks()),
                JsonColumns.stringListOrEmpty(mapper, evaluation.getRiskActions()),
                decision.map(PlayDecision::getJudgment).orElse(null), "",
                decision.map(PlayDecision::getResponseAction).map(EventCodes::responseAction).orElse(null),
                evaluation.isDecisionCorrect(), evaluation.getScore(), evaluation.getOutcome(), List.of());
    }

    private List<String> preventionTips(JsonNode content) {
        List<String> tips = new ArrayList<>();
        JsonNode node = content.get("preventionTips");
        if (node != null && node.isArray()) {
            node.forEach(t -> tips.add(t.asString()));
        }
        return tips;
    }

    private static String text(JsonNode node, String key) {
        JsonNode v = node == null ? null : node.get(key);
        return v == null || v.isNull() ? null : v.asString();
    }
}
