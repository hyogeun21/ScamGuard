package com.scamguard.ai.domain;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface PlayDecisionRepository extends JpaRepository<PlayDecision, UUID> {
    Optional<PlayDecision> findBySessionId(UUID sessionId);
}
