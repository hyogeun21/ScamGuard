SELECT e.session_id AS sid, goal->>'id' AS goal_id,
       route->>'eventName' AS event_name, route->>'targetId' AS target
FROM play_evaluation e
CROSS JOIN LATERAL jsonb_array_elements(e.completed_checks) AS g(goal)
CROSS JOIN LATERAL jsonb_array_elements(goal->'matched') AS m(route)
WHERE e.session_id = ANY(%(ids)s::uuid[])
  AND goal->>'id' IS NOT NULL AND route->>'targetId' IS NOT NULL
  AND route->>'eventName' IS NOT NULL
