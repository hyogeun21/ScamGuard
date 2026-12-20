package com.scamguard.backend.feedback.validation;

import com.scamguard.backend.feedback.input.EventDescriber;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler.Evaluation;
import com.scamguard.backend.feedback.model.FeedbackInput;
import com.scamguard.backend.feedback.model.PerformedAction;
import java.io.IOException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.junit.jupiter.api.Assertions.*;

class FeedbackLanguageTest {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final FeedbackResponseValidator validator = new FeedbackResponseValidator(JSON);
    private static final PerformedAction MESSAGE = EventDescriber.describe(1,"MESSAGE_VIEWED","INV_MSG_007",null);

    private FeedbackInput input(String file, boolean correct, ObjectNode state, PerformedAction... events) throws IOException {
        try (var stream = getClass().getResourceAsStream("/seed/v2-ui/" + file + ".json")) {
            var row = JSON.readTree(stream);
            String type = row.required("caseType").asString();
            String opposite = "NORMAL".equals(type) ? "SCAM" : "NORMAL";
            var evaluation = new Evaluation(row.required("scenarioId").asString(), type,
                    row.required("difficulty").asString(), "2.0", correct ? type : opposite, "VERIFY_OFFICIAL",
                    "", correct, correct ? "CORRECT" : "INCORRECT", correct ? 50 : 20, correct ? 30 : 0, 0, 20,
                    JSON.createArrayNode(), JSON.createArrayNode(), JSON.createArrayNode());
            return new FeedbackInputAssembler().assemble(evaluation, row.required("content"),
                    row.required("evaluationRules"), List.of(events), state);
        }
    }

    private ObjectNode messageState() {
        var state = JSON.createObjectNode();
        state.putArray("unlockedMessageIds").add("INV_MSG_007").add("INV_MSG_001");
        return state;
    }

    private ObjectNode response(String summary) {
        var out = JSON.createObjectNode().put("summary", summary).put("recommendation","공식 경로를 확인하세요.");
        out.putArray("strengths");
        out.putArray("improvements");
        out.putArray("preventionTips").add("독립된 경로로 확인하세요.");
        return out;
    }

    @Test
    void sameIdUsesThisCasesTitleInAllFiveFields() throws IOException {
        var a = input("inv/1_normal_medium", true, messageState(), MESSAGE);
        var b = input("inv/2_normal_medium", true, messageState(), MESSAGE);
        assertEquals("유료 서비스 신청 안내", a.performedActions().getFirst().displayTitle());
        assertEquals("실적 안내 조건", b.performedActions().getFirst().displayTitle());
        var out = response("INV 시나리오의 MEDIUM 난이도에서 NORMAL 사례를 올바르게 판단했습니다.");
        out.putArray("strengths").add("INV_MSG_007 메시지를 읽었습니다.");
        out.putArray("improvements").add("MESSAGE_VIEWED 이후 공식 안내와 비교해 보세요.");
        out.put("recommendation", "VERIFY_OFFICIAL 선택을 기억하세요.");
        out.putArray("preventionTips").add("INV_MSG_007 같은 메시지는 공식 창구에서 확인하세요.");
        var result = validator.validate(out.toString(), a);
        assertTrue(result.valid(), () -> result.failures().toString());
        assertEquals("투자 리딩방 사기 시나리오의 보통 난이도에서 정상 사례를 올바르게 판단했습니다.", result.output().summary());
        assertTrue(result.output().strengths().getFirst().startsWith("유료 서비스 신청 안내"));
        assertTrue(result.output().improvements().getFirst().startsWith("상대 메시지 열람"));
        assertTrue(result.output().recommendation().startsWith("공식 경로로 추가 확인"));
        assertTrue(result.output().preventionTips().getFirst().startsWith("유료 서비스 신청 안내"));
        assertTrue(validator.validate(out.toString(), b).output().strengths().getFirst().startsWith("실적 안내 조건"));
    }

    @ParameterizedTest
    @ValueSource(strings={"summary","strengths","improvements","recommendation","preventionTips"})
    void rejectUnopenedCrossScenarioUnknownAndUnperformed(String field) throws IOException {
        var data = input("inv/1_normal_medium", true, messageState(), MESSAGE);
        for (String token : List.of("INV_MSG_001", "JOB_MSG_007", "INV_MSG_999", "inv_msg_007",
                "PHONE_INQUIRY_SELECTED", "STOP_USE", "TRAVEL", "UNKNOWN_CODE", "REFUND_PENDING")) {
            var out = response("경로를 확인하세요.");
            if (field.equals("summary") || field.equals("recommendation")) out.put(field, token);
            else out.putArray(field).add(token);
            var invalid = validator.validate(out.toString(), data);
            assertFalse(invalid.valid());
            String code = token.contains("_MSG_") || token.contains("_msg_") ? "MATERIAL_ID_EXPOSED" : "INTERNAL_CODE_EXPOSED";
            assertTrue(invalid.failures().contains(new ValidationResult.Failure(ValidationResult.Kind.CONTENT, field, code)));
            assertNull(invalid.output());
        }
    }

