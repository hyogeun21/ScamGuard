package com.scamguard.backend.feedback;

import com.scamguard.backend.feedback.FeedbackDiagnostics.Outcome;
import com.anthropic.errors.AnthropicServiceException;
import com.anthropic.errors.AnthropicIoException;
import com.scamguard.backend.feedback.client.AiProperties;
import com.scamguard.backend.feedback.client.FeedbackModelClient;
import com.scamguard.backend.feedback.model.FeedbackInput;
import com.scamguard.backend.feedback.model.FeedbackOutput;
import com.scamguard.backend.feedback.prompt.PromptBuilder;
import com.scamguard.backend.feedback.prompt.PromptBundle;
import com.scamguard.backend.feedback.validation.FeedbackResponseValidator;
import java.util.Optional;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import org.springframework.stereotype.Component;

@Component
public class ModelFeedbackGenerator {
    private final FeedbackModelClient client;
    private final AiProperties properties;
    private final PromptBuilder prompts;
    private final FeedbackResponseValidator validator;

    public ModelFeedbackGenerator(FeedbackModelClient client, AiProperties properties,
                                  PromptBuilder prompts, FeedbackResponseValidator validator) {
        this.client = client;
        this.properties = properties;
        this.prompts = prompts;
        this.validator = validator;
    }

    boolean ready(FeedbackDiagnostics trace) {
        if (!properties.enabled()) trace.outcome = Outcome.DISABLED;
        else if (!properties.callable()) trace.outcome = Outcome.KEY_MISSING;
        else return true;
        return false;
    }

    Optional<FeedbackOutput> generate(FeedbackInput input) {
        return generate(input, new FeedbackDiagnostics());
    }

    Optional<FeedbackOutput> generate(FeedbackInput input, FeedbackDiagnostics trace) {
        if (!ready(trace)) return Optional.empty();
        var task = new FutureTask<>(() -> {
            PromptBundle prompt;
            try {
                prompt = prompts.build(input);
            } catch (RuntimeException ex) {
                throw new InputFailure();
            }
            return client.generate(prompt, trace::dispatch, trace::received);
        });
        long started = System.nanoTime();
        Thread.startVirtualThread(task);
        try {
            var reply = task.get(properties.timeout().toMillis(), TimeUnit.MILLISECONDS);
            trace.stop();
            trace.usage(reply);
            if (Boolean.getBoolean("scamguard.verifyClaude")) {
                // Private subprocess pipe. Never include provider text, headers, prompts or identifiers.
                System.out.printf("SG_USAGE %d %d %d %d %d %b%n",
                        TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started),
                        reply.inputTokens(), reply.outputTokens(), reply.cacheReadTokens(),
                        reply.cacheWriteTokens(), properties.model().equals(reply.model()));
            }
            if (!"end_turn".equals(reply.stopReason())) {
                trace.outcome = Outcome.INCOMPLETE;
                diagnostic("INCOMPLETE");
                return Optional.empty();
            }
            var result = validator.validate(reply.text(), input);
            trace.failures = result.failures();
            trace.outcome = result.valid() ? Outcome.VALID : Outcome.INVALID;
            if (!result.valid() && Boolean.getBoolean("scamguard.verifyClaude")) {
                for (var failure : result.failures()) {
                    System.out.printf("SG_INVALID %s %s %s%n", failure.kind(), failure.field(), failure.code());
                }
            }
            diagnostic(result.valid() ? "VALID" : "INVALID");
            return result.valid() ? Optional.of(result.output()) : Optional.empty();
        } catch (ExecutionException failure) {
            var cause = failure.getCause();
            if (cause instanceof InputFailure) {
                trace.outcome = Outcome.INPUT_ERROR;
                diagnostic("INPUT_ERROR");
            } else if (cause instanceof AnthropicServiceException service) {
                trace.httpError(service.statusCode());
                diagnostic("HTTP_" + service.statusCode());
            } else if (isTimeout(cause)) {
                trace.outcome = Outcome.TIMEOUT;
                diagnostic("TIMEOUT");
            } else {
                trace.outcome = Outcome.SDK_ERROR;
                diagnostic(cause instanceof AnthropicIoException ? "IO_ERROR" : "SDK_ERROR");
            }
        } catch (TimeoutException timeout) {
            trace.outcome = Outcome.TIMEOUT;
            diagnostic("TIMEOUT");
        } catch (InterruptedException interrupted) {
            trace.outcome = Outcome.INTERRUPTED;
            diagnostic("INTERRUPTED");
            Thread.currentThread().interrupt();
        } catch (Exception failure) {
            trace.outcome = Outcome.VALIDATION_ERROR;
            diagnostic("VALIDATION_ERROR");
        } finally {
            trace.stop();
            task.cancel(true);
        }
        return Optional.empty();
    }

    private static final class InputFailure extends RuntimeException {}

    private static boolean isTimeout(Throwable failure) {
        for (int i = 0; failure != null && i < 10; i++, failure = failure.getCause()) {
            if (failure instanceof java.net.SocketTimeoutException || failure instanceof TimeoutException
                    || failure instanceof java.net.http.HttpTimeoutException) return true;
        }
        return false;
    }

    private static void diagnostic(String status) {
        if (Boolean.getBoolean("scamguard.verifyClaude")) System.out.println("SG_OUTCOME " + status);
    }
}
