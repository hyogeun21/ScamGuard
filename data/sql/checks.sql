SELECT e.session_id AS sid, check_set.completed, item->>'eventName' AS event_name,
       item->>'targetId' AS target, (item->>'score')::integer AS points,
       label.title
FROM play_evaluation e JOIN play_session s USING (session_id) JOIN scenario_case c USING (case_id)
CROSS JOIN LATERAL (VALUES (true, e.completed_checks), (false, e.missed_checks)) check_set(completed, checks)
CROSS JOIN LATERAL jsonb_array_elements(check_set.checks) AS chk(item)
LEFT JOIN LATERAL (
    SELECT coalesce(obj->>'title',obj->>'prompt',obj->>'questionText',obj->>'productName',obj->>'documentTitle') AS title
    FROM jsonb_array_elements(c.content -> CASE item->>'eventName'
        WHEN 'QUESTION_SELECTED' THEN 'questions' WHEN 'PHONE_INQUIRY_SELECTED' THEN 'phoneInquiries'
        WHEN 'WORK_TASK_COMPLETED' THEN 'workTasks' WHEN 'DETAIL_VIEWED' THEN 'computerPages'
        WHEN 'OFFICIAL_INFO_VIEWED' THEN 'computerPages' WHEN 'COMPUTER_PAGE_VIEWED' THEN 'computerPages' END) obj
    WHERE obj->>'id' = item->>'targetId' LIMIT 1
) label ON true
WHERE e.session_id = ANY(%(ids)s::uuid[])
