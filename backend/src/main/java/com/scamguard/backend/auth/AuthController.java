package com.scamguard.backend.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.HashMap;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.*;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.csrf.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final JdbcTemplate db;
    private final AuthenticationManager manager;
    private final PasswordEncoder encoder;
    private final HttpSessionSecurityContextRepository contexts;
    private final HttpSessionCsrfTokenRepository tokens;
    private final Map<String, Integer> attempts = new HashMap<>();
    private long resetAt;

    public AuthController(JdbcTemplate db, AuthenticationManager manager, PasswordEncoder encoder,
            HttpSessionSecurityContextRepository contexts, HttpSessionCsrfTokenRepository tokens) {
        this.db = db;
        this.manager = manager;
        this.encoder = encoder;
        this.contexts = contexts;
        this.tokens = tokens;
    }

    public record Registration(String loginId, String password, String passwordConfirm, String nickname) {
        @Override public String toString() { return "Registration"; }
    }
    public record Login(String loginId, String password) {
        @Override public String toString() { return "Login"; }
    }

    @GetMapping("/csrf")
    public Map<String,String> csrf(CsrfToken token) {
        return Map.of("headerName", token.getHeaderName(), "token", token.getToken());
    }

    private static boolean length(String value, int min, int max) {
        if (value == null) return false;
        int n = value.codePointCount(0, value.length());
        return n >= min && n <= max;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String,String> register(@RequestBody Registration r) {
        if (r.loginId() == null || !r.loginId().matches("[A-Za-z0-9_]{4,20}") ||
                !length(r.nickname(), 2, 12) || r.nickname().isBlank() || !r.nickname().equals(r.nickname().strip()) ||
                !length(r.password(), 8, 64) || r.password().isBlank() || !r.password().equals(r.passwordConfirm())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "가입 입력을 확인하세요.");
        }
        try {
            db.update("INSERT INTO app_user(login_id,password_hash,nickname) VALUES (?,?,?)",
                    r.loginId(), encoder.encode(r.password()), r.nickname());
        } catch (DuplicateKeyException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 사용 중인 아이디입니다.");
        }
        return Map.of("loginId", r.loginId(), "nickname", r.nickname());
    }

    private synchronized void limit(String address) {
        long now = System.currentTimeMillis();
        if (now >= resetAt) {
            attempts.clear();
            resetAt = now + 60_000;
        }
        if (attempts.merge(address, 1, Integer::sum) > 12) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
    }

    @PostMapping("/login")
    public Map<String,String> login(@RequestBody Login login, HttpServletRequest req, HttpServletResponse res) {
        limit(req.getRemoteAddr());
        if (login.loginId() == null || !length(login.password(), 8, 64)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        try {
            var auth = manager.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(login.loginId(), login.password()));
            req.getSession();
            req.changeSessionId();
            tokens.saveToken(null, req, res);
            var context = SecurityContextHolder.createEmptyContext();
            context.setAuthentication(auth);
            SecurityContextHolder.setContext(context);
            contexts.saveContext(context, req, res);
            return ((Account) auth.getPrincipal()).profile();
        } catch (AuthenticationException ex) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인 정보를 확인하세요.");
        }
    }

    @GetMapping("/me")
    public Map<String,String> me(@AuthenticationPrincipal Account account) { return account.profile(); }
}
