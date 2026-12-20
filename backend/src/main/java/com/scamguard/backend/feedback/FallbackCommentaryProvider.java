package com.scamguard.backend.feedback;

import java.io.IOException;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
final class FallbackCommentaryProvider {
    private final JsonNode templates;

    FallbackCommentaryProvider(JsonMapper mapper) throws IOException {
        try (var in = new ClassPathResource("fallback/fallback-commentary.json").getInputStream()) {
            templates = mapper.readTree(in);
        }
    }

    JsonNode defaultTips(String scenario, String type) {
        var tips = templates.path(scenario).path(type).path("defaultTips");
        return tips.isArray() ? tips : tools.jackson.databind.node.JsonNodeFactory.instance.arrayNode();
    }
}
