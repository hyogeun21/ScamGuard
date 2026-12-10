package com.scamguard.ai.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(name = "play_session")
public class PlaySession {
    @Id
    @Column(name = "session_id")
    private UUID sessionId;

    @Column(name = "user_id")
    private UUID userId;

    @Column(name = "scenario_id", nullable = false, length = 20)
    private String scenarioId;

    @Column(name = "case_id", nullable = false)
    private UUID caseId;

    @Column(name = "status", nullable = false, length = 20)
    private String status;

    @Column(name = "current_step_id", length = 80)
    private String currentStepId;

    @Column(name = "elapsed_play_ms", nullable = false)
    private long elapsedPlayMs;

    @Column(name = "started_at", nullable = false)
    private OffsetDateTime startedAt = OffsetDateTime.now();

    @Column(name = "ended_at")
    private OffsetDateTime endedAt;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt = OffsetDateTime.now();

    protected PlaySession() {}

    public PlaySession(UUID sessionId, UUID userId, String scenarioId, UUID caseId, String status) {
        this.sessionId = sessionId;
        this.userId = userId;
        this.scenarioId = scenarioId;
        this.caseId = caseId;
        this.status = status;
    }

    public void complete() {
        this.status = "COMPLETED";
        this.endedAt = OffsetDateTime.now();
        this.updatedAt = this.endedAt;
    }

    public UUID getSessionId() { return sessionId; }
    public UUID getUserId() { return userId; }
    public String getScenarioId() { return scenarioId; }
    public UUID getCaseId() { return caseId; }
    public String getStatus() { return status; }
}
