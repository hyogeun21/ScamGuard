package com.scamguard.ai.feedback.input;

import java.util.ArrayList;
import java.util.List;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.JsonNodeFactory;

public final class JsonColumns {
    private JsonColumns() {}

    public static JsonNode read(JsonMapper mapper, String raw) {
        if (raw == null || raw.isBlank()) {
            return JsonNodeFactory.instance.missingNode();
        }
        JsonNode node = mapper.readTree(raw);
        if (node.isString()) {
            node = mapper.readTree(node.asString());
        }
        return node;
    }

    public static List<String> stringListOrEmpty(JsonMapper mapper, String raw) {
        try {
            return stringList(mapper, raw);
        } catch (RuntimeException e) {
            return List.of();
        }
    }

    public static List<String> stringList(JsonMapper mapper, String raw) {
        JsonNode node = read(mapper, raw);
        List<String> out = new ArrayList<>();
        if (node.isArray()) {
            for (JsonNode item : node) {
                if (item.isString()) {
                    out.add(item.asString());
                } else if (item.isObject() && item.has("label")) {
                    out.add(item.get("label").asString());
                } else if (!item.isNull()) {
                    out.add(item.toString());
                }
            }
        }
        return out;
    }
}
