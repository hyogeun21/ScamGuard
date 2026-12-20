package com.scamguard.backend.session;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
@EnabledIfEnvironmentVariable(named = "SCAMGUARD_INVESTIGATION_DB_TEST", matches = "true")
class InvestigationServiceTests {
    @Autowired JdbcTemplate jdbc;
    @Autowired InvestigationService service;
    @Autowired JsonMapper json;
    UUID session = UUID.randomUUID();

    @BeforeEach
    void createFixture() {
        String scenario = "test-" + session;
        UUID caseId = UUID.randomUUID();
        jdbc.update("INSERT INTO scenario(scenario_id,title) VALUES (?,?)", scenario, scenario);
        jdbc.update("""
                INSERT INTO scenario_case(case_id,scenario_id,case_type,difficulty,content,evaluation_rules)
                VALUES (?,?,'SCAM','EASY',?::jsonb,'{}')
                """, caseId, scenario, """
                {"messages":[{"id":"m","questionIds":["a","b"]},{"id":"hidden","questionIds":["c"]}],
                 "questions":[{"id":"a","prompt":"공개 질문","answerVariants":["private"]},
                              {"id":"b","prompt":"잠긴 질문"},{"id":"c","prompt":"다른 메시지의 질문"}],
                 "computerPages":[{"id":"p","pageType":"DETAIL","title":"공고","sourceLabel":"출처","body":"본문"},
                                  {"id":"locked","pageType":"OFFICIAL","title":"미래 자료"}]}
                """);
        UUID owner = jdbc.queryForObject("INSERT INTO app_user(login_id,nickname,password_hash) VALUES (?,?,?) RETURNING user_id",
                UUID.class, "test_"+session, "학습자", UUID.randomUUID().toString());
        jdbc.update("INSERT INTO play_session(session_id,case_id,user_id) VALUES (?,?,?)", session, caseId, owner);
        jdbc.update("""
                INSERT INTO play_session_state(session_id,state_data) VALUES (?,?::jsonb)
                """, session, """
                {"unlockedMessageIds":["m"],"unlockedQuestionIds":["a","c"],"usedQuestionIds":["a"],
                 "unlockedPageIds":["p"],"selectedVariants":{"a":"private"}}
                """);
    }

    @Test
    void onlyReturnsPublicFieldsOfLinkedUnlockedQuestions() {
        var rows = service.questions(session, "m");
        assertEquals(List.of(new InvestigationService.Question("a","공개 질문",true)), rows);
        assertEquals(Set.of("id","prompt","used"), Set.copyOf(json.valueToTree(rows.getFirst()).propertyNames()));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM action_event WHERE session_id=?", Integer.class, session));
    }

    @Test
    void lockedAndUnknownMessagesAreIndistinguishable() {
        for (String id : List.of("hidden", "missing")) {
            var error = assertThrows(ResponseStatusException.class, () -> service.questions(session, id));
            assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
        }
    }

    @Test
    void rejectsEndedAndMissingSessions() {
        jdbc.update("UPDATE play_session SET status='ABANDONED' WHERE session_id=?", session);
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> service.questions(session, "m")).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.questions(UUID.randomUUID(), "m")).getStatusCode());
    }

    @Test
    void pageListOmitsLockedPagesAndBodiesAndRecordsNoEvent() {
        var pages = service.pages(session);
        assertEquals(List.of(new InvestigationService.Page("p", "DETAIL", "공고", "출처", "documents", null)), pages);
        assertEquals(Set.of("id", "pageType", "title", "sourceLabel", "menuId", "publishedOn"),
                Set.copyOf(json.valueToTree(pages.getFirst()).propertyNames()));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM action_event WHERE session_id=?", Integer.class, session));
    }
}
