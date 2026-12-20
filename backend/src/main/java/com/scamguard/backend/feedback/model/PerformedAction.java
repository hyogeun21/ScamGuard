package com.scamguard.backend.feedback.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonInclude;

public record PerformedAction(int order, String eventName, String targetId, String description,
                              @JsonIgnore String status,
                              @JsonInclude(JsonInclude.Include.NON_NULL) String displayTitle) {
    public PerformedAction(int order, String eventName, String targetId, String description) {
        this(order, eventName, targetId, description, null, null);
    }
}
