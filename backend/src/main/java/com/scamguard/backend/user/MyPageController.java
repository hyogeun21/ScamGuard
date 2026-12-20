package com.scamguard.backend.user;

import java.util.List;
import java.util.Map;
import com.scamguard.backend.auth.Account;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/users/me")
public class MyPageController {
    private final JdbcTemplate db;
    public MyPageController(JdbcTemplate db) { this.db = db; }

    private static final String COMPLETED = """
            FROM play_session s JOIN play_evaluation e USING (session_id)
            JOIN scenario_case c USING (case_id)
            LEFT JOIN ai_feedback f USING (evaluation_id)
            WHERE s.user_id=? AND s.status='COMPLETED'
            """;
    private static final String HINTS = """
            (SELECT count(DISTINCT a.target_id) FROM action_event a
             WHERE a.session_id=s.session_id AND a.event_name='HINT_USED')
            """;

    @org.springframework.transaction.annotation.Transactional(readOnly=true, isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    @GetMapping("/stats")
    public Map<String,Object> stats(@AuthenticationPrincipal Account user) {
        var summary = db.queryForMap("""
                SELECT count(*) AS "completedPlays", avg(e.score) AS "averageScore",
                max(e.score) AS "bestScore", 100*avg(e.decision_correct::int) AS "accuracyPercent",
                avg(e.judgment_score) AS "averageJudgment", avg(e.investigation_score) AS "averageInvestigation",
                avg(e.response_score) AS "averageResponse",
                """ + "coalesce(sum(" + HINTS + "),0) AS \"hintCount\" " + COMPLETED, user.id());
        summary.put("byScenarioDifficulty", db.queryForList("""
                SELECT c.scenario_id AS "scenarioId", c.difficulty, count(*) AS "completedPlays",
                       avg(e.score) AS "averageScore", 100*avg(e.decision_correct::int) AS "accuracyPercent"
                """ + COMPLETED + " GROUP BY c.scenario_id,c.difficulty ORDER BY c.scenario_id,c.difficulty", user.id()));
        return summary;
    }

    @GetMapping("/history")
    public List<Map<String,Object>> history(@AuthenticationPrincipal Account user,
            @RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="20") int size,
            @RequestParam(defaultValue="") String scenarioId, @RequestParam(defaultValue="") String difficulty) {
        if (page < 0 || size < 1 || size > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return db.queryForList("""
                SELECT s.session_id AS "sessionId", s.completed_at AS "completedAt", c.scenario_id AS "scenarioId",
                c.difficulty, e.score, e.decision_correct AS "decisionCorrect", e.evaluation_version AS "evaluationVersion",
                f.feedback_id AS "feedbackId", f.feedback_source AS "feedbackSource",
                """ + HINTS + " AS \"hintCount\" " + COMPLETED + """
                AND (?='' OR c.scenario_id=?) AND (?='' OR c.difficulty=?)
                ORDER BY s.completed_at DESC, s.session_id DESC LIMIT ? OFFSET ?
                """, user.id(), scenarioId, scenarioId, difficulty, difficulty, size, (long) page*size);
    }

    @GetMapping("/progress")
    public List<Map<String,Object>> progress(@AuthenticationPrincipal Account user) {
        return db.queryForList("""
                SELECT s.session_id AS "sessionId", s.completed_at AS "completedAt", c.scenario_id AS "scenarioId",
                c.difficulty, e.evaluation_version AS "evaluationVersion", e.score,
                e.score - lag(e.score) OVER (PARTITION BY c.scenario_id,c.difficulty,e.evaluation_version
                    ORDER BY s.completed_at,s.session_id) AS "scoreChange"
                """ + COMPLETED + """
                AND e.evaluation_version IS NOT NULL ORDER BY c.scenario_id,c.difficulty,e.evaluation_version,s.completed_at,s.session_id
                """, user.id());
    }
}
