package com.scamguard.ai.domain;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PlaySessionStateRepository extends JpaRepository<PlaySessionState, UUID> {
}
