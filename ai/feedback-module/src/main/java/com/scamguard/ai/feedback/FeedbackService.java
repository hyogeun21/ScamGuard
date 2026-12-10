package com.scamguard.ai.feedback;

import com.scamguard.ai.domain.AiFeedback;
import com.scamguard.ai.domain.AiFeedbackRepository;
import com.scamguard.ai.domain.PlayEvaluation;
import com.scamguard.ai.domain.PlayEvaluationRepository;
import com.scamguard.ai.domain.PlaySessionRepository;
import com.scamguard.ai.feedback.client.AiProperties;
import com.scamguard.ai.feedback.client.FeedbackModelClient;
import com.scamguard.ai.feedback.client.FeedbackModelClient.ModelResponse;
import com.scamguard.ai.feedback.fallback.FallbackCommentaryProvider;
import com.scamguard.ai.feedback.input.FeedbackInputAssembler;
import com.scamguard.ai.feedback.model.FeedbackInput;
import com.scamguard.ai.feedback.model.FeedbackOutput;
import com.scamguard.ai.feedback.prompt.PromptBuilder;
import com.scamguard.ai.feedback.prompt.PromptBundle;
import com.scamguard.ai.feedback.validation.FeedbackResponseValidator;
import com.scamguard.ai.feedback.validation.ValidationResult;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

@Service
public class FeedbackService {
    private static final Logger log = LoggerFactory.getLogger(FeedbackService.class);

    public static final String SOURCE_AI = "AI";
    public static final String SOURCE_FALLBACK = "FALLBACK";

    private final PlayEvaluationRepository evaluationRepository;
    private final AiFeedbackRepository feedbackRepository;
    private final PlaySessionRepository sessionRepository;
    private final FeedbackInputAssembler assembler;
    private final PromptBuilder promptBuilder;
    private final FeedbackModelClient modelClient;
    private final FeedbackResponseValidator validator;
    private final FallbackCommentaryProvider fallback;
    private final AiProperties props;
    private final AiTaskExecutor executor;
    private final JsonMapper mapper;
    private final TransactionTemplate tx;

    public FeedbackService(PlayEvaluationRepository evaluationRepository, AiFeedbackRepository feedbackRepository,
                           PlaySessionRepository sessionRepository, FeedbackInputAssembler assembler,
                           PromptBuilder promptBuilder, FeedbackModelClient modelClient,
                           FeedbackResponseValidator validator, FallbackCommentaryProvider fallback,
                           AiProperties props, AiTaskExecutor executor, JsonMapper mapper,
                           PlatformTransactionManager transactionManager) {
        this.evaluationRepository = evaluationRepository;
        this.feedbackRepository = feedbackRepository;
        this.sessionRepository = sessionRepository;
        this.assembler = assembler;
        this.promptBuilder = promptBuilder;
        this.modelClient = modelClient;
        this.validator = validator;
        this.fallback = fallback;
        this.props = props;
        this.executor = executor;
        this.mapper = mapper;
        this.tx = new TransactionTemplate(transactionManager);
    }

    private record Outcome(FeedbackOutput output, String source, String fallbackReason, List<String> violations) {}

    public FeedbackResult generateFor(UUID sessionId) {
        long started = System.nanoTime();
        PlayEvaluation evaluation = evaluationRepository.findBySessionId(sessionId)
                .orElseThrow(() -> new IllegalStateException("기본 평가가 확정되지 않았습니다: " + sessionId));

        var existing = feedbackRepository.findByEvaluationId(evaluation.getEvaluationId());
        if (existing.isPresent()) {
            tx.executeWithoutResult(s -> completeSession(sessionId));
            return FeedbackResult.existing(existing.get());
        }

        Outcome outcome;
        FeedbackInput input;
        try {
            input = assembler.assemble(evaluation);
            outcome = generate(sessionId, input);
        } catch (RuntimeException e) {
            log.warn("AI input assembly failed session={} cause={}", sessionId, e.toString());
            input = assembler.minimal(evaluation);
            outcome = fallbackOutcome(input, "INPUT_ERROR", List.of());
        }

        Outcome finalOutcome = outcome;
        AiFeedback saved;
        try {
            saved = tx.execute(s -> {
                AiFeedback f = save(evaluation.getEvaluationId(), finalOutcome.output(), finalOutcome.source());
                completeSession(sessionId);
                return f;
            });
        } catch (DataIntegrityViolationException dup) {
            saved = feedbackRepository.findByEvaluationId(evaluation.getEvaluationId()).orElseThrow(() -> dup);
            tx.executeWithoutResult(s -> completeSession(sessionId));
        }
        long latencyMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started);
        return new FeedbackResult(saved, outcome.source(), outcome.fallbackReason(), outcome.violations(), latencyMs, false);
    }

    private Outcome generate(UUID sessionId, FeedbackInput input) {
        List<String> violations = List.of();
        try {
            PromptBundle prompt = promptBuilder.build(input);
            ModelResponse response = callWithTimeout(prompt);
            if (!"end_turn".equals(response.stopReason())) {
                throw new ModelFailure("STOP_REASON_" + String.valueOf(response.stopReason()).toUpperCase(Locale.ROOT));
            }
            ValidationResult result = validator.validate(response.text(), input);
            if (!result.valid()) {
                violations = result.violations();
                throw new ModelFailure("VALIDATION_FAILED");
            }
            log.info("AI feedback ok session={} model={} in={} out={} cacheRead={} prompt={}",
                    sessionId, response.model(), response.inputTokens(), response.outputTokens(),
                    response.cacheReadTokens(), prompt.version());
            return new Outcome(result.output(), SOURCE_AI, null, List.of());
        } catch (ModelFailure e) {
            log.warn("AI feedback fallback session={} reason={} violations={}", sessionId, e.getMessage(), violations);
            return fallbackOutcome(input, e.getMessage(), violations);
        } catch (RuntimeException e) {
            log.warn("AI feedback pipeline error session={} cause={}", sessionId, e.toString());
            return fallbackOutcome(input, "PIPELINE_ERROR", List.of());
        }
    }

    private Outcome fallbackOutcome(FeedbackInput input, String reason, List<String> violations) {
        return new Outcome(fallback.build(input), SOURCE_FALLBACK, reason, violations);
    }

    private ModelResponse callWithTimeout(PromptBundle prompt) {
        Future<ModelResponse> future = executor.submit(() -> modelClient.generate(prompt));
        try {
            return future.get(props.timeout().toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            future.cancel(true);
            throw new ModelFailure("TIMEOUT");
        } catch (ExecutionException e) {
            log.warn("Claude call failed: {}", e.getCause() == null ? e.toString() : e.getCause().toString());
            throw new ModelFailure("MODEL_ERROR");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            future.cancel(true);
            throw new ModelFailure("INTERRUPTED");
        }
    }

    private void completeSession(UUID sessionId) {
        sessionRepository.findById(sessionId).ifPresent(s -> {
            if (!"COMPLETED".equals(s.getStatus())) {
                s.complete();
                sessionRepository.save(s);
            }
        });
    }

    private AiFeedback save(UUID evaluationId, FeedbackOutput out, String source) {
        AiFeedback entity = new AiFeedback(UUID.randomUUID(), evaluationId, out.summary(),
                mapper.writeValueAsString(out.strengths()), mapper.writeValueAsString(out.improvements()),
                out.recommendation(), mapper.writeValueAsString(out.preventionTips()), source);
        return feedbackRepository.saveAndFlush(entity);
    }

    static final class ModelFailure extends RuntimeException {
        ModelFailure(String reason) {
            super(reason, null, false, false);
        }
    }
}
