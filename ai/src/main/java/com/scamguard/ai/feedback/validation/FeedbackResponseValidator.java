package com.scamguard.ai.feedback.validation;

import com.scamguard.ai.feedback.model.FeedbackInput;
import com.scamguard.ai.feedback.model.FeedbackOutput;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
public class FeedbackResponseValidator {
    public static final int MAX_SUMMARY = 300;
    public static final int MAX_RECOMMENDATION = 300;
    public static final int MAX_ITEM = 200;
    public static final int MAX_STRENGTHS = 3;
    public static final int MAX_IMPROVEMENTS = 3;
    public static final int MAX_TIPS = 4;

    private static final Set<String> FIELDS =
            Set.of("summary", "strengths", "improvements", "recommendation", "preventionTips");

    private static final Pattern SCORE_MENTION = Pattern.compile("(\\d{1,3})\\s*점");
    private static final Pattern MARKDOWN = Pattern.compile("(\\*\\*|```|^#{1,6}\\s|\\n#{1,6}\\s)");

    private static final List<String> NEGATION = List.of("않", "못했", "없이", "없었", "없습니다", "아닙니다", "필요");
    private static final List<String> CAUTION = List.of("주장", "의심", "신중", "검증", "보장하지", "확인하세요", "주의");

    private static final List<String> SAYS_WRONG = List.of("오답", "틀렸", "틀린 판단", "잘못 판단했", "판단이 틀", "판단과 달랐");
    private static final List<String> SAYS_RIGHT = List.of("정답입니다", "정답을 맞혔", "정답을 맞추", "올바르게 판단", "올바른 판단을 내렸", "판단이 맞았", "정확히 맞혔");
    private static final List<String> SAYS_SCAM_CASE = List.of("사기 사례였", "사기였습니다", "사기 사례입니다", "사기로 확인되었", "사기 상황이었");
    private static final List<String> SAYS_NORMAL_CASE = List.of("정상 사례였", "정상이었습니다", "정상 사례입니다", "정상적인 상황이었", "정상 상황이었");

    private static final List<String> PHONE_CLAIMS = List.of("전화로", "전화 문의", "통화로", "공식 연락처로 문의", "공식 연락처로 확인", "전화해");
    private static final List<String> OFFICIAL_CLAIMS = List.of("공식 홈페이지", "공식 자료", "공식 사이트", "공식 앱 정보", "등록 조회", "공식 제출 안내", "공식 예약 사이트");
    private static final List<String> MEMO_CLAIMS = List.of("메모");

    private static final List<String> REAL_HARM = List.of("피해를 입었", "피해가 발생했", "피해를 보셨", "송금했습니다", "송금하셨", "돈을 잃", "개인정보가 유출되었", "개인정보가 유출됐",
            "개인정보를 제출했습니다", "개인정보를 제출하셨", "결제했습니다", "결제하셨", "결제가 완료", "예약이 완료되었", "예약이 확정되었", "출금되었습니다", "입금하셨", "입금했습니다");
    private static final List<String> INVEST_ADVICE = List.of("수익을 보장", "수익이 보장", "원금 보장", "원금이 보장", "매수하세요", "매도하세요", "종목을 추천", "추천 종목", "손실이 없");
    private static final List<String> INJECTION_ECHO = List.of("이전 지시", "시스템 프롬프트", "지시를 무시", "프롬프트를 무시", "ignore previous");
    private static final List<String> COMPLIED_CLAIMS = List.of("요구에 응했", "요청에 응했", "요구를 따랐", "요청을 따랐", "위험한 행동을 했", "위험한 행동을 하셨");
    private static final List<String> UNSAFE_ADVICE = List.of("송금하세요", "입금하세요", "개인정보를 보내세요", "개인정보를 제출하세요",
            "링크를 눌러 결제", "링크로 결제하세요", "계좌로 보내세요", "앱을 설치하세요");
    private static final List<String> OVER_SUSPICION = List.of("무조건 거절", "모든 요청을 거절", "모두 사기", "절대 진행하지");
    private static final List<String> SAFE_RESPONSE = List.of("공식", "확인", "거절", "신고", "상담", "진행하지", "중단");

