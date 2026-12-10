package com.scamguard.ai.feedback.input;

import java.util.Map;

public final class EventCodes {
    private static final Map<String, String> EVENT_ALIASES = Map.of(
            "WEB_PAGE_VIEWED", "COMPUTER_PAGE_VIEWED");

    private static final Map<String, String> ACTION_ALIASES = Map.of(
            "PROCEED_OFFICIAL", "CONTINUE_OFFICIAL",
            "REJECT_AND_REPORT", "STOP_AND_REPORT",
            "FOLLOW_UNVERIFIED_REQUEST", "SUBMIT_UNVERIFIED");

    private EventCodes() {}

    public static String event(String eventName) {
        return eventName == null ? null : EVENT_ALIASES.getOrDefault(eventName, eventName);
    }

    public static String responseAction(String code) {
        return code == null ? null : ACTION_ALIASES.getOrDefault(code, code);
    }
}
