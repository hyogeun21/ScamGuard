package com.scamguard.backend.feedback.validation;

import com.scamguard.backend.feedback.input.EventDescriber;
import com.scamguard.backend.feedback.model.FeedbackInput;
import com.scamguard.backend.feedback.model.FeedbackLabels;
import com.scamguard.backend.feedback.model.FeedbackOutput;
import com.scamguard.backend.feedback.validation.ValidationResult.Failure;
import com.scamguard.backend.feedback.validation.ValidationResult.Kind;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Token boundaries leave Korean particles intact. Never substitute inside JSON or ordinary Latin words. */
final class FeedbackLanguage {
    private static final Pattern TOKEN = Pattern.compile(
            "(?<![a-zA-Z0-9_])([a-zA-Z][a-zA-Z0-9]*(?:_[a-zA-Z0-9]+)+|[A-Z]{2,}|"
                    + "caseType|decisionCorrect|responseAction|performedActions|completedChecks|missedChecks|"
                    + "scenarioId|targetId|eventName|verifiedFacts|additionalFacts|displayTitle)(?![a-zA-Z0-9_])"
                    + "(?:(으로|로|을|를|은|는|이|가)(?=[\\s.,!?。]|$))?");
    private static final Pattern MATERIAL = Pattern.compile("(?i)(?:JOB|SIDE|INV|TRAVEL)_.+|[A-Z]+(?:_[A-Z]+)*_[0-9]+");
    private static final Map<String, String> TERMS = Map.of("NORMAL", "정상", "SCAM", "사기",
            "EASY", "쉬움", "MEDIUM", "보통", "HARD", "어려움");
    private static final Set<String> STATES = Set.of("CONFIRMED", "CANCELLED", "UNPAID", "PAID", "REFUNDED",
            "PENDING", "FOUND", "CORRECT", "INCORRECT", "COMPLETED", "AVAILABLE", "BLOCKED", "ANY", "ALL");
    private final Map<String, String> labels = new HashMap<>(TERMS);
    private final List<Failure> failures;

    FeedbackLanguage(FeedbackInput input, List<Failure> failures) {
        this.failures = failures;
        labels.put(input.scenarioId(), FeedbackLabels.SCENARIOS.get(input.scenarioId()));
        if (input.responseLabel() != null) labels.put(input.responseAction(), input.responseLabel());
        for (var action : input.performedActions()) {
            String event = action.eventName();
            String meaning = EventDescriber.label(event);
            if (meaning == null) continue;
            labels.put(event, meaning);
            String id = action.targetId();
            if (id != null && id.startsWith(input.scenarioId() + "_") && action.displayTitle() != null) {
                labels.merge(id, action.displayTitle(), (first, next) -> first.equals(next) ? first : "");
            }
        }
    }

    FeedbackOutput convert(FeedbackOutput out) {
        return new FeedbackOutput(text("summary", out.summary()), items("strengths", out.strengths()),
                items("improvements", out.improvements()), text("recommendation", out.recommendation()),
                items("preventionTips", out.preventionTips()));
    }

    private List<String> items(String field, List<String> values) {
        return values.stream().map(item -> text(field, item)).toList();
    }

    private String text(String field, String value) {
        Matcher matcher = TOKEN.matcher(value);
        StringBuilder result = new StringBuilder();
        while (matcher.find()) {
            String token = matcher.group(1);
            if (!internal(token)) continue;
            String replacement = labels.get(token);
            if (replacement == null || replacement.isBlank() || containsCode(replacement)
                    || ((token.equals("TRANSFER_UNVERIFIED") || token.equals("SUBMIT_UNVERIFIED"))
                        && !(field.equals("summary") && value.substring(matcher.end()).stripLeading().startsWith("선택했습니다")))) {
                failures.add(new Failure(Kind.CONTENT, field, MATERIAL.matcher(token).matches()
                        ? "MATERIAL_ID_EXPOSED" : "INTERNAL_CODE_EXPOSED"));
                continue;
            }
            String suffix = matcher.group(2);
            if (suffix != null) replacement += particle(replacement, suffix);
            matcher.appendReplacement(result, Matcher.quoteReplacement(replacement));
        }
        return matcher.appendTail(result).toString();
    }

    // Only adjust a separate particle directly attached to a translated Korean label.
    private static String particle(String label, String original) {
        char last = label.charAt(label.length() - 1);
        if (last < '가' || last > '힣') return original;
        int consonant = (last - '가') % 28;
        return switch (original) {
            case "로", "으로" -> consonant == 0 || consonant == 8 ? "로" : "으로";
            case "을", "를" -> consonant == 0 ? "를" : "을";
            case "은", "는" -> consonant == 0 ? "는" : "은";
            case "이", "가" -> consonant == 0 ? "가" : "이";
            default -> original;
        };
    }

    private static boolean internal(String token) {
        return token.contains("_") || Character.isLowerCase(token.charAt(0)) || TERMS.containsKey(token) || STATES.contains(token)
                || FeedbackLabels.SCENARIOS.containsKey(token);
    }

    private static boolean containsCode(String title) {
        return TOKEN.matcher(title).results().anyMatch(m -> internal(m.group(1)));
    }
}
