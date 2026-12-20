package com.scamguard.backend.auth;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.userdetails.User;

public final class Account extends User {
    private final UUID id;
    private final String nickname;

    public Account(UUID id, String login, String hash, String nickname) {
        super(login, hash, List.of());
        this.id = id;
        this.nickname = nickname;
    }

    public UUID id() { return id; }

    public Map<String, String> profile() {
        return Map.of("loginId", getUsername(), "nickname", nickname);
    }
}
