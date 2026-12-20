package com.scamguard.backend.feedback.client;

import com.scamguard.backend.feedback.prompt.PromptBundle;

public interface FeedbackModelClient {
    ModelResponse generate(PromptBundle prompt);

    default ModelResponse generate(PromptBundle prompt, Runnable dispatch, Runnable received) {
        return generate(prompt);
    }

    record ModelResponse(String text, String stopReason, String model,
                         long inputTokens, long outputTokens, long cacheReadTokens, long cacheWriteTokens) {}
}
