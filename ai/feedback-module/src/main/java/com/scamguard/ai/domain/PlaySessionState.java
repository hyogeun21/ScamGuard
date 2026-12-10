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
@Table(name = "play_session_state")
public class PlaySessionState {
    @Id
    @Column(name = "session_id")
    private UUID sessionId;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "state_data", nullable = false)
    private String stateData;

    @Column(name = "memo_text", nullable = false)
    private String memoText = "";

    @Column(name = "state_version", nullable = false)
    private int stateVersion;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt = OffsetDateTime.now();

    protected PlaySessionState() {}

    public PlaySessionState(UUID sessionId, String stateData, String memoText) {
        this.sessionId = sessionId;
        this.stateData = stateData;
        this.memoText = memoText == null ? "" : memoText;
    }

    public UUID getSessionId() { return sessionId; }
    public String getStateData() { return stateData; }
    public String getMemoText() { return memoText; }
}
