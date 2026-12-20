package com.scamguard.backend.feedback.input;

import com.scamguard.backend.feedback.model.PerformedAction;
import java.util.Map;
import tools.jackson.databind.JsonNode;

public final class EventDescriber {
    private EventDescriber() {}

    private static final Map<String, String> MEANING = Map.ofEntries(
            Map.entry("MESSAGE_VIEWED", "상대 메시지 열람"),
            Map.entry("QUESTION_SELECTED", "상대방에게 질문"),
            Map.entry("COMPUTER_PAGE_VIEWED", "일반 페이지 조회"),
            Map.entry("DETAIL_VIEWED", "상세 자료 조회"),
            Map.entry("OFFICIAL_INFO_VIEWED", "공식 안내 열람"),
            Map.entry("FAQ_VIEWED", "공식 FAQ 열람"),
            Map.entry("NOTICE_VIEWED", "공식 공지 열람"),
            Map.entry("PHONE_CALL_STARTED", "통화 시작, 문의 완료와 구별"),
            Map.entry("PHONE_INQUIRY_SELECTED", "공식 문의 답변 확인"),
            Map.entry("NOTE_SAVED", "메모 저장"),
            Map.entry("HINT_USED", "힌트 이용"),
            Map.entry("WORK_TASK_COMPLETED", "가상 검수 수행, 업체 신뢰도와 무관"),
            Map.entry("SETTLEMENT_VIEWED", "가상 정산 내역 확인"),
            Map.entry("VIRTUAL_WITHDRAWAL_REQUESTED", "가상 출금 조건 확인"),
            Map.entry("INVESTMENT_APP_VIEWED", "가상 투자 앱 조회"),
            Map.entry("INVESTMENT_TRANSACTION_VIEWED", "가상 거래 내역 열람"),
            Map.entry("INVESTMENT_POLICY_VIEWED", "앱 출금 정책 확인"),
            Map.entry("ATTACHMENT_VIEWED", "예약 첨부 자료 열람"),
            Map.entry("LODGING_DETAIL_VIEWED", "독립 숙소 조회"),
            Map.entry("BOOKING_DETAIL_VIEWED", "예약 기록 확인"),
            Map.entry("PAYMENT_DETAIL_VIEWED", "결제 기록 확인"),
            Map.entry("BOOKING_POLICY_VIEWED", "예약·환불 정책 확인"),
            Map.entry("BOOKING_VERIFICATION_REQUESTED", "가상 예약 확인 요청"));

    public static PerformedAction describe(int order, String event, String id, String status) {
        String meaning = MEANING.get(event);
        if (meaning == null) throw new IllegalArgumentException("Unknown investigation event");
        if ("INV_PAGE_002".equals(id) && event.equals("DETAIL_VIEWED")) meaning = "금융업 등록 조회";
        if (status != null && !status.matches("[A-Z_]{2,48}|true|false")) status = null;
        if (status != null) meaning += " (게임 상태 " + status + ")";
        String target = id != null && id.matches("(JOB|SIDE|INV|TRAVEL)_[A-Z0-9_]{1,60}") ? id : "";
        return new PerformedAction(order, event, target, meaning, status, null);
    }

    public static String label(String event) {
        return MEANING.get(event);
    }

    private static final Map<String, String> PAGE_TYPES = Map.of(
            "COMPUTER_PAGE_VIEWED", "GENERAL", "DETAIL_VIEWED", "DETAIL",
            "OFFICIAL_INFO_VIEWED", "OFFICIAL", "NOTICE_VIEWED", "NOTICE", "FAQ_VIEWED", "FAQ");

