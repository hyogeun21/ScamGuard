package com.scamguard.backend.session;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

public final class SessionSettlements {
    private SessionSettlements() {}

    public static List<Map<String,Object>> list(JdbcTemplate db, UUID id, JsonNode content, JsonNode state) {
        boolean versioned = "2.0".equals(content.path("contentVersion").asText());
        return db.queryForList("""
                SELECT settlement_id AS id, task_id AS "taskId", settlement_status AS "settlementStatus",
                       paid_amount AS "paidAmount"
                FROM session_settlement WHERE session_id = ?
                  AND (NOT ? OR jsonb_exists(?::jsonb, task_id))
                ORDER BY settlement_id
                """, id, versioned, state.path("unlockedTaskIds").toString());
    }
}
