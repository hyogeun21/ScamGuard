package com.scamguard.ai.feedback;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
public class EvaluationCompletedListener {
    private static final Logger log = LoggerFactory.getLogger(EvaluationCompletedListener.class);

    private final FeedbackService feedbackService;
    private final AiTaskExecutor executor;

    public EvaluationCompletedListener(FeedbackService feedbackService, AiTaskExecutor executor) {
        this.feedbackService = feedbackService;
        this.executor = executor;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onEvaluationCompleted(EvaluationCompletedEvent event) {
        executor.execute(() -> {
            try {
                feedbackService.generateFor(event.sessionId());
            } catch (RuntimeException e) {
                log.error("AI feedback pipeline failed session={}", event.sessionId(), e);
            }
        });
    }
}
