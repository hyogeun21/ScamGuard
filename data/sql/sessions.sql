SELECT s.session_id AS sid, c.case_id, c.scenario_id AS scenario, c.difficulty, c.case_type,
       c.content->>'contentVersion' AS content_version, c.evaluation_rules->>'version' AS rule_version,
       s.status, s.started_at, s.completed_at, d.judgment, d.response_action,
       e.score, e.decision_correct, f.feedback_source, e.evaluation_version,
       e.judgment_score AS judgment_points, e.investigation_score AS investigation_points,
       e.response_score AS response_points,
       (c.evaluation_rules->'responseScores'->>d.response_action)::integer AS rule_response_points,
       (SELECT max(v::integer) FROM jsonb_each_text(c.evaluation_rules->'responseScores') AS r(k,v)) AS best_response
FROM play_session s JOIN scenario_case c USING (case_id)
LEFT JOIN play_decision d USING (session_id)
LEFT JOIN play_evaluation e USING (session_id)
LEFT JOIN ai_feedback f USING (evaluation_id)
WHERE (%(scenario)s::text IS NULL OR c.scenario_id = %(scenario)s)
  AND (%(since)s::timestamptz IS NULL OR s.started_at >= %(since)s)
  AND (%(until)s::timestamptz IS NULL OR s.started_at < %(until)s)
  AND (%(ids)s::uuid[] IS NULL OR s.session_id = ANY(%(ids)s::uuid[]))
