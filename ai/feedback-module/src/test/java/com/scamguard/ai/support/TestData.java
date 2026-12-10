package com.scamguard.ai.support;

import com.scamguard.ai.domain.ActionEvent;
import com.scamguard.ai.domain.ActionEventRepository;
import com.scamguard.ai.domain.PlayDecision;
import com.scamguard.ai.domain.PlayDecisionRepository;
import com.scamguard.ai.domain.PlayEvaluation;
import com.scamguard.ai.domain.PlayEvaluationRepository;
import com.scamguard.ai.domain.PlaySession;
import com.scamguard.ai.domain.PlaySessionRepository;
import com.scamguard.ai.domain.PlaySessionState;
import com.scamguard.ai.domain.PlaySessionStateRepository;
import com.scamguard.ai.domain.ScenarioCase;
import com.scamguard.ai.domain.ScenarioCaseRepository;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Component;

@Component
public class TestData {
    public static final UUID USER_ID = UUID.fromString("11111111-2222-3333-4444-555555555555");
    public static final String MEMO = "메모 원문: 내 전화번호 010-1234-5678, 비밀 계획";

    private final ScenarioCaseRepository cases;
    private final PlaySessionRepository sessions;
    private final PlaySessionStateRepository states;
    private final ActionEventRepository events;
    private final PlayDecisionRepository decisions;
    private final PlayEvaluationRepository evaluations;

    public TestData(ScenarioCaseRepository cases, PlaySessionRepository sessions, PlaySessionStateRepository states,
                    ActionEventRepository events, PlayDecisionRepository decisions, PlayEvaluationRepository evaluations) {
        this.cases = cases;
        this.sessions = sessions;
        this.states = states;
        this.events = events;
        this.decisions = decisions;
        this.evaluations = evaluations;
    }

    public record Event(String eventName, String objectId, String targetId, String eventData) {
        public static Event of(String name, String target) {
            return new Event(name, null, target, "{}");
        }
    }

    public record Seeded(UUID sessionId, UUID evaluationId) {}

    public static String content(String scenarioId, String caseType, String summary) {
        return """
                {
                  "caseSummary": "%s",
                  "evidence": [{"evidenceId": "%s_EVIDENCE_001", "fact": "%s 사례의 검증된 사실(%s)"}],
                  "messages": [{"messageId": "%s_MSG_001", "title": "첫 안내 메시지", "body": "본문"}],
                  "computerPages": [{"pageId": "%s_PAGE_002", "title": "공식 홈페이지", "keyFact": "공식 연락처가 게시되어 있음"}],
                  "phoneInquiries": [{"inquiryId": "%s_CALL_001", "title": "운영 여부 문의", "keyFact": "공식 답변: %s"}],
                  "preventionTips": ["공식 홈페이지와 연락처를 직접 확인한다.", "확인되지 않은 금전·개인정보 요청은 진행하지 않는다."]
                }""".formatted(summary, scenarioId, scenarioId, caseType, scenarioId, scenarioId, scenarioId,
                "SCAM".equals(caseType) ? "공식 운영이 아님" : "공식 운영이 맞음");
    }

    public Seeded seed(String scenarioId, String caseType, String difficulty, String content, List<Event> evs,
                       String stateData, String judgment, String responseAction, String reason,
                       boolean correct, int score, String completed, String missed, String risks, String outcome) {
        UUID caseId = UUID.randomUUID();
        cases.save(new ScenarioCase(caseId, scenarioId, scenarioId + "_" + caseType + "_" + difficulty + "_" + caseId.toString().substring(0, 8),
                caseType, difficulty, content, "{\"scoreRules\":{}}"));
        UUID sessionId = UUID.randomUUID();
        sessions.save(new PlaySession(sessionId, USER_ID, scenarioId, caseId, "EVALUATING"));
        states.save(new PlaySessionState(sessionId, stateData, MEMO));
        List<ActionEvent> rows = new ArrayList<>();
        long seq = 1;
        for (Event e : evs) {
            rows.add(new ActionEvent(UUID.randomUUID(), sessionId, seq++, e.eventName(), e.objectId(), e.targetId(), e.eventData()));
        }
        events.saveAll(rows);
        decisions.save(new PlayDecision(UUID.randomUUID(), sessionId, judgment, responseAction, reason));
        UUID evaluationId = UUID.randomUUID();
        evaluations.save(new PlayEvaluation(evaluationId, sessionId, correct, score, completed, missed, risks, outcome));
        return new Seeded(sessionId, evaluationId);
    }

    public Seeded seedSimple(String scenarioId, String caseType, String difficulty) {
        boolean scam = "SCAM".equals(caseType);
        return seed(scenarioId, caseType, difficulty, content(scenarioId, caseType, scenarioId + " " + caseType + " " + difficulty + " 사례"),
                List.of(new Event("OBJECT_INTERACTED", "COMPUTER", null, "{}"),
                        Event.of("OFFICIAL_INFO_VIEWED", scenarioId + "_PAGE_002"),
                        Event.of("PHONE_INQUIRY_SELECTED", scenarioId + "_CALL_001")),
                "{}", caseType, scam ? "REJECT_AND_REPORT" : "PROCEED_OFFICIAL",
                "공식 홈페이지 연락처로 문의해서 확인했습니다.", true, 80,
                "[\"공식 홈페이지 확인\",\"운영 여부 공식 문의\"]", "[]", "[]", scam ? "SAFE_HALT" : "SAFE_PROCEED");
    }
}
