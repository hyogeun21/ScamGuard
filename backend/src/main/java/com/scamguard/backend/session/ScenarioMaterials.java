package com.scamguard.backend.session;

import com.scamguard.backend.event.EventContext;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Public projections of the educational tools. Listing a tool never records a view. */
public final class ScenarioMaterials {
    private ScenarioMaterials() {}

    private static final Map<String,String> ACTIONS = Map.of(
            "CONTINUE_CURRENT_SERVICE","현재 서비스 계속 이용", "VERIFY_OFFICIAL","공식 경로로 추가 확인",
            "STOP_AND_REPORT","진행 중단 및 신고", "STOP_USE","현재 서비스 이용 중단",
            "REFUSE_UNVERIFIED_PAYMENT","검증되지 않은 납부 요구 거절");

    private enum Tool {
        INVESTMENT_APP_VIEWED("INV", "investmentApp", "unlockedInvestmentAppIds", "투자 앱", "appName operatorName serviceDescription principalAmount displayedBalance displayedProfit displayedReturnRate displayedWithdrawableAmount"),
        INVESTMENT_TRANSACTION_VIEWED("INV", "transactions", null, "거래 내역", "transactionType occurredAt productName amount status"),
        INVESTMENT_POLICY_VIEWED("INV", "investmentWithdrawalPolicy", null, "앱 출금 정책", "minimumAmount feeAmount processingTime conditions"),
        VIRTUAL_WITHDRAWAL_REQUESTED("INV", "investmentWithdrawalRules", null, "가상 출금 가능 여부 조회", "resultStatus resultMessage availableAmount additionalPaymentAmount"),
        ATTACHMENT_VIEWED("TRAVEL", "attachments", "unlockedAttachmentIds", "수신 첨부", "title sourceLabel documentType body"),
        LODGING_DETAIL_VIEWED("TRAVEL", "lodgingListings", "unlockedLodgingListingIds", "독립 숙소 검색", "lodgingName lodgingType address operatorName officialWebsite officialContact bookingChannels sourceLabel updatedAt"),
        BOOKING_DETAIL_VIEWED("TRAVEL", "bookingDetails", "unlockedBookingIds", "공식 예약 기록", "bookingNumber lodgingName roomName checkInDate checkOutDate guestCount bookingChannel bookingStatus roomAmount additionalAmount totalAmount sourceLabel"),
        PAYMENT_DETAIL_VIEWED("TRAVEL", "paymentDetails", "unlockedPaymentIds", "공식 결제 기록", "bookingId totalAmount paidAmount remainingAmount refundedAmount paymentStatus paymentMethod paymentChannel paymentDeadline sourceLabel"),
        BOOKING_POLICY_VIEWED("TRAVEL", "bookingPolicy", null, "예약·결제·환불 정책", "reservationConditions paymentConditions changeConditions cancellationConditions refundConditions sourceLabel"),
        BOOKING_VERIFICATION_REQUESTED("TRAVEL", "bookingVerificationRules", null, "가상 예약 확인", "resultStatus resultMessage bookingId");

        final String scenario, field, unlock, title, fields;
        Tool(String scenario, String field, String unlock, String title, String fields) {
            this.scenario = scenario;
            this.field = field;
            this.unlock = unlock;
            this.title = title;
            this.fields = fields;
        }
    }

    public static boolean supports(String scenario, String event) {
        return Arrays.stream(Tool.values()).anyMatch(t -> t.scenario.equals(scenario) && t.name().equals(event));
    }

    private static String scenario(JsonNode content) {
        if (!"2.0.1".equals(content.path("contentRevision").asText())) return "";
        JsonNode data = content.path("scenarioData");
        if (data.has("investmentCompany")) return "INV";
        if (data.has("lodging")) return "TRAVEL";
        return "";
    }

    private static boolean includes(JsonNode ids, String id) {
        return ids.valueStream().anyMatch(n -> id.equals(n.asText()));
    }

    private static Map<String,Object> fields(JsonNode n, String keys) {
        Map<String,Object> out = new LinkedHashMap<>();
        for (String k : keys.split(" ")) if (n.has(k)) out.put(k, n.get(k));
        return out;
    }

    private record Item(Tool tool, String id, String title, JsonNode data) {
        Map<String,Object> metadata() {
            return Map.of("eventName", tool.name(), "targetId", id, "title", title);
        }
        ObjectNode detail(ObjectNode state) {
            ObjectNode result = state.objectNode();
            result.put("id", id);
            fields(data, tool.fields).forEach((k,v) -> result.set(k,(JsonNode)v));
            if (tool == Tool.INVESTMENT_APP_VIEWED || tool == Tool.ATTACHMENT_VIEWED) {
                String key = tool == Tool.ATTACHMENT_VIEWED ? "fields" : "balanceHistory";
                var array = result.putArray(key);
                for (var row : data.path(key)) {
                    ObjectNode entry = array.addObject();
                    fields(row, key.equals("fields") ? "label value" : "recordedAt balance")
                            .forEach((k,v) -> entry.set(k,(JsonNode)v));
                }
            }
            return result;
        }
    }

