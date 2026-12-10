package com.scamguard.ai.domain;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface PlayEvaluationRepository extends JpaRepository<PlayEvaluation, UUID> {
    Optional<PlayEvaluation> findBySessionId(UUID sessionId);
}
