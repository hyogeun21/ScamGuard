package com.scamguard.backend.feedback.validation;

import com.scamguard.backend.feedback.model.FeedbackOutput;
import java.util.List;

public record ValidationResult(boolean valid, FeedbackOutput output, List<Failure> failures) {
    public enum Kind { FORMAT, CONTENT }
    public record Failure(Kind kind, String field, String code) {}

    public static ValidationResult valid(FeedbackOutput output) {
        return new ValidationResult(true, output, List.of());
    }

    static ValidationResult invalid(List<String> errors) {
        var failures = errors.stream().distinct().map(error -> {
            String[] parts = error.split(":", 2);
            return new Failure(Kind.FORMAT, parts.length == 2 ? parts[1] : "root", parts[0]);
        }).toList();
        return new ValidationResult(false, null, failures);
    }

    static ValidationResult rejected(List<Failure> failures) {
        return new ValidationResult(false, null, failures.stream().distinct().toList());
    }

    public List<String> violations() {
        return failures.stream().map(f -> f.kind() == Kind.FORMAT && !f.field().equals("root")
                ? f.code() + ":" + f.field() : f.code()).distinct().toList();
    }
}
