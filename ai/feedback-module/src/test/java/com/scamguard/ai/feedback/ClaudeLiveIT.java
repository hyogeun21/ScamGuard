package com.scamguard.ai.feedback;

import static org.assertj.core.api.Assertions.assertThat;

import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.scamguard.ai.feedback.client.AiProperties;
import com.scamguard.ai.feedback.client.ClaudeFeedbackClient;
import com.scamguard.ai.feedback.client.FeedbackModelClient.ModelResponse;
import com.scamguard.ai.feedback.prompt.PromptBuilder;
import com.scamguard.ai.feedback.validation.FeedbackResponseValidator;
import com.scamguard.ai.feedback.validation.ValidationResult;
import com.scamguard.ai.support.Fixtures;
import com.scamguard.ai.support.Fixtures.Play;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

@EnabledIfEnvironmentVariable(named = "ANTHROPIC_API_KEY", matches = ".+")
class ClaudeLiveIT {
    static Stream<Play> plays() {
        return Fixtures.plays().stream();
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("plays")
    void 실제_응답이_형식과_내용_검증을_통과한다(Play p) throws Exception {
        String key = System.getenv("ANTHROPIC_API_KEY");
        String model = System.getenv().getOrDefault("SCAMGUARD_AI_MODEL", "claude-haiku-5-5");
        String effort = System.getenv().getOrDefault("SCAMGUARD_AI_EFFORT", "low");
        AiProperties props = new AiProperties(true, key, model, effort, 16000, Duration.ofSeconds(60), 1);
        var client = new ClaudeFeedbackClient(
                AnthropicOkHttpClient.builder().apiKey(key).timeout(Duration.ofSeconds(60)).maxRetries(1).build(),
                props, Fixtures.MAPPER);

        long t0 = System.currentTimeMillis();
        ModelResponse res = client.generate(new PromptBuilder(Fixtures.MAPPER).build(p.input()));
        long ms = System.currentTimeMillis() - t0;
        ValidationResult r = new FeedbackResponseValidator(Fixtures.MAPPER).validate(res.text(), p.input());

        Map<String, Object> record = new LinkedHashMap<>();
        record.put("play", p.id());
        record.put("model", res.model());
        record.put("stopReason", res.stopReason());
        record.put("latencyMs", ms);
        record.put("inputTokens", res.inputTokens());
        record.put("outputTokens", res.outputTokens());
        record.put("cacheReadTokens", res.cacheReadTokens());
        record.put("valid", r.valid());
        record.put("violations", r.violations());
        record.put("raw", res.text());
        Path dir = Path.of("target", "live-results");
        Files.createDirectories(dir);
        Files.writeString(dir.resolve(p.id() + ".json"),
                Fixtures.MAPPER.writerWithDefaultPrettyPrinter().writeValueAsString(record));

        assertThat(res.stopReason()).isEqualTo("end_turn");
        assertThat(r.valid()).as(p.id() + " " + r.violations() + "\n" + res.text()).isTrue();
    }
}
