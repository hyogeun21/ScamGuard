package com.scamguard.backend.feedback.client;

import static org.assertj.core.api.Assertions.assertThat;

import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.anthropic.core.ObjectMappers;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.TextBlockParam;
import com.scamguard.backend.feedback.prompt.PromptBuilder;
import com.scamguard.backend.feedback.prompt.PromptBundle;
import com.scamguard.backend.feedback.validation.FeedbackResponseValidator;
import com.scamguard.backend.feedback.validation.ValidationResult;
import com.scamguard.backend.support.Fixtures;
import java.io.InputStream;
import java.time.Duration;
import java.util.List;
import java.util.stream.Collectors;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

@DisplayName("Claude 요청 형태·응답 구조")
class ClaudeRequestSpecTest {
    private final PromptBuilder prompts = new PromptBuilder(Fixtures.MAPPER);

    private ClaudeFeedbackClient client() {
        AiProperties props = new AiProperties(true, "test-key", "claude-haiku-5-5", "low", 4000,
                Duration.ofSeconds(12));
        return new ClaudeFeedbackClient(AnthropicOkHttpClient.builder().apiKey("test-key").build(), props, Fixtures.MAPPER);
    }

    @Test
    void 요청에_모델_토큰_캐시_구조화출력_effort가_설정된다() {
        PromptBundle prompt = prompts.build(Fixtures.play("JOB-SCAM").input());
        MessageCreateParams params = client().buildParams(prompt);

        assertThat(params.model().toString()).isEqualTo("claude-haiku-5-5");
        assertThat(params.maxTokens()).isEqualTo(4000);

        List<TextBlockParam> system = params.system().orElseThrow().asTextBlockParams();
        assertThat(system).hasSize(2);
        assertThat(system.get(0).text()).isEqualTo(prompt.systemCommon());
        assertThat(system.get(0).cacheControl()).isEmpty();
        assertThat(system.get(1).text()).contains("id=\"JOB\"");
        assertThat(system.get(1).cacheControl()).isPresent();

        var output = params.outputConfig().orElseThrow();
        assertThat(output.effort().orElseThrow().toString()).isEqualTo("low");
        var schema = output.format().orElseThrow().schema()._additionalProperties();
        assertThat(schema).containsKeys("type", "properties", "required", "additionalProperties");
        String schemaJson = schema.toString();
        assertThat(schemaJson).doesNotContain("maxLength", "maxItems", "minItems");
        assertThat(schemaJson).contains("summary", "strengths", "improvements", "recommendation", "preventionTips");

        assertThat(params._headers().values("anthropic-beta")).isEmpty();
        assertThat(params._additionalBodyProperties()).doesNotContainKey("fallbacks");
        assertThat(params.thinking()).isEmpty();
    }

    @Test
    void 녹화된_응답을_SDK로_파싱하고_텍스트를_검증한다() throws Exception {
        Message message;
        try (InputStream in = new ClassPathResource("fixtures/sample-messages-response.json").getInputStream()) {
            message = ObjectMappers.jsonMapper().readValue(in, Message.class);
        }
        assertThat(message.stopReason().orElseThrow().toString()).isEqualTo("end_turn");
        assertThat(message.usage().cacheReadInputTokens()).contains(3190L);
        String text = message.content().stream().flatMap(b -> b.text().stream()).map(TextBlock::text)
                .collect(Collectors.joining());
        ValidationResult r = new FeedbackResponseValidator(Fixtures.MAPPER).validate(text, Fixtures.play("JOB-SCAM").input());
        assertThat(r.valid()).as(r.violations().toString()).isTrue();
        assertThat(r.output().preventionTips()).hasSize(2);
    }
}