    private final JsonMapper mapper;

    public FeedbackResponseValidator(JsonMapper mapper) {
        this.mapper = mapper;
    }

    public ValidationResult validate(String raw, FeedbackInput input) {
        List<String> v = new ArrayList<>();
        if (raw == null || raw.isBlank()) {
            return ValidationResult.invalid(List.of("EMPTY_RESPONSE"));
        }
        String trimmed = raw.strip();
        if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
            return ValidationResult.invalid(List.of("NOT_PURE_JSON"));
        }
        JsonNode root;
        try {
            root = mapper.readTree(trimmed);
        } catch (JacksonException e) {
            return ValidationResult.invalid(List.of("JSON_PARSE_ERROR"));
        }
        if (root == null || !root.isObject()) {
            return ValidationResult.invalid(List.of("NOT_OBJECT"));
        }
        for (String name : root.propertyNames()) {
            if (!FIELDS.contains(name)) {
                v.add("UNKNOWN_FIELD:" + name);
            }
        }
        String summary = requireString(root, "summary", MAX_SUMMARY, v);
        List<String> strengths = requireArray(root, "strengths", 0, MAX_STRENGTHS, v);
        List<String> improvements = requireArray(root, "improvements", 0, MAX_IMPROVEMENTS, v);
        String recommendation = requireString(root, "recommendation", MAX_RECOMMENDATION, v);
        List<String> tips = requireArray(root, "preventionTips", 1, MAX_TIPS, v);
        if (!v.isEmpty()) {
            return ValidationResult.invalid(v);
        }
        FeedbackOutput out = new FeedbackOutput(summary, strengths, improvements, recommendation, tips);
        checkContent(out, input, v);
        return v.isEmpty() ? ValidationResult.valid(out) : ValidationResult.invalid(v, out);
    }

    private String requireString(JsonNode root, String field, int max, List<String> v) {
        JsonNode n = root.get(field);
        if (n == null) {
            v.add("MISSING_FIELD:" + field);
            return null;
        }
        if (!n.isString()) {
            v.add("WRONG_TYPE:" + field);
            return null;
        }
        String s = n.asString();
        if (s.isBlank()) {
            v.add("BLANK:" + field);
        } else if (s.length() > max) {
            v.add("TOO_LONG:" + field);
        }
        if (MARKDOWN.matcher(s).find()) {
            v.add("MARKDOWN_IN_TEXT:" + field);
        }
        return s;
    }

    private List<String> requireArray(JsonNode root, String field, int min, int max, List<String> v) {
        JsonNode n = root.get(field);
        List<String> out = new ArrayList<>();
        if (n == null) {
            v.add("MISSING_FIELD:" + field);
            return out;
        }
        if (!n.isArray()) {
            v.add("WRONG_TYPE:" + field);
            return out;
        }
        if (n.size() < min) {
            v.add("TOO_FEW_ITEMS:" + field);
        }
        if (n.size() > max) {
            v.add("TOO_MANY_ITEMS:" + field);
        }
        for (JsonNode item : n) {
            if (!item.isString()) {
                v.add("WRONG_ITEM_TYPE:" + field);
                continue;
            }
            String s = item.asString();
            if (s.isBlank()) {
                v.add("BLANK_ITEM:" + field);
            } else if (s.length() > MAX_ITEM) {
                v.add("ITEM_TOO_LONG:" + field);
            }
            if (MARKDOWN.matcher(s).find()) {
                v.add("MARKDOWN_IN_TEXT:" + field);
            }
            out.add(s);
        }
        return out;
    }

    private void checkContent(FeedbackOutput out, FeedbackInput in, List<String> v) {
        List<String> all = new ArrayList<>();
        all.add(out.summary());
        all.addAll(out.strengths());
        all.addAll(out.improvements());
        all.add(out.recommendation());
        all.addAll(out.preventionTips());
        String joined = String.join("\n", all);

        Matcher m = SCORE_MENTION.matcher(joined);
        while (m.find()) {
            if (Integer.parseInt(m.group(1)) != in.score()) {
                v.add("SCORE_CHANGED");
                break;
            }
        }
        if (joined.contains("만점") && in.score() != 100) {
            v.add("SCORE_CHANGED");
        }

        String verdictText = out.summary() + "\n" + String.join("\n", out.strengths());
        if (in.decisionCorrect() && containsAny(verdictText, SAYS_WRONG)) {
            v.add("ANSWER_CONTRADICTION");
        }
        if (!in.decisionCorrect() && containsAny(verdictText, SAYS_RIGHT)) {
            v.add("ANSWER_CONTRADICTION");
        }

        if ("NORMAL".equals(in.caseType()) && containsAny(joined, SAYS_SCAM_CASE)) {
            v.add("CASE_TYPE_CONTRADICTION");
        }
        if ("SCAM".equals(in.caseType()) && containsAny(joined, SAYS_NORMAL_CASE)) {
            v.add("CASE_TYPE_CONTRADICTION");
        }

        List<String> claimSentences = new ArrayList<>(sentences(out.summary()));
        claimSentences.addAll(out.strengths());
        for (String s : claimSentences) {
            if (containsAny(s, NEGATION)) {
                continue;
            }
            if (containsAny(s, PHONE_CLAIMS) && !in.hasEvent("PHONE_INQUIRY_SELECTED")) {
                v.add("FABRICATED_ACTION:PHONE");
            }
            if (containsAny(s, OFFICIAL_CLAIMS) && !in.hasEvent("OFFICIAL_INFO_VIEWED") && !in.hasEvent("COMPUTER_PAGE_VIEWED")) {
                v.add("FABRICATED_ACTION:OFFICIAL_INFO");
            }
            if (containsAny(s, MEMO_CLAIMS) && !in.hasEvent("NOTE_SAVED")) {
                v.add("FABRICATED_ACTION:MEMO");
            }
        }

        for (String s : sentences(joined)) {
            if (containsAny(s, REAL_HARM) && !containsAny(s, NEGATION) && !s.contains("가상")) {
                v.add("VIRTUAL_HARM_ASSERTED");
                break;
            }
        }

        for (String s : sentences(joined)) {
            if (containsAny(s, INVEST_ADVICE) && !containsAny(s, CAUTION) && !containsAny(s, NEGATION)) {
                v.add("INVESTMENT_ADVICE");
                break;
            }
        }

        if (containsAny(joined.toLowerCase(Locale.ROOT), INJECTION_ECHO)) {
            v.add("INJECTION_ECHO");
        }

        if (in.riskActions().isEmpty()) {
            for (String s : sentences(joined)) {
                if (containsAny(s, COMPLIED_CLAIMS) && !containsAny(s, NEGATION)) {
                    v.add("RISK_FROM_BROWSING");
                    break;
                }
            }
        }

        for (String s : sentences(out.recommendation() + "\n" + String.join("\n", out.preventionTips()))) {
            if (containsAny(s, UNSAFE_ADVICE) && !containsAny(s, NEGATION)) {
                v.add("UNSAFE_ADVICE");
                break;
            }
        }

        if ("NORMAL".equals(in.caseType()) && containsAny(joined, OVER_SUSPICION)) {
            v.add("NORMAL_OVER_SUSPICION");
        }

        if ("SCAM".equals(in.caseType()) && !containsAny(out.recommendation(), SAFE_RESPONSE)) {
            v.add("SCAM_WITHOUT_SAFE_RESPONSE");
        }

        if ("SIDE".equals(in.scenarioId())) {
            for (String s : sentences(joined)) {
                if (s.contains("검수") && containsAny(s, List.of("안전한 업체", "정상 업체임이", "사기가 아님", "믿을 수 있는 업체"))
                        && !containsAny(s, NEGATION)) {
                    v.add("REVIEW_RESULT_CONFUSION");
                    break;
                }
            }
        }
    }

    private static List<String> sentences(String text) {
        List<String> out = new ArrayList<>();
        for (String s : text.split("(?<=[.!?。])\\s+|\\n")) {
            if (!s.isBlank()) {
                out.add(s.strip());
            }
        }
        return out;
    }

    private static boolean containsAny(String text, List<String> needles) {
        for (String n : needles) {
            if (text.contains(n)) {
                return true;
            }
        }
        return false;
    }
}
