package com.scamguard.backend.event.common;

import java.util.Map;
import com.scamguard.backend.event.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.node.ArrayNode;

@Component
public class HintEventHandler implements EventHandler {
    @Override public boolean supports(String scenario, String event) { return "HINT_USED".equals(event); }

    @Override public EventResult handle(EventContext context) {
        var state = context.state();
        if (!"MEDIUM".equals(state.path("difficulty").asText())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "힌트를 사용할 수 없는 난이도입니다.");
        }
        String id = context.targetId();
        int index = switch (id) {
            case "HINT_1" -> 0;
            case "HINT_2" -> 1;
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        };
        var used = (ArrayNode) state.required("usedHintIds");
        if (index > used.size()) throw new ResponseStatusException(HttpStatus.CONFLICT, "첫 힌트를 먼저 확인하세요.");
        boolean firstUse = index == used.size();
        if (firstUse) used.add(id);
        return new EventResult(Map.of("id", id, "text", context.content().required("hints").get(index).asText(),
                "firstUse", firstUse, "usedCount", used.size()));
    }
}