    private static List<Item> items(JsonNode content, JsonNode state) {
        List<Item> items = new ArrayList<>();
        String scenario = scenario(content);
        for (Tool t : Tool.values()) {
            if (!t.scenario.equals(scenario)) continue;
            JsonNode data = content.path(t.field);
            if (t.scenario.equals("INV") && !includes(state.path("unlockedInvestmentAppIds"),
                    content.path("investmentApp").path("id").asText())) continue;
            if (t == Tool.INVESTMENT_TRANSACTION_VIEWED) {
                var app = content.path("investmentApp");
                if (!state.path("openedToolDetails").has(app.path("id").asText())) continue;
                data = app.path("transactions");
            }
            for (var n : data.isArray() ? data : List.of(data)) {
                if (!n.isObject()) continue;
                String id = n.path("id").asText(n.path("targetId").asText(""));
                if (id.isBlank() || t.unlock != null && !includes(state.path(t.unlock), id)) continue;
                String title = n.path("title").asText(n.path("appName").asText(n.path("productName").asText(t.title)));
                items.add(new Item(t, id, title, n));
            }
        }
        return items;
    }

    public static Map<String,Object> open(EventContext ctx) {
        if (!ctx.scenarioId().equals(scenario(ctx.content())) || ctx.selectedResult() != null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이 사례에 적용할 수 없는 요청입니다.");
        Item item = items(ctx.content(), ctx.state()).stream().filter(i ->
                i.tool.name().equals(ctx.eventName()) && i.id.equals(ctx.targetId())).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "조회 가능한 자료가 아닙니다."));
        ObjectNode opened = ctx.state().withObjectProperty("openedToolDetails");
        if (!opened.has(item.id)) opened.set(item.id,item.detail(ctx.state()));
        return fields(opened.required(item.id), "id " + item.tool.fields + " fields balanceHistory");
    }

    public static void describe(JsonNode content, JsonNode state, Map<String,Object> response) {
        String sc = scenario(content);
        if (sc.isEmpty()) return;
        JsonNode codes = content.required("responseActionCodes");
        response.put("responseActionCodes", codes);
        response.put("responseActions", codes.valueStream().map(n -> Map.of("code",n.asText(),
                "label",ACTIONS.get(n.asText()))).toList());
        response.put("tools", items(content,state).stream().map(Item::metadata).toList());
        response.put("openedToolDetails", state.has("openedToolDetails") ? state.required("openedToolDetails") : Map.of());
        if (sc.equals("INV")) {
            response.put("investmentCompany", fields(content.path("scenarioData").path("investmentCompany"),
                    "companyName companyDescription businessType serviceDescription officialContact"));
            response.put("chatRooms", content.path("chatRooms").valueStream()
                    .filter(r -> includes(state.path("unlockedChatRoomIds"),r.path("id").asText()))
                    .map(r -> fields(r, "id title type")).toList());
        } else {
            response.put("lodging", fields(content.path("scenarioData").path("lodging"),
                    "lodgingName lodgingType operatorName description address officialContact"));
            response.put("bookingPlatform", fields(content.path("bookingPlatform"),
                    "id platformName operatorName description websiteAddress officialContact"));
        }
    }

    public static void addComparison(JsonNode content, JsonNode state, List<Map<String,Object>> comparison) {
        if (scenario(content).isEmpty()) return;
        for (Item item : items(content,state)) {
            JsonNode seen = state.path("openedToolDetails").path(item.id);
            if (!seen.isObject()) continue;
            String text = seen.path("body").asText(seen.path("conditions").asText(seen.path("resultMessage").asText("")));
            if (text.isEmpty()) {
                var values = seen.properties().stream().filter(e -> !List.of("id","sourceLabel").contains(e.getKey())
                        && e.getValue().isValueNode() && !e.getValue().isNull()).map(e -> e.getValue().asText()).toList();
                text = String.join(" · ",values);
            }
            comparison.add(Map.of("id",item.id,"source",item.tool.name(),"title",item.title,
                    "sourceLabel",seen.path("sourceLabel").asText(item.tool.title),"text",text));
        }
        for (var q : content.path("phoneInquiries")) {
            String id = q.path("id").asText();
            if (includes(state.path("usedInquiryIds"),id)) comparison.add(Map.of("id",id,"source","PHONE_INQUIRY",
                    "sourceLabel","공식 문의","title",q.path("questionText").asText(),
                    "text",state.path("selectedVariants").path(id).asText()));
        }
    }
}