    // Resolve only the target of a persisted session event, never enumerate available materials.
    static PerformedAction withTitle(PerformedAction action, JsonNode content, JsonNode unlocks) {
        String event = action.eventName();
        String id = action.targetId();
        String title;
        if (PAGE_TYPES.containsKey(event)) {
            var page = find(content.path("computerPages"), id);
            if (page == null || !PAGE_TYPES.get(event).equals(page.path("pageType").asText("")) ||
                    !unlocked(unlocks, "unlockedPageIds", id)) return null;
            title = page.path("title").asText("");
        } else {
            String list = switch (event) {
                case "MESSAGE_VIEWED" -> "unlockedMessageIds";
                case "QUESTION_SELECTED" -> "unlockedQuestionIds";
                case "PHONE_INQUIRY_SELECTED" -> "unlockedInquiryIds";
                case "WORK_TASK_COMPLETED" -> "unlockedTaskIds";
                case "ATTACHMENT_VIEWED" -> "unlockedAttachmentIds";
                case "LODGING_DETAIL_VIEWED" -> "unlockedLodgingListingIds";
                case "BOOKING_DETAIL_VIEWED" -> "unlockedBookingIds";
                case "PAYMENT_DETAIL_VIEWED" -> "unlockedPaymentIds";
                default -> null;
            };
            if (list != null && !unlocked(unlocks, list, id)) return null;
            var app = content.path("investmentApp");
            if ((event.startsWith("INVESTMENT_") || event.equals("VIRTUAL_WITHDRAWAL_REQUESTED"))
                    && !unlocked(unlocks, "unlockedInvestmentAppIds", app.path("id").asText(""))) return null;
            title = switch (event) {
                case "MESSAGE_VIEWED" -> title(content.path("messages"), id, "title", null);
                case "QUESTION_SELECTED" -> title(content.path("questions"), id, "prompt", null);
                case "PHONE_INQUIRY_SELECTED" -> title(content.path("phoneInquiries"), id, "questionText", null);
                case "WORK_TASK_COMPLETED" -> title(content.path("workTasks"), id, "productName", "가상 검수 업무");
                case "ATTACHMENT_VIEWED" -> title(content.path("attachments"), id, "title", "수신 첨부");
                case "LODGING_DETAIL_VIEWED" -> title(content.path("lodgingListings"), id, "lodgingName", "독립 숙소 검색");
                case "BOOKING_DETAIL_VIEWED" -> title(content.path("bookingDetails"), id, "title", "공식 예약 기록");
                case "PAYMENT_DETAIL_VIEWED" -> title(content.path("paymentDetails"), id, "title", "공식 결제 기록");
                case "BOOKING_POLICY_VIEWED" -> title(content.path("bookingPolicy"), id, "title", "예약·결제·환불 정책");
                case "BOOKING_VERIFICATION_REQUESTED" -> title(content.path("bookingVerificationRules"), id, "title", "가상 예약 확인");
                case "INVESTMENT_APP_VIEWED" -> title(app, id, "appName", "투자 앱");
                case "INVESTMENT_TRANSACTION_VIEWED" -> title(app.path("transactions"), id, "productName", "거래 내역");
                case "INVESTMENT_POLICY_VIEWED" -> title(content.path("investmentWithdrawalPolicy"), id, "title", "앱 출금 정책");
                case "VIRTUAL_WITHDRAWAL_REQUESTED" -> title(content.path("investmentWithdrawalRules"), id, "title", "가상 출금 가능 여부 조회");
                default -> "";
            };
        }
        if (title == null) return null;
        if (title.isBlank() || title.length() > 120 || title.chars().anyMatch(Character::isISOControl)) return action;
        return new PerformedAction(action.order(), event, id, action.description(), action.status(), title);
    }

    private static boolean unlocked(JsonNode state, String key, String id) {
        return state == null || state.path(key).valueStream().anyMatch(v -> id.equals(v.asText("")));
    }

    private static JsonNode find(JsonNode items, String id) {
        if (id == null || id.isBlank()) return null;
        if (items.isObject()) return id.equals(items.path("id").asText(items.path("targetId").asText(""))) ? items : null;
        return items.valueStream().filter(n -> id.equals(n.path("id").asText(""))).findFirst().orElse(null);
    }

    private static String title(JsonNode items, String id, String field, String defaultTitle) {
        var item = find(items, id);
        return item == null ? null : item.path(field).asText(defaultTitle);
    }
}
