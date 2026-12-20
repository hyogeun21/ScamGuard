package com.scamguard.backend.session;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
@Transactional(readOnly = true)
public class InvestigationService {
    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    public InvestigationService(JdbcTemplate jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public record Question(String id, String prompt, boolean used) {}
    public record Page(String id, String pageType, String title, String sourceLabel, String menuId, String publishedOn) {}
    public record PhoneInquiry(String id, String questionText, boolean used) {}
    public record PhoneContact(String contactActorId, String displayName, String contactInfo,
                              List<PhoneInquiry> inquiries) {}
    public sealed interface Comparison permits ProductComparison, DocumentComparison {}
    public record ProductComparison(int registeredPrice, int registeredQuantity,
                                    int orderPrice, int orderQuantity) implements Comparison {}
    public record DocumentComparison(String originalText, String submittedText) implements Comparison {}
    public record WorkTask(String id, String taskNumber, String taskType, String title,
                           String instructions, Comparison comparison, int reward, boolean completed) {}
    private record Snapshot(String status, String scenarioId, JsonNode content, JsonNode state) {}

    private Snapshot load(UUID sessionId) {
        var rows = jdbc.query("""
                SELECT session.status, sc.scenario_id, sc.content::text, st.state_data::text
                FROM play_session session
                JOIN play_session_state st USING (session_id)
                JOIN scenario_case sc ON sc.case_id = session.case_id
                WHERE session.session_id = ?
                """, (rs, row) -> new Snapshot(rs.getString("status"), rs.getString("scenario_id"),
                    json.readTree(rs.getString("content")), json.readTree(rs.getString("state_data"))), sessionId);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "세션을 찾을 수 없습니다.");
        Snapshot snapshot = rows.getFirst();
        if (!"IN_PROGRESS".equals(snapshot.status())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "조사가 종료된 세션입니다.");
        }
        return snapshot;
    }

    private static Set<String> ids(JsonNode array) {
        Set<String> ids = new HashSet<>();
        for (JsonNode entry : array) ids.add(entry.asText());
        return ids;
    }

    public List<Question> questions(UUID sessionId, String messageId) {
        if (messageId.isBlank()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "메시지 ID가 필요합니다.");
        Snapshot snapshot = load(sessionId);
        if (!ids(snapshot.state().path("unlockedMessageIds")).contains(messageId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "열 수 있는 메시지가 없습니다.");
        }
        JsonNode message = snapshot.content().path("messages").valueStream()
                .filter(item -> messageId.equals(item.path("id").asText()))
                .findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        Set<String> allowed = ids(message.path("questionIds"));
        allowed.retainAll(ids(snapshot.state().path("unlockedQuestionIds")));
        Set<String> used = ids(snapshot.state().path("usedQuestionIds"));
        List<Question> result = new ArrayList<>();
        for (JsonNode question : snapshot.content().path("questions")) {
            String id = question.path("id").asText();
            if (allowed.contains(id)) result.add(new Question(id, question.path("prompt").asText(), used.contains(id)));
        }
        return result;
    }

    public Map<String,Object> state(UUID id) {
        Snapshot snapshot = load(id);
        var response = InvestigationState.describe(snapshot.content(), snapshot.state(), snapshot.state().path("currentStepId").asText());
        if ("SIDE".equals(snapshot.scenarioId())) {
            response.put("unlockedTaskIds", snapshot.state().path("unlockedTaskIds"));
            response.put("settlements", SessionSettlements.list(jdbc, id, snapshot.content(), snapshot.state()));
            response.put("withdrawalPolicy", snapshot.state().path("withdrawalPolicy"));
        }
        return response;
    }

    public List<Page> pages(UUID sessionId) {
        Snapshot snapshot = load(sessionId);
        Set<String> allowed = ids(snapshot.state().path("unlockedPageIds"));
        List<Page> result = new ArrayList<>();
        for (JsonNode page : snapshot.content().path("computerPages")) {
            String id = page.path("id").asText();
            if (allowed.contains(id)) {
                result.add(new Page(id, page.path("pageType").asText(), page.path("title").asText(),
                        page.path("sourceLabel").asText(), page.path("menuId").asText("documents"),
                        page.path("publishedOn").asText(null)));
            }
        }
        return result;
    }

    public List<PhoneContact> phoneInquiries(UUID sessionId) {
        Snapshot snapshot = load(sessionId);
        String postingField = switch (snapshot.scenarioId()) {
            case "JOB" -> "jobPosting";
            case "SIDE" -> "sideJobPosting";
            case "INV" -> "investmentCompany";
            case "TRAVEL" -> "lodging";
            default -> null;
        };
        if (postingField == null) return List.of();

        JsonNode posting = snapshot.content().path("scenarioData").path(postingField);
        String company = posting.path("companyName").asText(posting.path("lodgingName").asText(""));
        String displayName = company.isBlank() ? "공식 문의처" : company + " 공식 문의처";
        String contactInfo = posting.path("officialContact").asText("");
        Set<String> unlocked = ids(snapshot.state().path("unlockedInquiryIds"));
        Set<String> used = ids(snapshot.state().path("usedInquiryIds"));
        List<PhoneContact> contacts = new ArrayList<>();
        for (JsonNode actor : snapshot.content().path("actors")) {
            if (!Set.of("OFFICIAL_HR", "OFFICIAL_SUPPORT").contains(actor.path("role").asText())) continue;
            String actorId = actor.path("id").asText();
            List<PhoneInquiry> inquiries = new ArrayList<>();
            for (JsonNode inquiry : snapshot.content().path("phoneInquiries")) {
                String id = inquiry.path("id").asText();
                if (actorId.equals(inquiry.path("contactActorId").asText()) && unlocked.contains(id)) {
                    inquiries.add(new PhoneInquiry(id, inquiry.path("questionText").asText(), used.contains(id)));
                }
            }
            if (!inquiries.isEmpty()) {
                contacts.add(new PhoneContact(actorId, displayName, contactInfo.isBlank() ? null : contactInfo, inquiries));
            }
        }
        return contacts;
    }

    public List<WorkTask> workTasks(UUID sessionId) {
        Snapshot snapshot = load(sessionId);
        if (!"SIDE".equals(snapshot.scenarioId())) return List.of();

        Set<String> unlocked = ids(snapshot.state().path("unlockedTaskIds"));
        JsonNode completed = snapshot.state().path("completedTaskResults");
        JsonNode description = snapshot.content().path("scenarioData").path("sideJobPosting").path("workDescription");
        List<WorkTask> tasks = new ArrayList<>();
        for (JsonNode task : snapshot.content().path("workTasks")) {
            String id = task.path("id").asText();
            if (!unlocked.contains(id)) continue;

            String taskNumber = task.required("taskNumber").asText();
            int reward = task.required("reward").asInt();
            if (task.has("productName")) {
                ProductComparison comparison = new ProductComparison(
                        task.required("registeredPrice").asInt(), task.required("registeredQuantity").asInt(),
                        task.required("orderPrice").asInt(), task.required("orderQuantity").asInt());
                tasks.add(new WorkTask(id, taskNumber, "PRODUCT", task.required("productName").asText(),
                        description.asText("등록된 가격과 수량을 주문 내역과 비교하세요."), comparison, reward, completed.has(id)));
            } else {
                DocumentComparison comparison = new DocumentComparison(
                        task.required("originalText").asText(), task.required("submittedText").asText());
                tasks.add(new WorkTask(id, taskNumber, "DOCUMENT", task.required("documentTitle").asText(),
                        description.asText("원문과 제출된 문서를 비교하세요."), comparison, reward, completed.has(id)));
            }
        }
        return tasks;
    }
}
