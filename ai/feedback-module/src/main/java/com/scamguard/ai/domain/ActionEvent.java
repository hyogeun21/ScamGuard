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
@Table(name = "action_event")
public class ActionEvent {
    @Id
    @Column(name = "event_id")
    private UUID eventId;

    @Column(name = "session_id", nullable = false)
    private UUID sessionId;

    @Column(name = "event_name", nullable = false, length = 80)
    private String eventName;

    @Column(name = "object_id", length = 30)
    private String objectId;

    @Column(name = "step_id", length = 80)
    private String stepId;

    @Column(name = "target_id", length = 100)
    private String targetId;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "event_data", nullable = false)
    private String eventData = "{}";

    @Column(name = "sequence_no", nullable = false)
    private long sequenceNo;

    @Column(name = "received_at", nullable = false)
    private OffsetDateTime receivedAt = OffsetDateTime.now();

    protected ActionEvent() {}

    public ActionEvent(UUID eventId, UUID sessionId, long sequenceNo, String eventName,
                       String objectId, String targetId, String eventData) {
        this.eventId = eventId;
        this.sessionId = sessionId;
        this.sequenceNo = sequenceNo;
        this.eventName = eventName;
        this.objectId = objectId;
        this.targetId = targetId;
        this.eventData = eventData == null ? "{}" : eventData;
    }

    public UUID getEventId() { return eventId; }
    public UUID getSessionId() { return sessionId; }
    public String getEventName() { return eventName; }
    public String getObjectId() { return objectId; }
    public String getStepId() { return stepId; }
    public String getTargetId() { return targetId; }
    public String getEventData() { return eventData; }
    public long getSequenceNo() { return sequenceNo; }
}
