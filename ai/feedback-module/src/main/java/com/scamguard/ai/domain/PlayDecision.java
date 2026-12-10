package com.scamguard.ai.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(name = "play_decision")
public class PlayDecision {
    @Id
    @Column(name = "decision_id")
    private UUID decisionId;

    @Column(name = "session_id", nullable = false, unique = true)
    private UUID sessionId;

    @Column(name = "judgment", nullable = false, length = 10)
    private String judgment;

    @Column(name = "response_action", nullable = false, length = 50)
    private String responseAction;

    @Column(name = "reason", nullable = false, columnDefinition = "TEXT")
    private String reason;

    @Column(name = "submitted_at", nullable = false)
    private OffsetDateTime submittedAt = OffsetDateTime.now();

    protected PlayDecision() {}

    public PlayDecision(UUID decisionId, UUID sessionId, String judgment, String responseAction, String reason) {
        this.decisionId = decisionId;
        this.sessionId = sessionId;
        this.judgment = judgment;
        this.responseAction = responseAction;
        this.reason = reason;
    }

    public UUID getDecisionId() { return decisionId; }
    public UUID getSessionId() { return sessionId; }
    public String getJudgment() { return judgment; }
    public String getResponseAction() { return responseAction; }
    public String getReason() { return reason; }
}
