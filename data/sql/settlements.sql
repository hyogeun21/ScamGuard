SELECT session_id AS sid, settlement_id, settlement_status
FROM session_settlement
WHERE session_id = ANY(%(ids)s::uuid[])
