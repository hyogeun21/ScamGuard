package com.scamguard.ai.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "play_evaluation")
public class PlayEvaluation {
    @Id
    @Column(name = "evaluation_id")
    private UUID evaluationId;

    @Column(name = "session_id", nullable = false, unique = true)
    private UUID sessionId;

    @Column(name = "decision_correct", nullable = false)
    private boolean decisionCorrect;

    @Column(name = "score", nullable = false)
    private int score;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "completed_checks", nullable = false)
    private String completedChecks;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "missed_checks", nullable = false)
    private String missedChecks;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "risk_actions", nullable = false)
    private String riskActions;

    @Column(name = "outcome", nullable = false, length = 50)
    private String outcome;

    @Column(name = "evaluated_at", nullable = false)
    private OffsetDateTime evaluatedAt = OffsetDateTime.now();

    protected PlayEvaluation() {}

    public PlayEvaluation(UUID evaluationId, UUID sessionId, boolean decisionCorrect, int score,
                          String completedChecks, String missedChecks, String riskActions, String outcome) {
        this.evaluationId = evaluationId;
        this.sessionId = sessionId;
        this.decisionCorrect = decisionCorrect;
        this.score = score;
        this.completedChecks = completedChecks;
        this.missedChecks = missedChecks;
        this.riskActions = riskActions;
        this.outcome = outcome;
    }

    public UUID getEvaluationId() { return evaluationId; }
    public UUID getSessionId() { return sessionId; }
    public boolean isDecisionCorrect() { return decisionCorrect; }
    public int getScore() { return score; }
    public String getCompletedChecks() { return completedChecks; }
    public String getMissedChecks() { return missedChecks; }
    public String getRiskActions() { return riskActions; }
    public String getOutcome() { return outcome; }
}
