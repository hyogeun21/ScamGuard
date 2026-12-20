package com.scamguard.backend.feedback.input;

import java.util.List;
import java.util.stream.Collectors;

final class ReasonSanitizer {
    private ReasonSanitizer() {}

    // Only fixed educational categories leave the server, never substrings or masked free text.
    private static final List<String> TOPICS = List.of(
            "공식", "문의", "비교", "불일치", "담당자", "서류", "개인정보", "선입금", "검수", "정산",
            "수수료", "보증금", "등록", "정보방", "수익", "출금", "예약", "결제", "환불", "숙소");

    static String sanitize(String reason) {
        if (reason == null) return "";
        return TOPICS.stream().filter(reason::contains).collect(Collectors.joining(", "));
    }
}
