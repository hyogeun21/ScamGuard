package com.scamguard.backend.feedback.client;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

@ConfigurationProperties(prefix = "scamguard.ai")
public record AiProperties(
        @DefaultValue("false") boolean enabled,
        String apiKey,
        @DefaultValue("claude-haiku-5-5") String model,
        @DefaultValue("low") String effort,
        @DefaultValue("2500") long maxTokens,
        @DefaultValue("12s") Duration timeout) {
    public AiProperties {
        if (timeout.isNegative() || timeout.isZero() || timeout.compareTo(Duration.ofSeconds(15)) > 0) {
            throw new IllegalArgumentException("AI timeout must be positive and at most 15 seconds");
        }
    }

    @Override
    public String toString() {
        return "AiProperties[enabled=" + enabled + ", model=" + model + "]";
    }

    public boolean callable() {
        return enabled && apiKey != null && !apiKey.isBlank();
    }
}
