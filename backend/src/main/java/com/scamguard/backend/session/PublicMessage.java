package com.scamguard.backend.session;

import java.util.LinkedHashMap;
import java.util.Map;
import tools.jackson.databind.JsonNode;

/** Project authored public labels. Actor roles and private display names never enter the response. */
public final class PublicMessage {
    private PublicMessage() {}

    public static Map<String, Object> describe(JsonNode message, String selectedText) {
        var result = new LinkedHashMap<String, Object>();
        for (String key : new String[]{"id", "senderId", "channel", "sentAt"}) {
            result.put(key, message.path(key).asText());
        }
        for (String key : new String[]{"title", "senderDisplayName"}) {
            if (message.has(key)) result.put(key, message.required(key).asText());
        }
        if (message.has("chatRoomId")) result.put("chatRoomId", message.required("chatRoomId").asText());
        if (message.has("attachmentIds")) result.put("attachmentIds", message.required("attachmentIds"));
        result.put("text", selectedText);
        return result;
    }
}
