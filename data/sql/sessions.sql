SELECT s.session_id AS sid, c.case_id, c.scenario_id AS scenario, c.difficulty, c.case_type,
       s.status, s.started_at, s.completed_at, d.judgment, d.response_action,
       e.score, e.decision_correct, f.feedback_source,
       CASE WHEN e.evaluation_id IS NOT NULL THEN
         CASE WHEN e.decision_correct THEN (c.evaluation_rules->>'judgmentScore')::integer ELSE 0 END
       END AS judgment_points,
       CASE WHEN e.evaluation_id IS NOT NULL THEN
         (c.evaluation_rules->'responseScores'->>d.response_action)::integer END AS response_points,
       (SELECT max(v::integer) FROM jsonb_each_text(c.evaluation_rules->'responseScores') AS r(k,v)) AS best_response
FROM play_session s JOIN scenario_case c USING (case_id)
LEFT JOIN play_decision d USING (session_id)
LEFT JOIN play_evaluation e USING (session_id)
LEFT JOIN ai_feedback f USING (evaluation_id)
WHERE c.scenario_id IN ('JOB','SIDE')
  AND (%(scenario)s::text IS NULL OR c.scenario_id = %(scenario)s)
  AND (%(since)s::timestamptz IS NULL OR s.started_at >= %(since)s)
  AND (%(until)s::timestamptz IS NULL OR s.started_at < %(until)s)
  AND (%(ids)s::uuid[] IS NULL OR s.session_id = ANY(%(ids)s::uuid[]))
