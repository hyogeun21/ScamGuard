package com.scamguard.backend.feedback.client;

import com.scamguard.backend.feedback.prompt.PromptBundle;

public class DisabledFeedbackModelClient implements FeedbackModelClient {
    @Override
    public ModelResponse generate(PromptBundle prompt) {
        throw new IllegalStateException("Claude API 비활성화(ANTHROPIC_API_KEY 미설정 또는 scamguard.ai.enabled=false)");
    }
}
