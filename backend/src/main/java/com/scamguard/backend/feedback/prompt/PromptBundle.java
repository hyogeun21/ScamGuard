package com.scamguard.backend.feedback.prompt;

public record PromptBundle(String version, String systemCommon, String systemScenario, String userMessage) {}
