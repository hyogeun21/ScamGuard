package com.scamguard.ai.domain;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface ActionEventRepository extends JpaRepository<ActionEvent, UUID> {
    List<ActionEvent> findBySessionIdOrderBySequenceNoAsc(UUID sessionId);
}