    @Test
    void koreanParticlesFollowTheResolvedLabel() throws IOException {
        var data = input("inv/1_normal_medium", false, messageState(), MESSAGE);
        var result = validator.validate(response("INV_MSG_007을 읽고 NORMAL를 SCAM으로 판단했습니다.").toString(), data);
        assertTrue(result.valid());
        assertEquals("유료 서비스 신청 안내를 읽고 정상을 사기로 판단했습니다.", result.output().summary());
        assertFalse(validator.validate(response("caseType을 확인하세요.").toString(), data).valid());
    }

    @Test
    void requireUnlockAndMatchingEvent() throws IOException {
        var locked = input("inv/1_normal_medium",true,JSON.createObjectNode(), MESSAGE);
        assertTrue(locked.performedActions().isEmpty());
        var wrongType = input("inv/1_normal_medium",true,messageState(),
                EventDescriber.describe(1,"PHONE_INQUIRY_SELECTED","INV_MSG_007",null));
        assertTrue(wrongType.performedActions().isEmpty());
        var state = messageState();
        state.putArray("unlockedInquiryIds").add("INV_CALL_001");
        var inquiry = input("inv/1_normal_medium",true,state,
                EventDescriber.describe(1,"PHONE_INQUIRY_SELECTED","INV_CALL_001",null));
        assertTrue(inquiry.performedActions().getFirst().displayTitle().endsWith("?"));
        var travel = JSON.createObjectNode();
        travel.putArray("unlockedBookingIds").add("TRAVEL_BOOKING_001");
        travel.putArray("unlockedPaymentIds").add("TRAVEL_PAYMENT_001");
        var records = input("travel/1_normal_easy",true,travel,
                EventDescriber.describe(1,"BOOKING_DETAIL_VIEWED","TRAVEL_BOOKING_001","CONFIRMED"),
                EventDescriber.describe(2,"PAYMENT_DETAIL_VIEWED","TRAVEL_PAYMENT_001","UNPAID"));
        assertEquals(List.of("공식 예약 기록","공식 결제 기록"),
                records.performedActions().stream().map(PerformedAction::displayTitle).toList());
    }

    @Test
    void checkEverySafetyRuleAfterConversion() throws IOException {
        var data = input("inv/1_normal_medium", true, messageState(), MESSAGE);
        for (var item : java.util.Map.of(
                "정답은 SCAM입니다.", "CASE_TYPE_CONTRADICTION",
                "NORMAL 사례에서 99점입니다.", "SCORE_CHANGED",
                "NORMAL 사례에서 잘못 판단했습니다.", "ANSWER_CONTRADICTION",
                "INV_MSG_007을 보고 전화 문의를 했습니다.", "FABRICATED_ACTION:PHONE",
                "INV_MSG_007을 보고 송금하세요.", "UNSAFE_ADVICE",
                "가".repeat(288) + " INV_MSG_007", "TOO_LONG:summary").entrySet()) {
            var result = validator.validate(response(item.getKey()).toString(), data);
            assertTrue(result.violations().contains(item.getValue()), result.violations().toString());
        }
        var untouched = "JOBLESS, SCAMGUARD, FAQ 및 URL을 구별하세요.";
        assertEquals(untouched, validator.validate(response(untouched).toString(), data).output().summary());
    }

    @ParameterizedTest
    @ValueSource(strings={"job","side","inv","travel"})
    void bothAnswersAndBothMistakes(String scenario) throws IOException {
        for (String kind : List.of("normal","scam")) {
            for (boolean correct : List.of(true,false)) {
                var data = input(scenario + "/1_" + kind + "_easy",correct,JSON.createObjectNode());
                String text = "이번 사례는 " + data.caseType() + " 사례였습니다. " +
                        (correct ? "올바르게 판단했습니다." : "판단이 달랐습니다.");
                var result = validator.validate(response(text).toString(),data);
                assertTrue(result.valid(), () -> result.failures().toString());
                assertFalse(result.output().summary().contains(data.caseType()));
            }
        }
    }
}
