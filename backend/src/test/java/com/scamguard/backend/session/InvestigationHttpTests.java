package com.scamguard.backend.session;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.junit.jupiter.api.Assertions.*;

// Opt in with the JDBC URL of a disposable PostgreSQL database containing the project DDL.
@EnabledIfEnvironmentVariable(named = "SCAMGUARD_HTTP_TEST_DB_URL", matches = "jdbc:postgresql:.+")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"server.address=127.0.0.1", "scamguard.ai.enabled=false",
                "scamguard.seed.job-enabled=false", "scamguard.seed.side-enabled=false"})
class InvestigationHttpTests {
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", () -> System.getenv("SCAMGUARD_HTTP_TEST_DB_URL"));
    }

    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    final HttpClient client = HttpClient.newBuilder().cookieHandler(new java.net.CookieManager(null,
            java.net.CookiePolicy.ACCEPT_ALL)).build();
    String csrf;
    String login;

    @org.junit.jupiter.api.BeforeEach
    void authenticate() throws Exception {
        csrf = request("GET","auth/csrf",null,200).required("token").asText();
        login = "u" + UUID.randomUUID().toString().substring(0,8);
        String secret = UUID.randomUUID().toString();
        request("POST","auth/register",Map.of("loginId",login,"nickname","학습자","password",secret,
                "passwordConfirm",secret),201);
        request("POST","auth/login",Map.of("loginId",login,"password",secret),200);
        csrf = request("GET","auth/csrf",null,200).required("token").asText();
    }

    private JsonNode request(String method, String path, Object body, int expected) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/" + path));
        if (csrf != null) builder.header("X-CSRF-TOKEN", csrf);
        var payload = body == null ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
        var response = client.send(builder.header("Content-Type", "application/json")
                .method(method, payload).build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        assertEquals(expected, response.statusCode(), () -> method + " " + path + " returned " + response.body());
        return response.body().isBlank() ? json.nullNode() : json.readTree(response.body());
    }

    private ObjectNode seed(String name) throws IOException {
        return (ObjectNode) json.readTree(new ClassPathResource("seed/" + name + ".json")
                .getContentAsString(StandardCharsets.UTF_8));
    }

    private String start(ObjectNode seed) throws Exception {
        String scenario = seed.required("scenarioId").asText();
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM scenario_case WHERE scenario_id=? AND is_active",
                Integer.class, scenario), "Use a disposable test database with no active gameplay cases");
        jdbc.update("INSERT INTO scenario(scenario_id,title) VALUES (?,?) ON CONFLICT DO NOTHING", scenario, scenario);
        UUID caseId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO scenario_case(case_id,scenario_id,case_type,difficulty,content,evaluation_rules)
                VALUES (?,?,?,?,?::jsonb,?::jsonb)
                """, caseId, scenario, seed.required("caseType").asText(), seed.required("difficulty").asText(),
                seed.required("content").toString(), seed.required("evaluationRules").toString());
        try {
            return jdbc.queryForObject("SELECT test_legacy_session(?,?)->>'sessionId'", String.class, caseId, login);
        } finally {
            jdbc.update("UPDATE scenario_case SET is_active=false WHERE case_id=?", caseId);
        }
    }

    private String path(String session, String endpoint) {
        return "sessions/" + session + "/" + endpoint;
    }

    private ObjectNode event(String session, String name, String target) {
        return json.createObjectNode().put("eventId", UUID.randomUUID().toString()).put("sessionId", session)
                .put("eventName", name).put("targetId", target).put("elapsedMs", 312);
    }

    private int events(String session) {
        return jdbc.queryForObject("SELECT count(*) FROM action_event WHERE session_id=?",
                Integer.class, UUID.fromString(session));
    }

    private Map<String, Object> state(String session) {
        return jdbc.queryForMap("SELECT current_step_id, state_data::text, updated_at FROM play_session_state WHERE session_id=?",
                UUID.fromString(session));
    }

    @ParameterizedTest
    @ValueSource(strings = {"job/1_normal_easy", "side/1_scam_easy"})
    void phoneListsOnlyCallableContactsAndUnlockedPrompts(String file) throws Exception {
        ObjectNode fixture = seed(file);
        ObjectNode content = (ObjectNode) fixture.required("content");
        JsonNode first = content.required("phoneInquiries").get(0);
        String id = first.required("id").asText();
        String actorId = first.required("contactActorId").asText();
        ((ObjectNode) content.required("initialState")).putArray("unlockedInquiryIds").add(id);
        for (JsonNode actor : content.required("actors")) ((ObjectNode) actor).put("displayName", "내부 전용 표시명");
        String session = start(fixture);
        String url = path(session, "phone-inquiries");
        var before = state(session);
        JsonNode contacts = request("GET", url, null, 200);
        assertEquals(1, contacts.size());
        JsonNode contact = contacts.get(0);
        assertEquals(Set.of("contactActorId","displayName","contactInfo","inquiries"), Set.copyOf(contact.propertyNames()));
        assertEquals(actorId, contact.required("contactActorId").asText());
        boolean job = file.startsWith("job/");
        JsonNode posting = content.required("scenarioData").required(job ? "jobPosting" : "sideJobPosting");
        assertEquals(posting.required("companyName").asText() + " 공식 문의처", contact.required("displayName").asText());
        assertEquals(posting.required("officialContact"), contact.required("contactInfo"));
        JsonNode inquiries = contact.required("inquiries");
        assertEquals(1, inquiries.size());
        assertEquals(json.valueToTree(Map.of("id", id, "questionText", first.required("questionText").asText(),
                "used", false)), inquiries.get(0));
        assertEquals(before, state(session));
        assertEquals(0, events(session));
        request("POST", "events", event(session, "PHONE_CALL_STARTED", actorId), 200);
        JsonNode selected = request("POST", "events", event(session, "PHONE_INQUIRY_SELECTED", id), 200);
        assertFalse(selected.required("interaction").required("answer").asText().isBlank());
        assertTrue(request("GET", url, null, 200).at("/0/inquiries/0/used").asBoolean());
        assertEquals(2, events(session));
    }

    @Test
    void missingContactInfoAndNonSideWorkList() throws Exception {
        ObjectNode fixture = seed("job/1_normal_easy");
        ((ObjectNode) fixture.at("/content/scenarioData/jobPosting")).remove("officialContact");
        String session = start(fixture);
        assertTrue(request("GET", path(session, "phone-inquiries"), null, 200).get(0).required("contactInfo").isNull());
        assertEquals(json.createArrayNode(), request("GET", path(session, "work-tasks"), null, 200));
        assertEquals(4, request("GET", path(session, "computer-pages"), null, 200).size());
        assertEquals(4, request("GET", path(session, "questions?messageId=JOB_MSG_001"), null, 200).size());
        assertEquals(0, events(session));
    }

    @ParameterizedTest
    @ValueSource(strings = {"side/1_normal_easy","side/2_normal_easy"})
    void workFollowsMessageUnlockReviewAndSettlement(String file) throws Exception {
        ObjectNode fixture = seed(file);
        JsonNode task = fixture.at("/content/workTasks/0");
        String session = start(fixture);
        String url = path(session, "work-tasks");
        assertEquals(json.createArrayNode(), request("GET", url, null, 200));
        ObjectNode open = event(session, "MESSAGE_VIEWED", "SIDE_MSG_001");
        JsonNode opened = request("POST", "events", open, 200);
        assertEquals(opened, request("POST", "events", open, 200));
        request("POST", "events", open.put("elapsedMs", 313), 409);
        var before = state(session);
        JsonNode list = request("GET", url, null, 200);
        assertEquals(1, list.size());
        JsonNode row = list.get(0);
        assertEquals(Set.of("id","taskNumber","taskType","title","instructions","comparison","reward","completed"),
                Set.copyOf(row.propertyNames()));
        assertEquals(task.required("id"), row.required("id"));
        assertEquals(task.required("taskNumber"), row.required("taskNumber"));
        assertEquals(task.required("reward"), row.required("reward"));
        assertEquals(fixture.at("/content/scenarioData/sideJobPosting/workDescription"), row.required("instructions"));
        assertFalse(row.required("completed").asBoolean());
        boolean product = task.has("productName");
        assertEquals(product ? "PRODUCT" : "DOCUMENT", row.required("taskType").asText());
        assertEquals(task.required(product ? "productName" : "documentTitle"), row.required("title"));
        var fields = product ? Set.of("registeredPrice","registeredQuantity","orderPrice","orderQuantity")
                : Set.of("originalText","submittedText");
        JsonNode comparison = row.required("comparison");
        assertEquals(fields, Set.copyOf(comparison.propertyNames()));
        for (String key : fields) assertEquals(task.required(key), comparison.required(key));
        assertEquals(before, state(session));
        assertEquals(1, events(session));
        ObjectNode review = event(session, "WORK_TASK_COMPLETED", task.required("id").asText())
                .put("selectedResult", task.required("correctResult").asText());
        JsonNode reviewed = request("POST", "events", review, 200);
        assertEquals(reviewed, request("POST", "events", review, 200));
        JsonNode next = request("GET", url, null, 200);
        assertEquals(2, next.size());
        assertTrue(next.get(0).required("completed").asBoolean());
        assertFalse(next.get(1).required("completed").asBoolean());
        assertEquals(2, events(session));
        JsonNode settlement = request("POST", "events", event(session,"SETTLEMENT_VIEWED","SIDE_SETTLEMENT_001"), 200);
        assertEquals("AVAILABLE", settlement.at("/interaction/settlementStatus").asText());
        JsonNode withdrawal = request("POST", "events", event(session,"VIRTUAL_WITHDRAWAL_REQUESTED","SIDE_WITHDRAWAL"), 200);
        assertEquals(task.required("reward").asInt(), withdrawal.at("/interaction/availableAmount").asInt());
        assertEquals("AVAILABLE", withdrawal.at("/interaction/resultStatus").asText());
    }

    @ParameterizedTest
    @ValueSource(strings = {"job/1_normal_easy", "side/1_normal_easy"})
    void memoRoundTripReplayAndValidation(String file) throws Exception {
        String session = start(seed(file));
        String url = path(session, "memo");
        assertEquals(json.valueToTree(Map.of("sessionId",session,"memoText","")), request("GET", url, null, 200));
        UUID firstId = UUID.randomUUID();
        var first = Map.of("eventId",firstId,"memoText","조사 메모");
        JsonNode saved = request("PUT", url, first, 200);
        assertEquals(json.valueToTree(Map.of("sessionId",session,"memoText","조사 메모","eventId",firstId.toString(),
                "sequenceNo",1,"saved",true)), saved);
        assertEquals("조사 메모", request("GET", url, null, 200).required("memoText").asText());
        String structured = "ScamGuard.memo/1\n" + json.writeValueAsString(
                Map.of("evidence", java.util.List.of("공식 안내"), "note", "직접 쓴 메모\n두 번째 줄"));
        var structuredRequest = Map.of("eventId", UUID.randomUUID(), "memoText", structured);
        JsonNode structuredResponse = request("PUT", url, structuredRequest, 200);
        assertEquals(structuredResponse, request("PUT", url, structuredRequest, 200));
        assertEquals(structured, request("GET", url, null, 200).required("memoText").asText());
        String maximum = "가".repeat(5000);
        request("PUT", url, Map.of("eventId",UUID.randomUUID(),"memoText",maximum), 200);
        assertEquals(saved, request("PUT", url, first, 200));
        assertEquals(maximum, request("GET", url, null, 200).required("memoText").asText());
        request("PUT", url, Map.of("eventId",firstId,"memoText","변경"), 409);
        request("PUT", url, Map.of("eventId",UUID.randomUUID(),"memoText",maximum + "가"), 400);
        request("PUT", url, Map.of("eventId",UUID.randomUUID()), 400);
        request("PUT", url, Map.of("memoText",""), 400);
        assertEquals(4, request("PUT", url, Map.of("eventId",UUID.randomUUID(),"memoText",""), 200)
                .required("sequenceNo").asInt());
        assertEquals("", request("GET", url, null, 200).required("memoText").asText());
        assertEquals(4, events(session));
        assertEquals(4, jdbc.queryForObject("""
                SELECT count(*) FROM action_event WHERE session_id=? AND event_name='NOTE_SAVED'
                  AND object_id='NOTEBOOK' AND length(event_data->>'memoHash')=64
                """, Integer.class, UUID.fromString(session)));
    }

    @Test
    void missingAndEndedSessionsAreRejected() throws Exception {
        String missing = UUID.randomUUID().toString();
        String ended = start(seed("job/1_normal_easy"));
        request("POST", path(ended,"abandon"), null, 200);
        for (String endpoint : new String[]{"phone-inquiries","work-tasks","memo"}) {
            request("GET", path(missing,endpoint), null, 404);
            request("GET", path(ended,endpoint), null, 409);
            request("GET", path("bad-uuid",endpoint), null, 400);
        }
        var memo = Map.of("eventId",UUID.randomUUID(),"memoText","test");
        request("PUT", path(missing,"memo"), memo, 404);
        request("PUT", path(ended,"memo"), memo, 409);
    }
}
