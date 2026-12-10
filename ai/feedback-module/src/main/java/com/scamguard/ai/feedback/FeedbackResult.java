package com.scamguard.ai.feedback;

import com.scamguard.ai.domain.AiFeedback;
import java.util.List;

public record FeedbackResult(AiFeedback feedback, String source, String fallbackReason,
                             List<String> violations, long latencyMs, boolean reused) {
    public FeedbackResult {
        violations = violations == null ? List.of() : List.copyOf(violations);
    }

    static FeedbackResult existing(AiFeedback f) {
        return new FeedbackResult(f, f.getFeedbackSource(), null, List.of(), 0, true);
    }
}
