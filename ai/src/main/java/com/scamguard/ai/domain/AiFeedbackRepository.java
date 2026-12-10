package com.scamguard.ai.domain;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface AiFeedbackRepository extends JpaRepository<AiFeedback, UUID> {
    Optional<AiFeedback> findByEvaluationId(UUID evaluationId);
}
