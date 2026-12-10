package com.scamguard.ai.domain;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ScenarioCaseRepository extends JpaRepository<ScenarioCase, UUID> {
}
