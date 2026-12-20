package com.scamguard.backend.event;

import com.scamguard.backend.auth.SessionOwnership;
import com.scamguard.backend.auth.Account;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/events")
public class EventController {

    private final EventService eventService;

    private final SessionOwnership ownership;

    public EventController(EventService eventService, SessionOwnership ownership) {
        this.eventService = eventService;
        this.ownership = ownership;
    }

    @PostMapping
    public Map<String, Object> createEvent(
            @AuthenticationPrincipal Account account,
            @Valid @RequestBody EventRequest request
    ) {
        ownership.require(request.sessionId(), account);
        return eventService.processEvent(
                request.eventId(),
                request.sessionId(),
                request.eventName(),
                request.targetId(),
                request.elapsedMs(),
                request.selectedResult()
        );
    }

    public record EventRequest(
            @NotNull UUID eventId,
            @NotNull UUID sessionId,
            @NotBlank String eventName,
            @NotBlank String targetId,
            @Min(0) Long elapsedMs,
            String selectedResult
    ) {}
}