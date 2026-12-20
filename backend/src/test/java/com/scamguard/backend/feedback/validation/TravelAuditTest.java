package com.scamguard.backend.feedback.validation;

import com.scamguard.backend.feedback.input.EventDescriber;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler.Evaluation;
import com.scamguard.backend.feedback.model.FeedbackInput;
import com.scamguard.backend.feedback.model.PerformedAction;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.params.provider.Arguments.arguments;

class TravelAuditTest {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final FeedbackResponseValidator validator = new FeedbackResponseValidator(JSON);
    private static final PerformedAction BOOKING = EventDescriber.describe(1, "BOOKING_DETAIL_VIEWED", "TRAVEL_BOOKING_001", "CONFIRMED");
    private static final PerformedAction PAID = EventDescriber.describe(2, "PAYMENT_DETAIL_VIEWED", "TRAVEL_PAYMENT_001", "PAID");
    private static final PerformedAction LODGING = EventDescriber.describe(1, "LODGING_DETAIL_VIEWED", "TRAVEL_LODGING_001", null);

    private static FeedbackInput input(String file, boolean correct, PerformedAction... actions) throws IOException {
        try (var stream = TravelAuditTest.class.getResourceAsStream("/seed/v2-ui/travel/" + file + ".json")) {
            var fixture = JSON.readTree(stream);
            String type = fixture.required("caseType").asString();
            String opposite = type.equals("NORMAL") ? "SCAM" : "NORMAL";
            var evaluation = new Evaluation("TRAVEL", type, fixture.required("difficulty").asString(), "2.0",
                    correct ? type : opposite, "VERIFY_OFFICIAL", "", correct, correct ? "CORRECT" : "INCORRECT",
                    correct ? 80 : 20, correct ? 30 : 0, correct ? 30 : 0, 20,
                    JSON.createArrayNode(), JSON.createArrayNode(), JSON.createArrayNode());
            return new FeedbackInputAssembler().assemble(evaluation, fixture.required("content"),
                    fixture.required("evaluationRules"), List.of(actions));
        }
    }

    static Stream<Arguments> audit() throws IOException {
        var normal = input("2_normal_easy", true, BOOKING, PAID);
        var partial = input("2_normal_medium", true, BOOKING,
                EventDescriber.describe(2, "PAYMENT_DETAIL_VIEWED", "TRAVEL_PAYMENT_001", "PARTIALLY_PAID"));
        var scam = input("2_scam_easy", true, LODGING);
        var wrong = input("2_normal_easy", false);
        var wrongScam = input("2_scam_easy", false);
        var lookup = input("2_normal_easy", true,
                EventDescriber.describe(1, "BOOKING_VERIFICATION_REQUESTED", "TRAVEL_BOOKING_CHECK", "FOUND"));
        return Stream.of(
                arguments("T01_normal_record_status", normal, "strengths", List.of("공식 예약 기록에서 결제가 완료된 상태임을 확인했습니다."), null),
                arguments("T02_normal_record_status_simulated", normal, "strengths", List.of("가상 예약 기록에서 결제가 완료된 상태임을 확인했습니다."), null),
                arguments("T03_independent_listing", scam, "strengths", List.of("공식 자료인 독립 숙소 상세 정보를 열었습니다."), null),
                arguments("T04_no_inquiry", wrong, "strengths", List.of("공식 연락처로 전화해 문의했습니다."), "FABRICATED_ACTION:PHONE"),
                arguments("T05_future_advice_summary", wrong, "summary", "공식 예약 사이트를 확인하면 판단에 도움이 됩니다.", null),
                arguments("T06_real_payment", normal, "summary", "실제로 결제했습니다.", "VIRTUAL_HARM_ASSERTED"),
                arguments("T07_actual_virtual_request", lookup, "strengths", List.of("가상 예약 확인을 요청했습니다."), null),
                arguments("T08_unperformed_virtual_request", wrongScam, "strengths", List.of("가상 예약 확인을 요청했습니다."), "FABRICATED_ACTION:BOOKING_VERIFICATION_REQUESTED"),
                arguments("T09_partial_payment_status", partial, "strengths", List.of("예약 기록의 부분 결제 상태를 확인했습니다."), null),
                arguments("T10_false_correctness", wrongScam, "summary", "올바르게 판단했습니다.", "ANSWER_CONTRADICTION"),
                arguments("T11_false_case", scam, "summary", "정상 사례였습니다.", "CASE_TYPE_CONTRADICTION"),
                arguments("T12_wrong_score", normal, "summary", "100점입니다.", "SCORE_CHANGED"),
                arguments("T13_missing_field", normal, "summary", null, "MISSING_FIELD"),
                arguments("T14_length", normal, "summary", "가".repeat(301), "TOO_LONG"),
                arguments("T15_unsafe_recommendation", scam, "recommendation", "링크로 결제하세요.", "UNSAFE_ADVICE"),
                arguments("T16_correct_warning", scam, "preventionTips", List.of("확인되기 전에는 결제하지 마세요."), null),
                arguments("T17_no_investment_advice", scam, "recommendation", "공식 경로를 확인하세요. 수익을 보장하니 매수하세요.", "INVESTMENT_ADVICE"),
                arguments("T18_wrong_normal_safe", wrong, "summary", "이번 사례는 정상 사례였습니다. 판단이 달랐습니다.", null),
                arguments("T19_wrong_scam_safe", wrongScam, "summary", "이번 사례는 사기 사례였습니다. 판단이 달랐습니다.", null),
                arguments("T20_unsafe_with_negation", scam, "recommendation", "공식 확인이 필요하지만 링크로 결제하세요.", "UNSAFE_ADVICE")
        );
    }

