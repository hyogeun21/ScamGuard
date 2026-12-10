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
@Table(name = "scenario_case")
public class ScenarioCase {
    @Id
    @Column(name = "case_id")
    private UUID caseId;

    @Column(name = "scenario_id", nullable = false, length = 20)
    private String scenarioId;

    @Column(name = "case_code", nullable = false, unique = true, length = 80)
    private String caseCode;

    @Column(name = "case_type", nullable = false, length = 10)
    private String caseType;

    @Column(name = "difficulty", nullable = false, length = 10)
    private String difficulty;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "content", nullable = false)
    private String content;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "evaluation_rules", nullable = false)
    private String evaluationRules;

    @Column(name = "is_active", nullable = false)
    private boolean active = true;

    @Column(name = "created_at", nullable = false)
    private OffsetDateTime createdAt = OffsetDateTime.now();

    protected ScenarioCase() {}

    public ScenarioCase(UUID caseId, String scenarioId, String caseCode, String caseType,
                        String difficulty, String content, String evaluationRules) {
        this.caseId = caseId;
        this.scenarioId = scenarioId;
        this.caseCode = caseCode;
        this.caseType = caseType;
        this.difficulty = difficulty;
        this.content = content;
        this.evaluationRules = evaluationRules;
    }

    public UUID getCaseId() { return caseId; }
    public String getScenarioId() { return scenarioId; }
    public String getCaseCode() { return caseCode; }
    public String getCaseType() { return caseType; }
    public String getDifficulty() { return difficulty; }
    public String getContent() { return content; }
    public String getEvaluationRules() { return evaluationRules; }
    public boolean isActive() { return active; }
}
