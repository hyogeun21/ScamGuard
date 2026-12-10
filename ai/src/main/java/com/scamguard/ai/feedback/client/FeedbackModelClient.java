package com.scamguard.ai.feedback.client;

import com.scamguard.ai.feedback.prompt.PromptBundle;

public interface FeedbackModelClient {
    ModelResponse generate(PromptBundle prompt);

    record ModelResponse(String text, String stopReason, String model,
                         long inputTokens, long outputTokens, long cacheReadTokens) {}
}
