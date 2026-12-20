package com.scamguard.backend.scenario;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import java.util.UUID;
import com.scamguard.backend.auth.Account;
import com.scamguard.backend.session.SessionService;
import com.scamguard.backend.decision.DecisionService;
import com.scamguard.backend.result.ResultService;
import com.scamguard.backend.user.MyPageController;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@Transactional
@EnabledIfEnvironmentVariable(named="SCAMGUARD_INVESTIGATION_DB_TEST", matches="true")
class VersionedCaseCatalogTests {
    @Autowired VersionedCaseCatalog catalog;
    @Autowired JdbcTemplate db;
    @Autowired SessionService sessions;
    @Autowired DecisionService decisions;
    @Autowired ResultService results;
    @Autowired MyPageController myPage;

    @Test void extendedCasesAreIdempotentAndRejectPublishedContentDrift() throws Exception {
        String original = archivedRows();
        for (String sc : java.util.List.of("INV","TRAVEL")) {
            db.update("INSERT INTO scenario(scenario_id,title,is_active) VALUES (?,?,false)",sc,sc);
            catalog.install(sc,"2.0.1");
            catalog.install(sc,"2.0.1");
            assertEquals(18,db.queryForObject("SELECT count(*) FROM scenario_case WHERE scenario_id=?",Integer.class,sc));
            assertEquals(original,archivedRows());
        }
        db.update("UPDATE scenario_case SET content=jsonb_set(content,'{introduction}',to_jsonb('fixture'::text)) WHERE scenario_id='TRAVEL'");
        assertThrows(IllegalStateException.class,()->catalog.install("TRAVEL","2.0.1"));
    }

    private String archivedRows() {
        return db.queryForObject("""
                SELECT jsonb_build_array(to_jsonb(c),to_jsonb(s),to_jsonb(e))::text FROM scenario_case c
                JOIN play_session s USING(case_id) JOIN play_evaluation e USING(session_id)
                WHERE c.content->>'archiveFixture'='true' AND s.user_id IS NULL AND e.score=71
                AND e.judgment_score IS NULL AND e.evaluation_version IS NULL
                """, String.class);
    }

    @Test void reinstallPreservesAnonymousEvaluationAndPublishedCases() throws Exception {
        String original = archivedRows();
        db.update("INSERT INTO scenario(scenario_id,title) VALUES ('SIDE','SIDE') ON CONFLICT DO NOTHING");
        for (int pass=0; pass<2; pass++) {
            catalog.install("JOB");
            catalog.install("SIDE");
            assertEquals(36, db.queryForObject("SELECT count(*) FROM scenario_case WHERE content->>'contentVersion'='2.0'", Integer.class));
            assertEquals(original, archivedRows());
        }
        var user = new Account(UUID.randomUUID(),"history-fixture","disabled","학습자");
        db.update("INSERT INTO app_user(user_id,login_id,password_hash,nickname) VALUES (?,?,?,?)",
                user.id(), user.getUsername(), user.getPassword(), "학습자");
        var session = UUID.fromString(sessions.startSession("JOB","EASY",user.id()).get("sessionId").toString());
        decisions.submitDecision(session,"NORMAL","VERIFY_OFFICIAL","기존 기록 시험");
        db.update("""
                INSERT INTO ai_feedback(feedback_id,evaluation_id,summary,strengths,improvements,recommendation,feedback_source,prevention_tips)
                SELECT gen_random_uuid(),evaluation_id,'기존 피드백','[]','[]','기존 안내','FALLBACK','[]'
                FROM play_evaluation WHERE session_id=?
                """, session);
        var beforeResult = results.getResult(session);
        var beforeStats = myPage.stats(user);
        var beforeProgress = myPage.progress(user);
        String previousCatalog = db.queryForObject("""
                SELECT jsonb_agg(to_jsonb(c) ORDER BY case_id)::text FROM scenario_case c
                WHERE content->>'contentVersion'='2.0' AND NOT jsonb_exists(content,'contentRevision')
                """, String.class);
        for (int pass=0; pass<2; pass++) {
            catalog.install("JOB","2.0.1");
            catalog.install("SIDE","2.0.1");
            assertEquals(36, db.queryForObject("SELECT count(*) FROM scenario_case WHERE content->>'contentRevision'='2.0.1'", Integer.class));
            assertEquals(previousCatalog, db.queryForObject("""
                    SELECT jsonb_agg(to_jsonb(c) ORDER BY case_id)::text FROM scenario_case c
                    WHERE content->>'contentVersion'='2.0' AND NOT jsonb_exists(content,'contentRevision')
                    """, String.class));
            assertEquals(original, archivedRows());
        }
        assertEquals(beforeResult, results.getResult(session));
        assertEquals(beforeStats, myPage.stats(user));
        assertEquals(beforeProgress, myPage.progress(user));
        db.update("""
                UPDATE scenario_case SET evaluation_rules=jsonb_set(evaluation_rules,'{version}','"other"')
                WHERE scenario_id='JOB' AND content->>'contentVersion'='2.0'
                """);
        assertThrows(IllegalStateException.class, () -> catalog.install("JOB"));
    }
}
