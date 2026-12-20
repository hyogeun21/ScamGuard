package com.scamguard.backend.feedback;

import com.anthropic.client.AnthropicClient;
import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.scamguard.backend.feedback.client.AiProperties;
import com.scamguard.backend.feedback.client.ClaudeFeedbackClient;
import com.scamguard.backend.feedback.client.DisabledFeedbackModelClient;
import com.scamguard.backend.feedback.client.FeedbackModelClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import tools.jackson.databind.json.JsonMapper;

@Configuration
@EnableConfigurationProperties(AiProperties.class)
public class AiConfig {
    private static final Logger log = LoggerFactory.getLogger(AiConfig.class);

    @Bean
    public FeedbackModelClient feedbackModelClient(AiProperties props, JsonMapper mapper) {
        boolean diagnostics = Boolean.getBoolean("scamguard.verifyClaude");
        if (diagnostics) {
            String supplied = System.getenv("ANTHROPIC_API_KEY");
            boolean present = supplied != null && !supplied.isBlank();
            System.out.printf("SG_CONFIG %b %b %b%n", props.enabled(), present,
                    present && supplied.equals(props.apiKey()));
        }
        if (!props.callable()) {
            log.warn("Claude API 비활성화 상태: 모든 피드백은 기본 해설(FALLBACK)로 저장됩니다.");
            return new DisabledFeedbackModelClient();
        }
        if (diagnostics) System.out.println("SG_BOOT SDK_BUILD");
        AnthropicClient client = AnthropicOkHttpClient.builder()
                .apiKey(props.apiKey())
                .timeout(props.timeout())
                .maxRetries(0)
                .build();
        if (diagnostics) System.out.println("SG_BOOT SDK_READY");
        var feedbackClient = new ClaudeFeedbackClient(client, props, mapper);
        if (diagnostics) System.out.println("SG_BOOT CLIENT_READY");
        return feedbackClient;
    }
}
