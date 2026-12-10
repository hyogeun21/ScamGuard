package com.scamguard.ai.feedback.model;

public record PerformedAction(int order, String eventName, String targetId, String description) {}
