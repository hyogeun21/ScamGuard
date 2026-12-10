package com.scamguard.ai.feedback.input;

import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import tools.jackson.databind.JsonNode;

public final class ContentIndex {
    public record Item(String id, String title, String keyFact) {}

    private final Map<String, Item> items = new HashMap<>();

    public ContentIndex(JsonNode content) {
        walk(content);
    }

    public Optional<Item> find(String id) {
        return id == null ? Optional.empty() : Optional.ofNullable(items.get(id));
    }

    private void walk(JsonNode node) {
        if (node == null) {
            return;
        }
        if (node.isObject()) {
            String id = firstId(node);
            if (id != null && !items.containsKey(id)) {
                String title = text(node, "title", "label", "name", "subject");
                String keyFact = text(node, "keyFact", "fact", "answerSummary");
                if (title != null || keyFact != null) {
                    items.put(id, new Item(id, title, keyFact));
                }
            }
            for (JsonNode child : node.values()) {
                walk(child);
            }
        } else if (node.isArray()) {
            for (JsonNode child : node) {
                walk(child);
            }
        }
    }

    private static final List<String> IDENTITY_KEYS = List.of("id", "messageId", "questionId", "pageId", "inquiryId",
            "taskId", "settlementId", "appId", "listingId", "bookingId", "roomId", "attachmentId", "materialId");
    private static final List<String> REFERENCE_PREFIXES = List.of("sender", "related", "linked", "parent", "case", "session");

    private static String firstId(JsonNode obj) {
        for (String key : IDENTITY_KEYS) {
            JsonNode v = obj.get(key);
            if (v != null && v.isString()) {
                return v.asString();
            }
        }
        Iterator<String> names = obj.propertyNames().iterator();
        while (names.hasNext()) {
            String name = names.next();
            boolean reference = REFERENCE_PREFIXES.stream().anyMatch(name::startsWith);
            if (name.endsWith("Id") && !name.equals("evidenceId") && !reference && obj.get(name).isString()) {
                return obj.get(name).asString();
            }
        }
        return null;
    }

    private static String text(JsonNode obj, String... keys) {
        for (String k : keys) {
            JsonNode v = obj.get(k);
            if (v != null && v.isString() && !v.asString().isBlank()) {
                return v.asString();
            }
        }
        return null;
    }
}
