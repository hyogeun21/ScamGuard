package com.scamguard.ai.support;

import com.scamguard.ai.feedback.client.FeedbackModelClient;
import com.scamguard.ai.feedback.prompt.PromptBundle;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;

public class ScriptedModelClient implements FeedbackModelClient {
    private volatile Function<PromptBundle, ModelResponse> script = p -> {
        throw new IllegalStateException("script not set");
    };
    private volatile PromptBundle lastPrompt;
    private final AtomicInteger calls = new AtomicInteger();

    public void respond(Function<PromptBundle, ModelResponse> script) {
        this.script = script;
    }

    public void respondText(String text) {
        respond(p -> text(text));
    }

    public static ModelResponse text(String text) {
        return new ModelResponse(text, "end_turn", "test-double", 0, 0, 0);
    }

    @Override
    public ModelResponse generate(PromptBundle prompt) {
        calls.incrementAndGet();
        lastPrompt = prompt;
        return script.apply(prompt);
    }

    public PromptBundle lastPrompt() {
        return lastPrompt;
    }

    public int calls() {
        return calls.get();
    }

    public void reset() {
        calls.set(0);
        lastPrompt = null;
    }
}
