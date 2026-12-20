package com.scamguard.backend.scenario;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

@Component
public class VersionedCaseCatalog {
    private final JdbcTemplate db;
    private final JsonMapper json;
    public VersionedCaseCatalog(JdbcTemplate db, JsonMapper json) { this.db = db; this.json = json; }

    @Transactional(rollbackFor = Exception.class)
    public void install(String scenario) throws Exception {
        install(scenario, seedRevision);
    }

    @Value("${scamguard.seed.catalog-revision:2.0}")
    private String seedRevision;

    @Transactional(rollbackFor = Exception.class)
    public void install(String scenario, String revision) throws Exception {
        String directory = switch (revision) {
            case "2.0" -> "v2";
            case "2.0.1" -> "v2-ui";
            default -> throw new IllegalArgumentException("Unknown catalog revision: " + revision);
        };
        var files = new PathMatchingResourcePatternResolver().getResources(
                "classpath*:seed/" + directory + "/" + scenario.toLowerCase(Locale.ROOT) + "/*.json");
        if (files.length == 0) throw new IllegalStateException("Missing case catalog: " + scenario);
        for (var file : files) {
            var entry = json.readTree(file.getContentAsString(StandardCharsets.UTF_8));
            var content = entry.required("content");
            var rules = entry.required("evaluationRules");
            String version = content.required("contentVersion").asText();
            String type = entry.required("caseType").asText();
            String difficulty = entry.required("difficulty").asText();
            String name = file.getFilename();
            if (!scenario.equals(entry.required("scenarioId").asText()) || name == null ||
                    !name.endsWith(("_" + type + "_" + difficulty).toLowerCase(Locale.ROOT) + ".json")) {
                throw new IllegalStateException("Unexpected case metadata: " + name);
            }
            if (!"2.0".equals(version) || !revision.equals(content.path("contentRevision").asText(version))) {
                throw new IllegalStateException("Catalog revision mismatch: " + name);
            }
            String key = "ScamGuard/" + revision + "/" + scenario + "/" + name;
            UUID id = UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8));
            db.update("""
                    INSERT INTO scenario_case(case_id,scenario_id,case_type,difficulty,content,evaluation_rules)
                    VALUES (?,?,?,?,?::jsonb,?::jsonb) ON CONFLICT (case_id) DO NOTHING
                    """, id, scenario, type, difficulty, content.toString(), rules.toString());
            boolean identical = Boolean.TRUE.equals(db.queryForObject("""
                    SELECT scenario_id=? AND case_type=? AND difficulty=?
                       AND content=?::jsonb AND evaluation_rules=?::jsonb
                    FROM scenario_case WHERE case_id=?
                    """, Boolean.class, scenario, type, difficulty, content.toString(), rules.toString(), id));
            if (!identical) throw new IllegalStateException("Published case changed; assign a new version: " + name);
        }
    }
}
