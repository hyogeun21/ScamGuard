package com.scamguard.backend.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.*;
import org.springframework.web.servlet.config.annotation.*;

@Component
public class SessionOwnership implements WebMvcConfigurer, HandlerInterceptor {
    private final JdbcTemplate db;
    public SessionOwnership(JdbcTemplate db) { this.db = db; }

    private record Owner(boolean matches, String version) {}

    public String require(UUID sessionId, Account account) {
        var rows = db.query("""
                SELECT s.user_id = ?, c.content->>'contentVersion'
                FROM play_session s JOIN scenario_case c USING (case_id) WHERE session_id = ?
                """, (rs, i) -> new Owner(rs.getBoolean(1), rs.getString(2)), account.id(), sessionId);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        Owner owner = rows.getFirst();
        if (!owner.matches()) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return owner.version();
    }

    @Override public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/sessions/**");
    }

    @Override public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) {
        var variables = (Map<?,?>) req.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE);
        if (variables == null || !variables.containsKey("sessionId")) return true;
        UUID id;
        try { id = UUID.fromString((String) variables.get("sessionId")); }
        catch (IllegalArgumentException e) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST); }
        String version = require(id, (Account) ((Authentication) req.getUserPrincipal()).getPrincipal());
        String pattern = String.valueOf(req.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE));
        if ("2.0".equals(version) && (pattern.endsWith("/memo") || pattern.endsWith("/questions"))) {
            throw new ResponseStatusException(HttpStatus.GONE, "이 버전에서는 사용할 수 없는 기능입니다.");
        }
        return true;
    }
}
