package com.scamguard.backend.feedback.model;

import java.util.List;

/** Explicit outbound projection. No user, session, evaluation or case identifiers. */
public record FeedbackInput(
        String scenarioId, String caseType, String difficulty, String contentVersion,
        String contentRevision, String evaluationVersion, String judgment,
        String responseAction, String reason, boolean decisionCorrect, String outcome,
        int score, int judgmentScore, int investigationScore, int responseScore,
        List<Check> completedChecks, List<Check> missedChecks, List<String> riskActions,
        List<PerformedAction> performedActions, List<VerifiedFact> verifiedFacts,
        List<VerifiedFact> additionalFacts, List<String> preventionTips) {

    public record Match(String eventName, String targetId) {}
    public record Check(String id, String label, String mode, int score, List<Match> matched) {}

    @com.fasterxml.jackson.annotation.JsonProperty("responseLabel")
    public String responseLabel() {
        return FeedbackLabels.response(scenarioId, responseAction);
    }

    public boolean hasEvent(String eventName) {
        return performedActions.stream().anyMatch(action -> eventName.equals(action.eventName()));
    }
}
