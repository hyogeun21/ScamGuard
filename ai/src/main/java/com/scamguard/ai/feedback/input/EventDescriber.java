package com.scamguard.ai.feedback.input;

import java.util.Map;
import tools.jackson.databind.JsonNode;

public final class EventDescriber {
    private static final Map<String, String> MEANING = Map.ofEntries(
            Map.entry("OBJECT_INTERACTED", "오브젝트 화면을 열었음(내부 정보를 모두 확인했다는 뜻은 아님)"),
            Map.entry("MESSAGE_VIEWED", "메시지 상세 내용을 확인함(메시지의 주장은 공식 사실이 아님)"),
            Map.entry("QUESTION_SELECTED", "상대 담당자·운영자에게 준비된 질문을 선택함(공식 기관 문의가 아님)"),
            Map.entry("COMPUTER_PAGE_VIEWED", "컴퓨터 일반 페이지를 조회함(공식성 비교를 했다는 뜻은 아님)"),
            Map.entry("DETAIL_VIEWED", "특정 항목의 상세 정보를 확인함"),
            Map.entry("OFFICIAL_INFO_VIEWED", "공식 확인 자료를 열람함"),
            Map.entry("PHONE_CALL_STARTED", "공식 연락처로 가상 통화를 시작함(문의 완료는 아님)"),
            Map.entry("PHONE_INQUIRY_SELECTED", "공식 연락처 통화에서 문의 항목을 선택하고 답변을 확인함"),
            Map.entry("NOTE_SAVED", "조사 메모를 저장함(메모 내용이 검증되었다는 뜻은 아님, 원문은 전달하지 않음)"),
            Map.entry("TASK_SUBMITTED", "게임 내 상품·주문 검수 결과를 제출함(검수 결과는 부업의 사기 여부 판단이 아님)"),
            Map.entry("SETTLEMENT_VIEWED", "게임 내 정산 내역을 확인함(표시된 금액은 가상 데이터이며 실제 수령이 아님)"),
            Map.entry("VIRTUAL_WITHDRAWAL_REQUESTED", "게임 내 가상 출금을 요청함(실제 금융 거래·피해가 아님)"),
            Map.entry("CHATROOM_JOINED", "투자 정보방에 참여함(투자·신뢰 행동으로 단정 금지)"),
            Map.entry("CHAT_MESSAGE_VIEWED", "정보방 채팅 내용을 확인함(내용에 동의했다는 뜻은 아님)"),
            Map.entry("ATTACHMENT_VIEWED", "수익 인증 등 첨부 자료를 열람함(실제 수익 검증이 아님)"),
            Map.entry("INVESTMENT_APP_VIEWED", "게임 내 가상 투자 앱에 진입함(실제 투자 실행이 아님)"),
            Map.entry("LODGING_SEARCHED", "숙소를 검색함(숙소 진위 검증이 아님)"),
            Map.entry("LODGING_DETAIL_VIEWED", "특정 숙소의 상세 정보를 확인함(예약 권한 검증이 아님)"),
            Map.entry("BOOKING_INQUIRY_SENT", "게임 내 예약 문의를 전송함(예약 확정이 아님)"),
            Map.entry("BOOKING_PROCEEDED", "가상 예약 정보 화면으로 진행함(실제 예약 완료가 아님)"),
            Map.entry("PAYMENT_GUIDE_VIEWED", "가상 결제 안내를 열람함(실제 결제·피해가 아님)"));

    private EventDescriber() {}

    public static String describe(String eventName, ContentIndex.Item item, JsonNode eventData, String txResult) {
        StringBuilder sb = new StringBuilder(MEANING.getOrDefault(eventName, "기록된 행동: " + eventName));
        if (item != null && item.title() != null) {
            sb.append(" — 대상: ").append(item.title());
        }
        if (item != null && item.keyFact() != null
                && (eventName.equals("OFFICIAL_INFO_VIEWED") || eventName.equals("PHONE_INQUIRY_SELECTED")
                    || eventName.equals("DETAIL_VIEWED") || eventName.equals("COMPUTER_PAGE_VIEWED")
                    || eventName.equals("MESSAGE_VIEWED") || eventName.equals("QUESTION_SELECTED"))) {
            sb.append(" — 이 화면에서 확인 가능한 내용: ").append(item.keyFact());
        }
        if (eventName.equals("TASK_SUBMITTED") && eventData != null && eventData.has("reviewResult")) {
            sb.append(" — 제출한 검수 결과: ").append(eventData.get("reviewResult").asString());
        }
        if (txResult != null) {
            sb.append(" — 게임 내 처리 결과: ").append(txResult);
        }
        return sb.toString();
    }
}
