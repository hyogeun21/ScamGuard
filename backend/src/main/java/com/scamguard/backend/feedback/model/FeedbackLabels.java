package com.scamguard.backend.feedback.model;

import java.util.Map;

/** Display labels only. Scores and submitted choices remain server-owned. */
public final class FeedbackLabels {
    private FeedbackLabels() {}

    public static final Map<String, String> SCENARIOS = Map.of(
            "JOB", "채용 사기", "SIDE", "재택부업 사기", "INV", "투자 리딩방 사기", "TRAVEL", "숙소 예약 사기");

    public static String response(String scenario, String code) {
        if (code == null) return null;
        boolean tools = "INV".equals(scenario) || "TRAVEL".equals(scenario);
        return switch (code) {
            case "CONTINUE_OFFICIAL" -> "공식 채용 절차 계속하기";
            case "CONTINUE_VERIFIED_WORK" -> "확인된 업무 계속하기";
            case "CONTINUE_CURRENT_SERVICE" -> "현재 서비스 계속 이용";
            case "STOP_USE" -> "현재 서비스 이용 중단";
            case "REFUSE_UNVERIFIED_PAYMENT" -> "검증되지 않은 납부 요구 거절";
            case "VERIFY_OFFICIAL" -> tools ? "공식 경로로 추가 확인" : "공식 경로로 확인하기";
            case "REFUSE_PERSONAL_DEPOSIT" -> "개인 자금 선입금 거절하기";
            case "STOP_AND_REPORT" -> tools ? "진행 중단 및 신고" : "중단하고 신고하기";
            case "SUBMIT_UNVERIFIED" -> "확인되지 않은 경로로 자료 제출하기";
            case "TRANSFER_UNVERIFIED" -> "확인되지 않은 요청에 송금하기";
            default -> null;
        };
    }
}
