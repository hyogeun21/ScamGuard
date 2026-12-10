package com.scamguard.ai.feedback.validation;

import com.scamguard.ai.feedback.model.FeedbackOutput;
import java.util.List;

public record ValidationResult(boolean valid, FeedbackOutput output, List<String> violations) {
    public static ValidationResult valid(FeedbackOutput output) {
        return new ValidationResult(true, output, List.of());
    }

    public static ValidationResult invalid(List<String> violations) {
        return new ValidationResult(false, null, List.copyOf(violations));
    }

    public static ValidationResult invalid(List<String> violations, FeedbackOutput parsed) {
        return new ValidationResult(false, parsed, List.copyOf(violations.stream().distinct().toList()));
    }
}
