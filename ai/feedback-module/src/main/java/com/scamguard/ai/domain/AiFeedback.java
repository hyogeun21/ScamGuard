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
@Table(name = "ai_feedback")
public class AiFeedback {
    @Id
    @Column(name = "feedback_id")
    private UUID feedbackId;

    @Column(name = "evaluation_id", nullable = false, unique = true)
    private UUID evaluationId;

    @Column(name = "summary", nullable = false, columnDefinition = "TEXT")
    private String summary;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "strengths", nullable = false)
    private String strengths;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "improvements", nullable = false)
    private String improvements;

    @Column(name = "recommendation", nullable = false, columnDefinition = "TEXT")
    private String recommendation;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "prevention_tips", nullable = false)
    private String preventionTips;

    @Column(name = "feedback_source", nullable = false, length = 20)
    private String feedbackSource;

    @Column(name = "created_at", nullable = false)
    private OffsetDateTime createdAt = OffsetDateTime.now();

    protected AiFeedback() {}

    public AiFeedback(UUID feedbackId, UUID evaluationId, String summary, String strengths, String improvements,
                      String recommendation, String preventionTips, String feedbackSource) {
        this.feedbackId = feedbackId;
        this.evaluationId = evaluationId;
        this.summary = summary;
        this.strengths = strengths;
        this.improvements = improvements;
        this.recommendation = recommendation;
        this.preventionTips = preventionTips;
        this.feedbackSource = feedbackSource;
    }

    public UUID getFeedbackId() { return feedbackId; }
    public UUID getEvaluationId() { return evaluationId; }
    public String getSummary() { return summary; }
    public String getStrengths() { return strengths; }
    public String getImprovements() { return improvements; }
    public String getRecommendation() { return recommendation; }
    public String getPreventionTips() { return preventionTips; }
    public String getFeedbackSource() { return feedbackSource; }
}
