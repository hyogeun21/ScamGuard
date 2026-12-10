package com.scamguard.ai.feedback;

import com.anthropic.client.AnthropicClient;
import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.scamguard.ai.feedback.client.AiProperties;
import com.scamguard.ai.feedback.client.ClaudeFeedbackClient;
import com.scamguard.ai.feedback.client.DisabledFeedbackModelClient;
import com.scamguard.ai.feedback.client.FeedbackModelClient;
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
        if (!props.callable()) {
            log.warn("Claude API 비활성화 상태: 모든 피드백은 기본 해설(FALLBACK)로 저장됩니다.");
            return new DisabledFeedbackModelClient();
        }
        AnthropicClient client = AnthropicOkHttpClient.builder()
                .apiKey(props.apiKey())
                .timeout(props.timeout())
                .maxRetries(props.maxRetries())
                .build();
        return new ClaudeFeedbackClient(client, props, mapper);
    }
}
