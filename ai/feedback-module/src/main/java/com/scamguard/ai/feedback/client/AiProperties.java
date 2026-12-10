package com.scamguard.ai.feedback.client;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

@ConfigurationProperties(prefix = "scamguard.ai")
public record AiProperties(
        @DefaultValue("true") boolean enabled,
        String apiKey,
        @DefaultValue("claude-haiku-5-5") String model,
        @DefaultValue("low") String effort,
        @DefaultValue("16000") long maxTokens,
        @DefaultValue("20s") Duration timeout,
        @DefaultValue("0") int maxRetries) {
    public boolean callable() {
        return enabled && apiKey != null && !apiKey.isBlank();
    }
}
