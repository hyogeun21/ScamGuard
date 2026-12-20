package com.scamguard.backend.session;

import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;

public final class SessionStateLock {
    private SessionStateLock() {}

    public static void acquire(JdbcTemplate jdbc, UUID sessionId) {
        // At READ COMMITTED the caller's following SELECT gets a fresh snapshot
        // after any preceding writer commits. It also handles a missing session.
        jdbc.queryForList("""
                SELECT session_id FROM play_session_state
                WHERE session_id = ? FOR UPDATE
                """, UUID.class, sessionId);
    }
}
