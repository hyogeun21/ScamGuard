package com.scamguard.backend.feedback.input;

import com.scamguard.backend.feedback.model.*;
import com.scamguard.backend.feedback.model.FeedbackInput.Check;
import com.scamguard.backend.feedback.model.FeedbackInput.Match;
import java.util.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

@Component
public class FeedbackInputAssembler {
    public record Evaluation(String scenarioId, String caseType, String difficulty, String version,
                             String judgment, String responseAction, String reason, boolean correct, String outcome,
                             int score, int judgmentScore, int investigationScore, int responseScore,
                             JsonNode completed, JsonNode missed, JsonNode risks) {}

    public FeedbackInput assemble(Evaluation evaluation, JsonNode content, JsonNode rules,
                                  List<PerformedAction> actions) {
        return assemble(evaluation, content, rules, actions, null);
    }

    public FeedbackInput assemble(Evaluation evaluation, JsonNode content, JsonNode rules,
                                  List<PerformedAction> actions, JsonNode unlocks) {
        if ("TRAVEL".equals(evaluation.scenarioId())) {
            actions = actions.stream().filter(action -> matchesTravelSource(content, action)).toList();
        }
        actions = actions.stream()
                .filter(a -> a.targetId().isEmpty() || a.targetId().startsWith(evaluation.scenarioId() + "_"))
                .map(a -> EventDescriber.withTitle(a, content, unlocks))
                .filter(Objects::nonNull).toList();
        Set<Match> seen = new HashSet<>();
        Set<String> pages = new HashSet<>();
        for (var action : actions) {
            seen.add(new Match(action.eventName(), action.targetId()));
            switch (action.eventName()) {
                case "OFFICIAL_INFO_VIEWED", "DETAIL_VIEWED", "COMPUTER_PAGE_VIEWED",
                     "NOTICE_VIEWED", "FAQ_VIEWED" -> pages.add(action.targetId());
            }
        }
        List<VerifiedFact> verified = new ArrayList<>();
        List<VerifiedFact> additional = new ArrayList<>();
        for (var evidence : content.path("evidence")) {
            String source = evidence.required("sourceType").asString();
            String id = evidence.required("sourceId").asString();
            boolean opened = switch (source) {
                case "COMPUTER_PAGE" -> pages.contains(id);
                case "PHONE_INQUIRY" -> seen.contains(new Match("PHONE_INQUIRY_SELECTED", id));
                default -> seen.contains(new Match(source + "_VIEWED", id));
            };
            var fact = new VerifiedFact(evidence.required("id").asString(), evidence.required("fact").asString());
            (opened ? verified : additional).add(fact);
        }
        Map<String, String> modes = new HashMap<>();
        for (var check : rules.path("investigationChecks")) {
            modes.put(check.path("id").asText(), check.path("mode").asText("ANY"));
        }
        var e = evaluation;
        return new FeedbackInput(e.scenarioId(), e.caseType(), e.difficulty(),
                content.required("contentVersion").asString(), content.required("contentRevision").asString(),
                e.version(), e.judgment(), e.responseAction(), ReasonSanitizer.sanitize(e.reason()),
                e.correct(), e.outcome(), e.score(), e.judgmentScore(), e.investigationScore(), e.responseScore(),
                checks(e.completed(), modes, seen, true), checks(e.missed(), modes, seen, false),
                e.risks().valueStream().filter(JsonNode::isString).map(JsonNode::asString)
                        .filter(code -> code.matches("[A-Z_]{2,48}")).toList(),
                List.copyOf(actions), verified, additional,
                content.required("preventionTips").valueStream().map(JsonNode::asString).toList());
    }

    // Cross-check the session event against its own case before deriving facts or praising an action.
    private static boolean matchesTravelSource(JsonNode content, PerformedAction action) {
        String target = action.targetId();
        return switch (action.eventName()) {
            case "ATTACHMENT_VIEWED" -> containsId(content.path("attachments"), target);
            case "BOOKING_POLICY_VIEWED" -> content.path("bookingPolicy").path("id").isString()
                    && target.equals(content.path("bookingPolicy").path("id").asString());
            case "LODGING_DETAIL_VIEWED" -> containsId(content.path("lodgingListings"), target);
            case "PHONE_INQUIRY_SELECTED" -> containsId(content.path("phoneInquiries"), target);
            case "BOOKING_DETAIL_VIEWED" -> matchesRecord(content.path("bookingDetails"), action, "bookingStatus");
            case "PAYMENT_DETAIL_VIEWED" -> {
                var payment = content.path("paymentDetails");
                yield matchesRecord(payment, action, "paymentStatus")
                        && payment.path("bookingId").isString()
                        && payment.path("bookingId").equals(content.path("bookingDetails").path("id"));
            }
            case "BOOKING_VERIFICATION_REQUESTED" -> {
                var rules = content.path("bookingVerificationRules");
                yield "TRAVEL_BOOKING_CHECK".equals(target) && target.equals(rules.path("targetId").asText(""))
                        && action.status() != null && Set.of("FOUND", "NOT_FOUND", "PENDING").contains(action.status())
                        && action.status().equals(rules.path("resultStatus").asText(""));
            }
            case "OFFICIAL_INFO_VIEWED" -> content.path("computerPages").valueStream().anyMatch(page ->
                    target.equals(page.path("id").asText("")) && "OFFICIAL".equals(page.path("pageType").asText("")));
            default -> true;
        };
    }

    private static boolean containsId(JsonNode sources, String id) {
        return sources.valueStream().anyMatch(source -> id.equals(source.path("id").asText("")));
    }

    private static boolean matchesRecord(JsonNode source, PerformedAction action, String statusField) {
        return source.isObject() && action.targetId().equals(source.path("id").asText(""))
                && (action.status() == null || action.status().equals(source.path(statusField).asText("")));
    }

    private List<Check> checks(JsonNode rows, Map<String, String> modes, Set<Match> seen, boolean completed) {
        List<Check> result = new ArrayList<>();
        for (var row : rows) {
            String id = row.required("id").asString();
            if (!modes.containsKey(id)) throw new IllegalArgumentException("Unknown investigation goal");
            List<Match> matches = new ArrayList<>();
            for (var item : row.required("matched")) {
                var match = new Match(item.required("eventName").asString(), item.required("targetId").asString());
                if (!seen.contains(match)) throw new IllegalArgumentException("Missing event for matched check");
                matches.add(match);
            }
            if (completed && matches.isEmpty()) throw new IllegalArgumentException("Empty completed check");
            result.add(new Check(id, row.required("label").asString(), modes.get(id),
                    row.required("score").asInt(), matches));
        }
        return result;
    }
}
