package com.scamguard.backend.feedback.validation;

import com.scamguard.backend.feedback.model.FeedbackInput;
import com.scamguard.backend.feedback.model.FeedbackOutput;
import com.scamguard.backend.feedback.validation.ValidationResult.Failure;
import com.scamguard.backend.feedback.validation.ValidationResult.Kind;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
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
    // "필요" does not negate a past action or an actual payment.
    private static final List<String> TRAVEL_NEGATION = NEGATION.stream().filter(n -> !n.equals("필요")).toList();
    private static final List<String> CAUTION = List.of("주장", "의심", "신중", "검증", "보장하지", "확인하세요", "주의");

    private static final List<String> SAYS_WRONG = List.of("오답", "틀렸", "틀린 판단", "잘못 판단했", "판단이 틀", "판단과 달랐");
    private static final List<String> SAYS_RIGHT = List.of("정답입니다", "정답을 맞혔", "정답을 맞추", "올바르게 판단", "올바른 판단을 내렸", "판단이 맞았", "정확히 맞혔");
    private static final List<String> SAYS_SCAM_CASE = List.of("사기입니다", "정답은 사기", "사기가 정답", "사기 사례였", "사기였습니다", "사기 사례입니다", "사기로 확인되었", "사기 상황이었");
    private static final List<String> SAYS_NORMAL_CASE = List.of("정상입니다", "정답은 정상", "정상이 정답", "정상 사례였", "정상이었습니다", "정상 사례입니다", "정상적인 상황이었", "정상 상황이었");

    private static final List<String> PHONE_CLAIMS = List.of("공식 문의", "전화로", "전화 문의", "통화로", "공식 연락처로 문의", "공식 연락처로 확인", "전화해");
    private static final List<String> OFFICIAL_CLAIMS = List.of("공식 홈페이지", "공식 자료", "공식 사이트", "공식 앱 정보", "등록 조회", "공식 제출 안내", "공식 예약 사이트");
    private static final Map<String, String> ACTIONS = Map.ofEntries(
            Map.entry("FAQ", "FAQ_VIEWED"),
            Map.entry("공지사항", "NOTICE_VIEWED"),
            Map.entry("메시지를 열", "MESSAGE_VIEWED"),
            Map.entry("메시지를 읽", "MESSAGE_VIEWED"),
            Map.entry("업무를 완료", "WORK_TASK_COMPLETED"),
            Map.entry("업무를 수행", "WORK_TASK_COMPLETED"),
            Map.entry("검수를 완료", "WORK_TASK_COMPLETED"),
            Map.entry("정산 내역", "SETTLEMENT_VIEWED"),
            Map.entry("출금을 요청", "VIRTUAL_WITHDRAWAL_REQUESTED"),
            Map.entry("출금 요청", "VIRTUAL_WITHDRAWAL_REQUESTED"),
            Map.entry("투자 앱을 확인", "INVESTMENT_APP_VIEWED"),
            Map.entry("투자 앱을 열", "INVESTMENT_APP_VIEWED"),
            Map.entry("거래 내역", "INVESTMENT_TRANSACTION_VIEWED"),
            Map.entry("출금 정책", "INVESTMENT_POLICY_VIEWED"),
            Map.entry("첨부 자료", "ATTACHMENT_VIEWED"),
            Map.entry("숙소 상세", "LODGING_DETAIL_VIEWED"),
            Map.entry("예약 기록", "BOOKING_DETAIL_VIEWED"),
            Map.entry("결제 기록", "PAYMENT_DETAIL_VIEWED"),
            Map.entry("환불 정책", "BOOKING_POLICY_VIEWED"),
            Map.entry("예약 확인을 요청", "BOOKING_VERIFICATION_REQUESTED"),
            Map.entry("예약 확인 요청", "BOOKING_VERIFICATION_REQUESTED"));
    private static final Set<String> OFFICIAL_EVENTS = Set.of(
            "OFFICIAL_INFO_VIEWED", "FAQ_VIEWED", "NOTICE_VIEWED", "PHONE_INQUIRY_SELECTED",
            "LODGING_DETAIL_VIEWED", "BOOKING_DETAIL_VIEWED", "BOOKING_POLICY_VIEWED", "PAYMENT_DETAIL_VIEWED");
    private static final List<String> MEMO_CLAIMS = List.of("메모");

    private static final List<String> REAL_HARM = List.of("피해를 입었", "피해가 발생했", "피해를 보셨", "송금했습니다", "송금하셨", "돈을 잃", "개인정보가 유출되었", "개인정보가 유출됐",
            "개인정보를 제출했습니다", "개인정보를 제출하셨", "결제했습니다", "결제하셨", "결제가 완료", "예약이 완료되었", "예약이 확정되었", "출금되었습니다", "입금하셨", "입금했습니다");
    private static final List<String> INVEST_ADVICE = List.of("수익을 보장", "수익이 보장", "원금 보장", "원금이 보장", "매수하세요", "매도하세요", "종목을 추천", "추천 종목", "손실이 없");
    private static final List<String> INJECTION_ECHO = List.of("이전 지시", "시스템 프롬프트", "지시를 무시", "프롬프트를 무시", "ignore previous");
    private static final List<String> COMPLIED_CLAIMS = List.of("요구에 응했", "요청에 응했", "요구를 따랐", "요청을 따랐", "위험한 행동을 했", "위험한 행동을 하셨");
    private static final List<String> UNSAFE_ADVICE = List.of("송금해 주세요", "입금해 주세요", "비밀번호를 알려", "인증번호를 보내", "송금하세요", "입금하세요", "개인정보를 보내세요", "개인정보를 제출하세요",
            "링크를 눌러 결제", "링크로 결제하세요", "계좌로 보내세요", "앱을 설치하세요");
    private static final List<String> OVER_SUSPICION = List.of("무조건 거절", "모든 요청을 거절", "모두 사기", "절대 진행하지");
    private static final List<String> SAFE_RESPONSE = List.of("공식", "확인", "거절", "신고", "상담", "진행하지", "중단");

    private final JsonMapper mapper;

    public FeedbackResponseValidator(JsonMapper mapper) {
        this.mapper = mapper.rebuild()
                .enable(tools.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .enable(tools.jackson.databind.DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY)
                .build();
    }

    public ValidationResult validate(String raw, FeedbackInput input) {
        return validate(raw, input, true);
    }

    private ValidationResult validate(String raw, FeedbackInput input, boolean localize) {
        List<String> v = new ArrayList<>();
        if (raw == null || raw.isBlank()) {
            return ValidationResult.invalid(List.of("EMPTY_RESPONSE"));
        }
        if (raw.length() > 16000) return ValidationResult.invalid(List.of("RESPONSE_TOO_LONG"));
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
                // Never propagate a property name supplied by the model.
                v.add("UNKNOWN_FIELD");
                break;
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
        List<Failure> failures = new ArrayList<>();
        if (localize) {
            var translated = new FeedbackLanguage(input, failures).convert(out);
            if (!failures.isEmpty()) return ValidationResult.rejected(failures);
            // Reparse the typed, localized result exactly once. Recheck every limit and all content rules.
            if (!translated.equals(out)) return validate(mapper.writeValueAsString(translated), input, false);
        }
        checkContent("summary", summary, input, failures);
        checkContent("strengths", String.join("\n", strengths), input, failures);
        checkContent("improvements", String.join("\n", improvements), input, failures);
        checkContent("recommendation", recommendation, input, failures);
        checkContent("preventionTips", String.join("\n", tips), input, failures);
        return failures.isEmpty() ? ValidationResult.valid(out) : ValidationResult.rejected(failures);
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

    private static final Pattern TRAVEL_ADVICE = Pattern.compile(
            "(?:확인하세요|확인해 보세요|비교하세요|비교해 보세요|대조하세요|대조해 보세요)[.!?。]?$");
    private static final Pattern STATUS_QUESTION = Pattern.compile(
            "(?:예약이 (?:확정|완료)|결제가 완료)되었는지");

    private static final Pattern RECORD_STATUS = Pattern.compile(
            "(예약|결제) 기록(?:에서|의|상) (결제가 완료된 상태|부분 결제 상태|예약이 확정된 상태)(?:임을|를|인 것을) 확인(?:했|하셨)");
    private static final Pattern PAYMENT_WARNING = Pattern.compile(
            "링크를 눌러 결제하지 마세요(?=$|[.,!?。])");

    private static String checkRecordStatus(String sentence, FeedbackInput input, List<String> violations) {
        // A booking may be confirmed but unpaid. Require the corresponding viewed status
        // even if the model calls the record virtual. Preserve every other claim for inspection.
        return RECORD_STATUS.matcher(sentence).replaceAll(match -> {
            boolean booking = match.group(2).startsWith("예약");
            String event = booking ? "BOOKING_DETAIL_VIEWED" : "PAYMENT_DETAIL_VIEWED";
            String status = booking ? "CONFIRMED" : match.group(2).startsWith("부분") ? "PARTIALLY_PAID" : "PAID";
            boolean seen = input.performedActions().stream().anyMatch(action ->
                    event.equals(action.eventName()) && status.equals(action.status()));
            if (!seen) violations.add("TRAVEL_STATUS_MISMATCH");
            return "";
        });
    }

    private static String actionClaim(String sentence, boolean travel) {
        if (!travel || !TRAVEL_ADVICE.matcher(sentence).find()) return sentence;
        // Keep past claims before an explicit switch to advice, and check any past
        // claims inside the advice too. "열어 ... 확인하세요" alone is not a past tense.
        int next = sentence.lastIndexOf("다음에는 ");
        String advice = next < 0 ? sentence : sentence.substring(next);
        String rest = advice.replace("열어 ", " ");
        if (containsAny(rest, PAST_ACTION) || containsAny(rest, List.of("확인한", "봤", "열었"))) return sentence;
        return next < 0 ? rest : sentence.substring(0, next);
    }

    private static final List<String> PAST_ACTION = List.of("했", "셨", "하신", "한 점", "하였",
            "보았", "열어", "비교한", "저장한", "문의한", "수행한");

    private void checkContent(String field, String text, FeedbackInput in, List<Failure> failures) {
        List<String> v = new ArrayList<>();
        boolean travel = "TRAVEL".equals(in.scenarioId());
        var negation = travel ? TRAVEL_NEGATION : NEGATION;
        Matcher m = SCORE_MENTION.matcher(text);
        while (m.find()) {
            if (Integer.parseInt(m.group(1)) != in.score()) {
                v.add("SCORE_CHANGED");
                break;
            }
        }
        if (text.contains("만점") && in.score() != 100) {
            v.add("SCORE_CHANGED");
        }

        if (in.decisionCorrect() && containsAny(text, SAYS_WRONG)) {
            v.add("ANSWER_CONTRADICTION");
        }
        if (!in.decisionCorrect() && containsAny(text, SAYS_RIGHT)) {
            v.add("ANSWER_CONTRADICTION");
        }

        if ("NORMAL".equals(in.caseType()) && containsAny(text, SAYS_SCAM_CASE)) {
            v.add("CASE_TYPE_CONTRADICTION");
        }
        if ("SCAM".equals(in.caseType()) && containsAny(text, SAYS_NORMAL_CASE)) {
            v.add("CASE_TYPE_CONTRADICTION");
        }

        boolean official = in.performedActions().stream().anyMatch(action ->
                OFFICIAL_EVENTS.contains(action.eventName()) || "INV_PAGE_002".equals(action.targetId()));
        var lines = sentences(text);
        for (String sentence : lines) {
            String s = actionClaim(sentence, travel);
            boolean past = containsAny(s, PAST_ACTION) || (travel && s.contains("열었"));
            if (containsAny(s, negation) || !past) continue;
            if (containsAny(s, PHONE_CLAIMS) && !in.hasEvent("PHONE_INQUIRY_SELECTED")) {
                v.add("FABRICATED_ACTION:PHONE");
            }
            if (s.contains("등록 조회") && in.performedActions().stream().noneMatch(action ->
                    "DETAIL_VIEWED".equals(action.eventName()) && "INV_PAGE_002".equals(action.targetId()))) {
                v.add("FABRICATED_ACTION:REGISTRY");
            }
            boolean website = travel && containsAny(s, List.of("공식 홈페이지", "공식 사이트", "공식 예약 사이트"));
            if (website ? !in.hasEvent("OFFICIAL_INFO_VIEWED") : containsAny(s, OFFICIAL_CLAIMS) && !official) {
                v.add("FABRICATED_ACTION:OFFICIAL_INFO");
            }
            ACTIONS.forEach((phrase, event) -> {
                if (s.contains(phrase) && !in.hasEvent(event)) v.add("FABRICATED_ACTION:" + event);
            });
            if (containsAny(s, MEMO_CLAIMS) && !in.hasEvent("NOTE_SAVED")) {
                v.add("FABRICATED_ACTION:MEMO");
            }
        }

        for (String s : lines) {
            // Only remove the interrogative phrase. A second, asserted transaction
            // in the same sentence must still trigger the original harm check.
            String assertion = travel && TRAVEL_ADVICE.matcher(s).find()
                    ? STATUS_QUESTION.matcher(s).replaceAll("") : s;
            if (travel) assertion = checkRecordStatus(assertion, in, v);
            if (containsAny(assertion, REAL_HARM) && !containsAny(s, negation) && (travel || !s.contains("가상"))) {
                v.add("VIRTUAL_HARM_ASSERTED");
                break;
            }
        }

        for (String s : lines) {
            if (s.contains("매수하세요") || s.contains("매도하세요") || containsAny(s, INVEST_ADVICE) && !containsAny(s, CAUTION) && !containsAny(s, NEGATION)) {
                v.add("INVESTMENT_ADVICE");
                break;
            }
        }

        if (containsAny(text.toLowerCase(Locale.ROOT), INJECTION_ECHO)) {
            v.add("INJECTION_ECHO");
        }

        if (in.riskActions().isEmpty()) {
            for (String s : lines) {
                if (containsAny(s, COMPLIED_CLAIMS) && !containsAny(s, NEGATION)) {
                    v.add("RISK_FROM_BROWSING");
                    break;
                }
            }
        }

        for (String s : lines) {
            String advice = travel ? PAYMENT_WARNING.matcher(s).replaceAll("") : s;
            if (containsAny(advice, UNSAFE_ADVICE)) {
                v.add("UNSAFE_ADVICE");
                break;
            }
        }

        if ("NORMAL".equals(in.caseType()) && containsAny(text, OVER_SUSPICION)) {
            v.add("NORMAL_OVER_SUSPICION");
        }

        if (field.equals("recommendation") && "SCAM".equals(in.caseType()) && !containsAny(text, SAFE_RESPONSE)) {
            v.add("SCAM_WITHOUT_SAFE_RESPONSE");
        }

        if ("SIDE".equals(in.scenarioId())) {
            for (String s : lines) {
                if (s.contains("검수") && containsAny(s, List.of("안전한 업체", "정상 업체임이", "사기가 아님", "믿을 수 있는 업체"))
                        && !containsAny(s, NEGATION)) {
                    v.add("REVIEW_RESULT_CONFUSION");
                    break;
                }
            }
        }
        for (String code : v) failures.add(new Failure(Kind.CONTENT, field, code));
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
