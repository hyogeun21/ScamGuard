package com.scamguard.backend.feedback.validation;

import com.scamguard.backend.feedback.input.EventDescriber;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler.Evaluation;
import com.scamguard.backend.feedback.model.FeedbackInput;
import com.scamguard.backend.feedback.model.PerformedAction;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

class TravelValidationTest {
    private final JsonMapper json = JsonMapper.builder().build();
    private final FeedbackResponseValidator validator = new FeedbackResponseValidator(json);

    private FeedbackInput travel(List<PerformedAction> events) {
        var evaluation = new Evaluation("TRAVEL", "SCAM", "EASY", "2.0", "NORMAL", "VERIFY_OFFICIAL",
                "", false, "INCORRECT", 25, 0, 0, 25,
                json.createArrayNode(), json.createArrayNode(), json.createArrayNode());
        var content = json.createObjectNode().put("contentVersion", "2.0").put("contentRevision", "2.0.1");
        content.putArray("messages").addObject().put("id", "TRAVEL_MSG_001").put("title", "예약 안내");
        content.putObject("bookingVerificationRules").put("targetId", "TRAVEL_BOOKING_CHECK").put("resultStatus", "FOUND");
        content.putObject("bookingDetails").put("id", "TRAVEL_BOOKING_001");
        content.putObject("paymentDetails").put("id", "TRAVEL_PAYMENT_001").put("bookingId", "TRAVEL_BOOKING_001")
                .put("paymentStatus", "PARTIALLY_PAID");
        content.putArray("preventionTips").add("공식 창구를 확인하세요.");
        content.putArray("evidence").addObject().put("id", "TRAVEL_EVD_005").put("sourceType", "PAYMENT_DETAIL")
                .put("sourceId", "TRAVEL_PAYMENT_001").put("fact", "일부만 결제된 게임 기록");
        return new FeedbackInputAssembler().assemble(evaluation, content, json.createObjectNode(), events);
    }

    private ValidationResult validate(FeedbackInput input, String recommendation) {
        var out = json.createObjectNode().put("summary", "요청 경로를 점검해 보세요.")
                .put("recommendation", recommendation);
        out.putArray("strengths");
        out.putArray("improvements");
        out.putArray("preventionTips").add("독립된 창구에 문의하세요.");
        return validator.validate(out.toString(), input);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "공식 홈페이지를 열어 예약 기록과 결제 기록을 비교해 보세요.",
            "예약이 확정되었는지 공식 창구에서 확인하세요.",
            "결제가 완료되었는지 공식 앱에서 확인하세요.",
            "예약이 완료되었는지 공식 경로로 확인하세요.",
            "메시지를 확인했으니 다음에는 공식 홈페이지에서 예약 기록을 확인하세요."
    })
    void verificationAdviceDoesNotClaimAPastAction(String advice) {
        var message = EventDescriber.describe(1, "MESSAGE_VIEWED", "TRAVEL_MSG_001", null);
        var result = validate(travel(List.of(message)), advice);
        assertTrue(result.valid(), result.violations().toString());
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "공식 홈페이지를 열어 예약 기록을 확인했습니다. 다음에는 결제 내역도 확인하세요.",
            "결제가 완료되었습니다. 공식 창구에서 확인하세요.",
            "예약이 확정되었습니다. 공식 창구를 확인하세요.",
            "가상 예약 확인을 요청했습니다. 공식 정보도 확인하세요.",
            "공식 문의를 했습니다. 다음에는 정책을 확인하세요.",
            "공식 예약 기록을 확인했으니 다음에는 환불 정책을 확인하세요.",
            "예약이 확정되었는지 확인하세요. 먼저 입금하세요.",
            "공식 창구에서 확인하고 개인 계좌로 송금하세요."
    })
    void pastClaimsAndUnsafeAdviceStillFail(String text) {
        assertFalse(validate(travel(List.of()), text).valid());
    }

    @Test
    void virtualLookupIsSeparateFromPaymentEvidence() {
        var lookup = EventDescriber.describe(1, "BOOKING_VERIFICATION_REQUESTED", "TRAVEL_BOOKING_CHECK", "FOUND");
        var input = travel(List.of(lookup));
        assertTrue(input.verifiedFacts().isEmpty());
        assertEquals(1, input.additionalFacts().size());
        assertTrue(validate(input, "가상 예약 확인을 요청했습니다. 공식 창구에서 조건을 다시 확인하세요.").valid());
        assertFalse(validate(input, "결제 기록을 확인했습니다. 공식 창구를 이용하세요.").valid());
        assertFalse(validate(input, "실제 예약이 확정되었습니다. 공식 창구를 확인하세요.").valid());
        var payment = EventDescriber.describe(2, "PAYMENT_DETAIL_VIEWED", "TRAVEL_PAYMENT_001", "PARTIALLY_PAID");
        var seen = travel(List.of(lookup, payment));
        assertEquals("TRAVEL_EVD_005", seen.verifiedFacts().getFirst().evidenceId());
        assertTrue(seen.additionalFacts().isEmpty());
        assertTrue(validate(seen, "결제 기록을 확인했습니다. 부분 결제만으로 단정하지 말고 공식 창구를 확인하세요.").valid());
    }

    @Test
    void diagnosticsContainOnlyKnownFieldsAndCodes() {
        var input = travel(List.of());
        var invalid = validate(input, "공식 창구에서 예약 기록을 확인했습니다.");
        assertNull(invalid.output());
        assertTrue(invalid.failures().contains(new ValidationResult.Failure(ValidationResult.Kind.CONTENT,
                "recommendation", "FABRICATED_ACTION:BOOKING_DETAIL_VIEWED")));
        var malformed = validator.validate("{\"untrusted-name\":\"untrusted-value\",\"summary\":42}", input);
        assertNull(malformed.output());
        assertFalse(malformed.toString().contains("untrusted"));
        assertTrue(malformed.failures().contains(new ValidationResult.Failure(ValidationResult.Kind.FORMAT,
                "root", "UNKNOWN_FIELD")));
        assertTrue(malformed.failures().contains(new ValidationResult.Failure(ValidationResult.Kind.FORMAT,
                "summary", "WRONG_TYPE")));
        assertTrue(malformed.failures().contains(new ValidationResult.Failure(ValidationResult.Kind.FORMAT,
                "preventionTips", "MISSING_FIELD")));
        assertEquals(List.of("RESPONSE_TOO_LONG"), validator.validate("x".repeat(16001), input).violations());
    }
}
