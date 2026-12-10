package com.scamguard.ai.feedback.model;

import com.fasterxml.jackson.annotation.JsonPropertyOrder;
import java.util.List;

@JsonPropertyOrder({"scenarioId", "caseType", "difficulty", "caseSummary", "verifiedFacts",
        "performedActions", "completedChecks", "missedChecks", "riskActions", "judgment", "reason",
        "responseAction", "decisionCorrect", "score", "outcome", "preventionTips"})
public record FeedbackInput(
        String scenarioId,
        String caseType,
        String difficulty,
        String caseSummary,
        List<VerifiedFact> verifiedFacts,
        List<PerformedAction> performedActions,
        List<String> completedChecks,
        List<String> missedChecks,
        List<String> riskActions,
        String judgment,
        String reason,
        String responseAction,
        boolean decisionCorrect,
        int score,
        String outcome,
        List<String> preventionTips) {
    public FeedbackInput {
        verifiedFacts = copy(verifiedFacts);
        performedActions = copy(performedActions);
        completedChecks = copy(completedChecks);
        missedChecks = copy(missedChecks);
        riskActions = copy(riskActions);
        preventionTips = copy(preventionTips);
    }

    private static <T> List<T> copy(List<T> list) {
        return list == null ? List.of() : List.copyOf(list);
    }

    public boolean hasEvent(String eventName) {
        return performedActions.stream().anyMatch(a -> a.eventName().equals(eventName));
    }
}
