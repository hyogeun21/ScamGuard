package com.scamguard.backend.feedback.model;

import com.fasterxml.jackson.annotation.JsonPropertyOrder;
import java.util.List;

@JsonPropertyOrder({"summary", "strengths", "improvements", "recommendation", "preventionTips"})
public record FeedbackOutput(
        String summary,
        List<String> strengths,
        List<String> improvements,
        String recommendation,
        List<String> preventionTips) {
    public FeedbackOutput {
        strengths = strengths == null ? List.of() : List.copyOf(strengths);
        improvements = improvements == null ? List.of() : List.copyOf(improvements);
        preventionTips = preventionTips == null ? List.of() : List.copyOf(preventionTips);
    }
}
