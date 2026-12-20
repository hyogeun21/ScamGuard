package com.scamguard.backend.feedback;

import com.scamguard.backend.feedback.input.EventDescriber;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler;
import com.scamguard.backend.feedback.input.FeedbackInputAssembler.Evaluation;
import com.scamguard.backend.feedback.model.PerformedAction;
import com.scamguard.backend.feedback.model.FeedbackOutput;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public class FeedbackService {

    private final JdbcTemplate jdbcTemplate;
    private final JsonMapper jsonMapper;
    private final FallbackCommentaryProvider fallback;
    private final FeedbackInputAssembler assembler;
    private final ModelFeedbackGenerator generator;

    public FeedbackService(JdbcTemplate jdbcTemplate, JsonMapper jsonMapper,
                           FeedbackInputAssembler assembler, ModelFeedbackGenerator generator,
                           FallbackCommentaryProvider fallback) {
        this.fallback = fallback;
        // Limit feedback SQL (including blocked inserts) without changing other game queries.
        this.jdbcTemplate = new JdbcTemplate(java.util.Objects.requireNonNull(jdbcTemplate.getDataSource()));
        this.jdbcTemplate.setQueryTimeout(5);
        this.jsonMapper = jsonMapper;
        this.assembler = assembler;
        this.generator = generator;
    }

    public Map<String, Object> generateFeedback(UUID sessionId) {

        var trace = new FeedbackDiagnostics();
        record Session(String status, String scenario, String difficulty) {}
        var statuses = jdbcTemplate.query("""
                SELECT p.status, c.scenario_id, c.difficulty
                FROM play_session p JOIN scenario_case c ON c.case_id=p.case_id
                WHERE p.session_id=?
                """, (rs, row) -> new Session(rs.getString(1), rs.getString(2), rs.getString(3)), sessionId);

        if (statuses.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "게임 세션을 찾을 수 없습니다."
            );
        }

        if (!"COMPLETED".equals(statuses.getFirst().status())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "게임을 완료한 후 피드백을 요청할 수 있습니다."
            );
        }

        var session = statuses.getFirst();
        var response = loadOrGenerate(sessionId, trace);
        trace.report(session.scenario(), session.difficulty(), response.get("feedbackSource"));
        return response;
    }

    private Map<String, Object> loadOrGenerate(UUID sessionId, FeedbackDiagnostics trace) {
        var existing = savedFeedback(sessionId);
        if (!existing.isEmpty()) return existing.getFirst();

        UUID token = UUID.randomUUID();
        // Committed lease, never a transaction or row lock spanning generation.
        // A terminated worker can be replaced after its lease expires.
        long deadline = System.nanoTime() + Duration.ofSeconds(18).toNanos();
        while (true) {
            int claimed = jdbcTemplate.update("""
                    UPDATE play_session_state st SET state_data = jsonb_set(state_data, '{feedbackGeneration}',
                        jsonb_build_object('token', ?::text, 'expires', clock_timestamp() + interval '90 seconds'))
                    WHERE session_id = ?
                      AND coalesce((state_data #>> '{feedbackGeneration,expires}')::timestamptz,
                                   '-infinity'::timestamptz) <= clock_timestamp()
                      AND NOT EXISTS (SELECT FROM play_evaluation e JOIN ai_feedback f USING (evaluation_id)
                                      WHERE e.session_id = st.session_id)
                    """, token.toString(), sessionId);
            if (claimed == 1) {
                try {
                    existing = savedFeedback(sessionId);
                    if (!existing.isEmpty()) return existing.getFirst();
                    return generateAndSave(sessionId, token, trace);
                } finally {
                    jdbcTemplate.update("""
                            UPDATE play_session_state SET state_data=state_data-'feedbackGeneration'
                            WHERE session_id=? AND state_data #>> '{feedbackGeneration,token}'=?
                            """, sessionId, token.toString());
                }
            }
            existing = savedFeedback(sessionId);
            if (!existing.isEmpty()) return existing.getFirst();
            // Some imported completed records may lack a gameplay state row.
            if (!Boolean.TRUE.equals(jdbcTemplate.queryForObject(
                    "SELECT EXISTS(SELECT FROM play_session_state WHERE session_id=?)", Boolean.class, sessionId))) {
                return generateAndSave(sessionId, null, trace);
            }
            if (System.nanoTime() >= deadline) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
            try {
                Thread.sleep(100);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
            }
        }
    }

    private List<Map<String,Object>> savedFeedback(UUID sessionId) {
        return jdbcTemplate.query(
                """
                SELECT
                    af.feedback_id,
                    af.summary,
                    af.strengths::text AS strengths,
                    af.improvements::text AS improvements,
                    af.recommendation,
                    af.feedback_source,
                    af.prevention_tips::text AS prevention_tips
                FROM ai_feedback af
                JOIN play_evaluation pe
                    ON pe.evaluation_id = af.evaluation_id
                WHERE pe.session_id = ?
                """,
                (rs, rowNum) -> toResponse(
                        sessionId,
                        UUID.fromString(rs.getString("feedback_id")),
                        rs.getString("summary"),
                        jsonMapper.readTree(rs.getString("strengths")),
                        jsonMapper.readTree(rs.getString("improvements")),
                        rs.getString("recommendation"),
                        jsonMapper.readTree(rs.getString("prevention_tips")),
                        rs.getString("feedback_source")
                ),
                sessionId
        );
    }

    private Map<String,Object> generateAndSave(UUID sessionId, UUID leaseToken, FeedbackDiagnostics trace) {
        List<FeedbackData> dataList = jdbcTemplate.query(
                """
                SELECT
                    pe.evaluation_id,
                    sc.scenario_id, sc.difficulty, pe.evaluation_version, pe.outcome,
                    pe.judgment_score, pe.investigation_score, pe.response_score,
                    pe.decision_correct,
                    pe.score,
                    pe.completed_checks::text AS completed_checks,
                    pe.missed_checks::text AS missed_checks,
                    pe.risk_actions::text AS risk_actions,
                    pd.judgment,
                    pd.response_action,
                    pd.reason,
                    sc.case_type,
                    sc.evaluation_rules::text AS evaluation_rules,
                    sc.content::text AS content
                FROM play_evaluation pe
                JOIN play_decision pd
                    ON pd.session_id = pe.session_id
                JOIN play_session ps
                    ON ps.session_id = pe.session_id
                JOIN scenario_case sc
                    ON sc.case_id = ps.case_id
                WHERE pe.session_id = ?
                """,
                (rs, rowNum) -> new FeedbackData(
                        UUID.fromString(rs.getString("evaluation_id")),
                        rs.getString("scenario_id"), rs.getString("difficulty"),
                        rs.getString("evaluation_version"), rs.getString("outcome"),
                        rs.getObject("judgment_score", Integer.class),
                        rs.getObject("investigation_score", Integer.class),
                        rs.getObject("response_score", Integer.class),
                        rs.getBoolean("decision_correct"),
                        rs.getInt("score"),
                        rs.getString("completed_checks"),
                        rs.getString("missed_checks"),
                        rs.getString("risk_actions"),
                        rs.getString("judgment"),
                        rs.getString("response_action"),
                        rs.getString("reason"),
                        rs.getString("case_type"),
                        jsonMapper.readTree(rs.getString("evaluation_rules")),
                        rs.getString("content")
                ),
                sessionId
        );

        if (dataList.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "평가 결과가 존재하지 않습니다."
            );
        }

        FeedbackData data = dataList.get(0);

        JsonNode content = jsonMapper.readTree(data.content());

        JsonNode preventionTips =
                content.path("preventionTips");

        if (!preventionTips.isArray() || preventionTips.isEmpty()) {
            preventionTips = fallback.defaultTips(data.scenarioId(), data.caseType());
        }

        FeedbackResult result = createFallback(data);

        trace.outcome = FeedbackDiagnostics.Outcome.INPUT_ERROR;
        if (generator.ready(trace) && leaseToken != null && data.judgmentScore() != null && data.investigationScore() != null
                && data.responseScore() != null && content.has("contentRevision")) {
            try {
                var evaluation = new Evaluation(data.scenarioId(), data.caseType(), data.difficulty(),
                        data.version(), data.judgment(), data.responseAction(), data.reason(), data.correct(),
                        data.outcome(), data.score(), data.judgmentScore(), data.investigationScore(),
                        data.responseScore(), jsonMapper.readTree(data.completedChecks()),
                        jsonMapper.readTree(data.missedChecks()), jsonMapper.readTree(data.riskActions()));
                // Only unlock IDs, never the full state (notes and raw interactions are private).
                String unlocks = jdbcTemplate.queryForObject("""
                        SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb)::text
                        FROM play_session_state, LATERAL jsonb_each(state_data)
                        WHERE session_id=? AND key LIKE 'unlocked%Ids'
                        """, String.class, sessionId);
                var input = assembler.assemble(evaluation, content, data.evaluationRules(), actions(sessionId),
                        jsonMapper.readTree(unlocks));
                var generated = generator.generate(input, trace);
                if (generated.isPresent()) {
                    FeedbackOutput out = generated.get();
                    preventionTips = jsonMapper.valueToTree(out.preventionTips());
                    result = new FeedbackResult(out.summary(), out.strengths(), out.improvements(),
                            out.recommendation(), "AI");
                }
            } catch (IllegalArgumentException | tools.jackson.core.JacksonException ex) {
                // Incompatible archived input retains the local explanation. Never log the payload.
            }
        }

        UUID feedbackId = UUID.randomUUID();

        int inserted = jdbcTemplate.update(
                """
                INSERT INTO ai_feedback (
                    feedback_id,
                    evaluation_id,
                    summary,
                    strengths,
                    improvements,
                    recommendation,
                    feedback_source,
                    prevention_tips
                )
                SELECT ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?, ?, CAST(? AS jsonb)
                WHERE ?::uuid IS NULL OR EXISTS (
                    SELECT 1 FROM play_session_state WHERE session_id=?
                    AND state_data #>> '{feedbackGeneration,token}' = ?::text
                    AND (state_data #>> '{feedbackGeneration,expires}')::timestamptz > clock_timestamp()
                )
                ON CONFLICT (evaluation_id) DO NOTHING
                """,
                feedbackId,
                data.evaluationId(),
                result.summary(),
                jsonMapper.writeValueAsString(result.strengths()),
                jsonMapper.writeValueAsString(result.improvements()),
                result.recommendation(),
                result.source(),
                jsonMapper.writeValueAsString(preventionTips),
                leaseToken, sessionId, leaseToken
        );

        if (inserted == 0) {
            return savedFeedback(sessionId).stream().findFirst()
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE));
        }

        trace.reused = false;
        return toResponse(
                sessionId,
                feedbackId,
                result.summary(),
                jsonMapper.readTree(
                        jsonMapper.writeValueAsString(result.strengths())
                ),
                jsonMapper.readTree(
                        jsonMapper.writeValueAsString(result.improvements())
                ),
                result.recommendation(),
                preventionTips,
                result.source()
        );
    }

    private List<PerformedAction> actions(UUID sessionId) {
        return jdbcTemplate.query("""
                SELECT sequence_no, event_name, target_id,
                    coalesce(event_data #>> '{response,interaction,resultStatus}',
                             event_data #>> '{response,interaction,paymentStatus}',
                             event_data #>> '{response,interaction,bookingStatus}',
                             event_data #>> '{response,interaction,status}',
                             event_data #>> '{response,interaction,correct}') AS result
                FROM action_event WHERE session_id = ? ORDER BY sequence_no
                """, (rs, row) -> EventDescriber.describe(rs.getInt("sequence_no"),
                        rs.getString("event_name"), rs.getString("target_id"), rs.getString("result")), sessionId);
    }

    private FeedbackResult createFallback(
            FeedbackData data
    ) {
        JsonNode completed = jsonMapper.readTree(data.completedChecks());
        JsonNode missed = jsonMapper.readTree(data.missedChecks());
        JsonNode rules = data.evaluationRules();
        int judgmentScore = data.correct() ? rules.required("judgmentScore").asInt() : 0;
        JsonNode responseScores = rules.required("responseScores");
        int responseScore = responseScores.required(data.responseAction()).asInt();
        int investigationScore = data.score() - judgmentScore - responseScore;

        String summary = data.correct()
                ? "사기 여부를 올바르게 판단했습니다."
                : "이번 사례의 판단은 정답과 달랐습니다.";
        summary += " 판단 %d점, 조사 %d점, 대응 %d점입니다."
                .formatted(judgmentScore, investigationScore, responseScore);

        List<String> strengths = new ArrayList<>();
        List<String> improvements = new ArrayList<>();

        if (data.correct()) {
            strengths.add("사기 여부를 올바르게 구분했습니다.");
        } else {
            improvements.add(completed.isEmpty()
                    ? "요청 내용과 공식 안내를 비교해 정상 또는 사기로 판단할 근거를 찾아보세요."
                    : "확인한 근거가 최종 판단을 뒷받침하는지, 반대로 해석할 단서는 없는지 짚어보세요.");
        }

        if (!completed.isEmpty()) {
            strengths.add("평가에 반영되는 조사 행동을 수행했습니다. %d개 항목을 확인했습니다."
                    .formatted(completed.size()));
            for (var goal : completed) {
                if (goal.has("label") && !goal.path("matched").isEmpty()) {
                    strengths.add("확인한 조사 항목: " + goal.required("label").asText());
                }
            }
        }

        if (!missed.isEmpty()) {
            improvements.add(
                    "확인하지 못한 중요 조사 항목이 %d개 있습니다.".formatted(missed.size())
            );
        }

        String bestAction = data.responseAction();
        for (var entry : responseScores.properties()) {
            if (entry.getValue().asInt() > responseScores.path(bestAction).asInt()) {
                bestAction = entry.getKey();
            }
        }
        String selection = "선택한 대응은 ‘%s’이며, 이 사례에서 %d점입니다."
                .formatted(responseLabel(data.responseAction()), responseScore);
        String recommendation;
        if (bestAction.equals(data.responseAction())) {
            strengths.add(selection + " 이 사례의 최고 대응 점수입니다.");
            recommendation = "다음 사례에서도 요청 내용을 공식 안내와 대조한 뒤 대응을 선택하세요.";
        } else {
            if (responseScore > 0 && "VERIFY_OFFICIAL".equals(data.responseAction())) {
                strengths.add("요청에 바로 응하지 않고 공식 경로로 다시 확인하는 대응을 선택했습니다.");
            }
            improvements.add(selection);
            recommendation = "같은 상황에서는 ‘%s’ 대응을 고려하세요.".formatted(responseLabel(bestAction));
        }

        if (strengths.isEmpty()) {
            strengths.add("이번 기록에서 잘한 점으로 확인된 판단·조사·대응 항목이 없습니다.");
        }

        if (improvements.isEmpty()) {
            improvements.add(
                    "다음 사례에서도 판단을 뒷받침한 근거를 자신의 말로 정리해 보세요."
            );
        }

        return new FeedbackResult(
                summary,
                strengths,
                improvements,
                recommendation,
                "FALLBACK"
        );
    }

    private String responseLabel(String action) {
        return switch (action) {
            case "CONTINUE_OFFICIAL" -> "공식 채용 절차 계속하기";
            case "CONTINUE_VERIFIED_WORK" -> "확인된 업무 계속하기";
            case "CONTINUE_CURRENT_SERVICE" -> "현재 서비스 이용 계속";
            case "STOP_USE" -> "현재 연락 및 이용 중단";
            case "REFUSE_UNVERIFIED_PAYMENT" -> "검증되지 않은 납부 요구 거절";
            case "VERIFY_OFFICIAL" -> "공식 경로로 확인하기";
            case "REFUSE_PERSONAL_DEPOSIT" -> "개인 자금 선입금 거절하기";
            case "STOP_AND_REPORT" -> "중단하고 신고하기";
            case "SUBMIT_UNVERIFIED" -> "확인되지 않은 경로로 자료 제출하기";
            case "TRANSFER_UNVERIFIED" -> "확인되지 않은 요청에 송금하기";
            default -> action;
        };
    }

    private Map<String, Object> toResponse(
            UUID sessionId,
            UUID feedbackId,
            String summary,
            JsonNode strengths,
            JsonNode improvements,
            String recommendation,
            JsonNode preventionTips,
            String source
    ) {
        return Map.of(
                "sessionId", sessionId.toString(),
                "feedbackId", feedbackId.toString(),
                "summary", summary,
                "strengths", strengths,
                "improvements", improvements,
                "recommendation", recommendation,
                "preventionTips", preventionTips,
                "feedbackSource", source
        );
    }

    private record FeedbackData(
            UUID evaluationId,
            String scenarioId, String difficulty, String version, String outcome,
            Integer judgmentScore, Integer investigationScore, Integer responseScore,
            boolean correct,
            int score,
            String completedChecks,
            String missedChecks,
            String riskActions,
            String judgment,
            String responseAction,
            String reason,
            String caseType,
            JsonNode evaluationRules,
            String content
    ) {}

    private record FeedbackResult(
            String summary,
            List<String> strengths,
            List<String> improvements,
            String recommendation,
            String source
    ) {}
}
