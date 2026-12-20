package com.scamguard.backend.feedback.client;

import com.anthropic.client.AnthropicClient;
import com.anthropic.core.JsonValue;
import com.anthropic.models.messages.CacheControlEphemeral;
import com.anthropic.models.messages.JsonOutputFormat;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.OutputConfig;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.TextBlockParam;
import com.scamguard.backend.feedback.prompt.PromptBundle;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.core.io.ClassPathResource;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

public class ClaudeFeedbackClient implements FeedbackModelClient {
    private static final Set<String> UNSUPPORTED_SCHEMA_KEYS =
            Set.of("$schema", "$id", "title", "minLength", "maxLength", "minItems", "maxItems");

    private final AnthropicClient client;
    private final AiProperties props;
    private final JsonOutputFormat.Schema outputSchema;

    public ClaudeFeedbackClient(AnthropicClient client, AiProperties props, JsonMapper mapper) {
        this.client = client;
        this.props = props;
        this.outputSchema = loadSchema(mapper);
    }

    @Override
    public ModelResponse generate(PromptBundle prompt) {
        return generate(prompt, () -> {}, () -> {});
    }

    @Override
    public ModelResponse generate(PromptBundle prompt, Runnable dispatch, Runnable received) {
        var params = buildParams(prompt);
        var messages = client.messages();
        dispatch.run();
        if (Boolean.getBoolean("scamguard.verifyClaude")) System.out.println("SG_BOOT SDK_DISPATCH");
        Message message = messages.create(params);
        received.run();
        String text = message.content().stream()
                .flatMap(block -> block.text().stream())
                .map(TextBlock::text)
                .collect(Collectors.joining());
        String stopReason = message.stopReason().map(Object::toString).orElse("unknown");
        return new ModelResponse(text, stopReason, message.model().toString(),
                message.usage().inputTokens(), message.usage().outputTokens(),
                message.usage().cacheReadInputTokens().orElse(0L),
                message.usage().cacheCreationInputTokens().orElse(0L));
    }

    public MessageCreateParams buildParams(PromptBundle prompt) {
        MessageCreateParams.Builder builder = MessageCreateParams.builder()
                .model(props.model())
                .maxTokens(props.maxTokens())
                .systemOfTextBlockParams(List.of(
                        TextBlockParam.builder().text(prompt.systemCommon()).build(),
                        TextBlockParam.builder().text(prompt.systemScenario())
                                .cacheControl(CacheControlEphemeral.builder().build())
                                .build()))
                .addUserMessage(prompt.userMessage())
                .outputConfig(OutputConfig.builder()
                        .effort(OutputConfig.Effort.of(props.effort()))
                        .format(JsonOutputFormat.builder().schema(outputSchema).build())
                        .build());
        return builder.build();
    }

    private static JsonOutputFormat.Schema loadSchema(JsonMapper mapper) {
        try (InputStream in = new ClassPathResource("schema/ai-output.schema.json").getInputStream()) {
            Map<String, Object> raw = mapper.readValue(in, new TypeReference<Map<String, Object>>() {});
            @SuppressWarnings("unchecked")
            Map<String, Object> cleaned = (Map<String, Object>) strip(raw);
            JsonOutputFormat.Schema.Builder schema = JsonOutputFormat.Schema.builder();
            cleaned.forEach((k, v) -> schema.putAdditionalProperty(k, JsonValue.from(v)));
            return schema.build();
        } catch (IOException e) {
            throw new IllegalStateException("출력 스키마를 읽을 수 없음", e);
        }
    }

    private static Object strip(Object node) {
        if (node instanceof Map<?, ?> map) {
            return map.entrySet().stream()
                    .filter(e -> !UNSUPPORTED_SCHEMA_KEYS.contains(String.valueOf(e.getKey())))
                    .collect(Collectors.toMap(e -> String.valueOf(e.getKey()), e -> strip(e.getValue()),
                            (a, b) -> a, java.util.LinkedHashMap::new));
        }
        if (node instanceof List<?> list) {
            return list.stream().map(ClaudeFeedbackClient::strip).toList();
        }
        return node;
    }
}