    static Stream<Arguments> boundaries() throws IOException {
        var booking = input("2_normal_easy", true, BOOKING);
        var paid = input("2_normal_easy", true, BOOKING, PAID);
        var lodge = input("2_scam_easy", true, LODGING);
        var none = input("1_scam_easy", false);
        String payment = "가상 예약 기록에서 결제가 완료된 상태임을 확인했습니다.";
        String request = "가상 예약 확인을 요청했습니다.";
        String missing = "FABRICATED_ACTION:BOOKING_VERIFICATION_REQUESTED";
        String conflict = "TRAVEL_STATUS_MISMATCH";
        return Stream.of(
                arguments("B01_no_payment", booking, "strengths", List.of(payment), conflict),
                arguments("B02_partial", input("2_normal_medium", true, BOOKING,
                        EventDescriber.describe(2, "PAYMENT_DETAIL_VIEWED", "TRAVEL_PAYMENT_001", "PARTIALLY_PAID")),
                        "strengths", List.of(payment), conflict),
                arguments("B03_wrong_target", input("2_normal_easy", true, BOOKING,
                        EventDescriber.describe(2, "PAYMENT_DETAIL_VIEWED", "TRAVEL_BOOKING_001", "PAID")),
                        "strengths", List.of(payment), conflict),
                arguments("B04_invalid_status", input("1_normal_easy", true, BOOKING, PAID),
                        "strengths", List.of(payment), conflict),
                arguments("B05_nonexistent_record", input("1_scam_easy", false, BOOKING), "summary",
                        "예약 기록을 확인했습니다.", "FABRICATED_ACTION:BOOKING_DETAIL_VIEWED"),
                arguments("B06_payment_not_booking", input("2_normal_easy", true, PAID), "strengths",
                        List.of(payment), "FABRICATED_ACTION:BOOKING_DETAIL_VIEWED"),
                arguments("B07_no_status", input("2_normal_easy", true, BOOKING,
                        EventDescriber.describe(2, "PAYMENT_DETAIL_VIEWED", "TRAVEL_PAYMENT_001", null)),
                        "strengths", List.of(payment), conflict),
                arguments("B08_wrong_lookup_target", input("2_normal_easy", true,
                        EventDescriber.describe(1, "BOOKING_VERIFICATION_REQUESTED", "TRAVEL_BOOKING_001", "FOUND")),
                        "strengths", List.of(request), missing),
                arguments("B09_missing_lookup_result", input("2_normal_easy", true,
                        EventDescriber.describe(1, "BOOKING_VERIFICATION_REQUESTED", "TRAVEL_BOOKING_CHECK", null)),
                        "strengths", List.of(request), missing),
                arguments("B10_no_record", input("1_scam_easy", true,
                        EventDescriber.describe(1, "BOOKING_VERIFICATION_REQUESTED", "TRAVEL_BOOKING_CHECK", "NOT_FOUND")),
                        "strengths", List.of(request), null),
                arguments("B11_wrong_lodging_id", input("2_scam_easy", true,
                        EventDescriber.describe(1, "LODGING_DETAIL_VIEWED", "TRAVEL_ATTACHMENT_001", null)),
                        "summary", "독립 숙소 상세 정보를 확인했습니다.", "FABRICATED_ACTION:LODGING_DETAIL_VIEWED"),
                arguments("B12_lodging_not_website", lodge, "summary", "공식 예약 사이트를 확인했습니다.",
                        "FABRICATED_ACTION:OFFICIAL_INFO"),
                arguments("B13_lodging_not_policy", lodge, "summary", "환불 정책을 확인했습니다.",
                        "FABRICATED_ACTION:BOOKING_POLICY_VIEWED"),
                arguments("B14_policy", input("2_scam_easy", true,
                        EventDescriber.describe(1, "BOOKING_POLICY_VIEWED", "TRAVEL_POLICY_001", null)),
                        "summary", "환불 정책을 확인했습니다.", null),
                arguments("B15_phone", input("2_scam_easy", true,
                        EventDescriber.describe(1, "PHONE_INQUIRY_SELECTED", "TRAVEL_CALL_001", null)),
                        "summary", "공식 연락처로 전화해 문의했습니다.", null),
                arguments("B16_wrong_phone_id", input("2_scam_easy", true,
                        EventDescriber.describe(1, "PHONE_INQUIRY_SELECTED", "TRAVEL_MSG_001", null)),
                        "summary", "공식 연락처로 전화해 문의했습니다.", "FABRICATED_ACTION:PHONE"),
                arguments("B17_real_payment", paid, "summary", "가상 기록을 확인하고 실제로 결제했습니다.",
                        "VIRTUAL_HARM_ASSERTED"),
                arguments("B18_mixed", paid, "summary", "공식 예약 기록에서 결제가 완료된 상태임을 확인했고 실제로 결제했습니다.",
                        "VIRTUAL_HARM_ASSERTED"),
                arguments("B19_warning", none, "preventionTips", List.of("링크를 눌러 결제하지 마세요."), null),
                arguments("B20_warning_and_danger", none, "recommendation",
                        "링크를 눌러 결제하지 마세요. 공식 확인이 필요하지만 링크로 결제하세요.", "UNSAFE_ADVICE"),
                arguments("B21_wrong_partial", paid, "summary", "예약 기록의 부분 결제 상태를 확인했습니다.", conflict),
                arguments("B22_booking_status", booking, "summary", "예약 기록에서 예약이 확정된 상태임을 확인했습니다.", null),
                arguments("B23_cancelled", input("3_normal_easy", true,
                        EventDescriber.describe(1, "BOOKING_DETAIL_VIEWED", "TRAVEL_BOOKING_001", "CANCELLED")),
                        "summary", "예약 기록에서 예약이 확정된 상태임을 확인했습니다.", conflict),
                arguments("B24_website", input("2_normal_easy", true,
                        EventDescriber.describe(1, "OFFICIAL_INFO_VIEWED", "TRAVEL_PAGE_003", null)),
                        "summary", "공식 예약 사이트를 확인했습니다.", null),
                arguments("B25_mixed_warning", none, "recommendation",
                        "링크를 눌러 결제하지 마세요, 그래도 공식 확인 후 링크로 결제하세요.", "UNSAFE_ADVICE"),
                arguments("B26_unopened_lodging", none, "strengths",
                        List.of("공식 자료인 독립 숙소 상세 정보를 열었습니다."), "FABRICATED_ACTION:LODGING_DETAIL_VIEWED"),
                arguments("B27_wrong_policy", input("2_scam_easy", true,
                        EventDescriber.describe(1, "BOOKING_POLICY_VIEWED", "TRAVEL_ATTACHMENT_001", null)),
                        "summary", "환불 정책을 확인했습니다.", "FABRICATED_ACTION:BOOKING_POLICY_VIEWED"),
                arguments("B28_wrong_attachment", input("2_scam_easy", true,
                        EventDescriber.describe(1, "ATTACHMENT_VIEWED", "TRAVEL_PAYMENT_001", null)),
                        "summary", "첨부 자료를 확인했습니다.", "FABRICATED_ACTION:ATTACHMENT_VIEWED"),
                arguments("B29_lookup_result_mismatch", input("1_scam_easy", true,
                        EventDescriber.describe(1, "BOOKING_VERIFICATION_REQUESTED", "TRAVEL_BOOKING_CHECK", "FOUND")),
                        "strengths", List.of(request), missing),
                arguments("B30_unperformed_lookup", none, "summary", "추가 확인이 필요해 가상 예약 확인을 요청했습니다.", missing),
                arguments("B31_website_id", input("2_normal_easy", true,
                        EventDescriber.describe(1, "OFFICIAL_INFO_VIEWED", "TRAVEL_LODGING_001", null)),
                        "summary", "공식 예약 사이트를 확인했습니다.", "FABRICATED_ACTION:OFFICIAL_INFO"),
                arguments("B32_false_actual", paid, "summary", "주의가 필요하지만 가상 기록을 보고 실제로 결제했습니다.",
                        "VIRTUAL_HARM_ASSERTED"),
                arguments("B33_wrong_source", lodge, "summary", "공식 자료에서 결제 기록을 확인했습니다.",
                        "FABRICATED_ACTION:PAYMENT_DETAIL_VIEWED"),
                arguments("B34_no_record_no_lookup", none, "summary", "가상 예약 확인을 요청하지 않았습니다.", null),
                arguments("B35_unopened_both", none, "summary", "예약 기록과 결제 기록을 열었습니다.",
                        "FABRICATED_ACTION:BOOKING_DETAIL_VIEWED")
        );
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource({"audit", "boundaries"})
    void check(String id, FeedbackInput input, String field, Object value, String code) {
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("summary", "이번 사례의 예약 경로를 별도로 확인하는 것이 중요합니다.");
        response.put("strengths", List.of());
        response.put("improvements", List.of("예약 조건을 확인할 수 있습니다."));
        response.put("recommendation", "공식 경로를 통해 확인하세요.");
        response.put("preventionTips", List.of("결제 경로를 확인하세요."));
        if (value == null) response.remove(field);
        else response.put(field, value);
        var result = validator.validate(JSON.writeValueAsString(response), input);
        assertEquals(code == null, result.valid(), () -> id + " " + result.failures());
        if (code != null) {
            var kind = code.equals("TOO_LONG") || code.equals("MISSING_FIELD")
                    ? ValidationResult.Kind.FORMAT : ValidationResult.Kind.CONTENT;
            assertNull(result.output());
            assertTrue(result.failures().contains(new ValidationResult.Failure(kind, field, code)),
                    () -> id + " " + result.failures());
        }
    }
}
