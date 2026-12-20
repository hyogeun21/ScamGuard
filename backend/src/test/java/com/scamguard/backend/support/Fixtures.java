package com.scamguard.backend.support;

import com.scamguard.backend.feedback.model.FeedbackInput;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import org.springframework.core.io.ClassPathResource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

public final class Fixtures {
    public static final JsonMapper MAPPER = JsonMapper.builder().build();

    public record Bad(String expect, String raw) {}

    public record Play(String id, String behavior, FeedbackInput input, String goodRaw, List<Bad> bad) {
        @Override
        public String toString() {
            return id;
        }
    }

    private static List<Play> cache;

    private Fixtures() {}

    public static synchronized List<Play> plays() {
        if (cache != null) {
            return cache;
        }
        try (InputStream in = new ClassPathResource("fixtures/plays.json").getInputStream()) {
            JsonNode root = MAPPER.readTree(in);
            List<Play> out = new ArrayList<>();
            for (JsonNode p : root) {
                List<Bad> bad = new ArrayList<>();
                for (JsonNode b : p.path("bad")) {
                    String raw = b.has("raw") ? b.get("raw").asString() : MAPPER.writeValueAsString(b.get("response"));
                    bad.add(new Bad(b.get("expect").asString(), raw));
                }
                out.add(new Play(p.get("id").asString(), p.get("behavior").asString(),
                        MAPPER.treeToValue(p.get("input"), FeedbackInput.class),
                        MAPPER.writeValueAsString(p.get("good")), bad));
            }
            cache = List.copyOf(out);
            return cache;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    public static Play play(String id) {
        return plays().stream().filter(p -> p.id().equals(id)).findFirst().orElseThrow();
    }
}
