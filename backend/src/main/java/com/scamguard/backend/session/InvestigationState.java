package com.scamguard.backend.session;

import java.util.*;
import tools.jackson.databind.JsonNode;

final class InvestigationState {
    private InvestigationState() {}

    static Map<String,Object> describe(JsonNode content, JsonNode state, String step) {
        var response = new LinkedHashMap<String,Object>();
        String difficulty = state.path("difficulty").asText();
        response.put("difficulty", difficulty);
        response.put("currentStepId", step);
        response.put("introduction", content.path("introduction").asText());
        response.put("website", content.path("website"));
        var opened = new HashSet<String>();
        state.path("openedIds").forEach(n -> opened.add(n.asText()));
        var messages = new ArrayList<Map<String,Object>>();
        var comparison = new ArrayList<Map<String,Object>>();
        var unlocked = new HashSet<String>();
        state.path("unlockedMessageIds").forEach(n -> unlocked.add(n.asText()));
        for (var message : content.path("messages")) {
            String id = message.path("id").asText();
            if (!unlocked.contains(id)) continue;
            String text = state.path("selectedVariants").path(id).asText();
            boolean read = opened.contains(id);
            var item = PublicMessage.describe(message, text);
            item.put("read", read);
            messages.add(item);
            if (read) comparison.add(material(id, "MESSAGE", message.path("title").asText(),
                    message.path("senderDisplayName").asText(), text));
        }
        ScenarioMaterials.describe(content, state, response);
        response.put("messages", messages);
        var used = new ArrayList<Map<String,String>>();
        for (var id : state.path("usedHintIds")) {
            int i = id.asText().equals("HINT_1") ? 0 : 1;
            used.add(Map.of("id", id.asText(), "text", content.required("hints").get(i).asText()));
        }
        response.put("usedHints", used);
        response.put("remainingHints", difficulty.equals("MEDIUM") ? 2-used.size() : 0);
        if (difficulty.equals("EASY")) response.put("guide", content.required("guide").asText());
        if (difficulty.equals("EASY") || difficulty.equals("MEDIUM") && used.size() == 2) {
            for (var page : content.path("computerPages")) {
                String id = page.path("id").asText();
                if (opened.contains(id)) comparison.add(material(id, page.path("sourceLabel").asText(),
                        page.path("title").asText(), page.path("sourceLabel").asText(), page.path("body").asText()));
            }
            ScenarioMaterials.addComparison(content, state, comparison);
            response.put("comparison", comparison);
            if (content.has("comparisonTopics")) {
                var groups = new ArrayList<Map<String,Object>>();
                for (var topic : content.required("comparisonTopics")) {
                    var sender = openedMaterials(topic.required("senderIds"), comparison);
                    var official = openedMaterials(topic.required("officialIds"), comparison);
                    if (!sender.isEmpty() && !official.isEmpty()) {
                        groups.add(Map.of("title", topic.required("title").asText(),
                                "sender", sender, "official", official));
                    }
                }
                response.put("comparisonGroups", groups);
            }
        }
        return response;
    }

    private static Map<String,Object> material(String id, String source, String title, String label, String text) {
        return Map.of("id", id, "source", source, "title", title, "sourceLabel", label, "text", text);
    }

    private static List<Map<String,Object>> openedMaterials(JsonNode ids, List<Map<String,Object>> opened) {
        Set<String> members = new HashSet<>();
        ids.forEach(id -> members.add(id.asText()));
        return opened.stream().filter(item -> members.contains(item.get("id"))).toList();
    }
}
