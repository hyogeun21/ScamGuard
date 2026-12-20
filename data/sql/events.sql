SELECT e.event_id, e.session_id AS sid, e.event_name, e.sequence_no, e.target_id,
       CASE WHEN e.event_name = 'WORK_TASK_COMPLETED' THEN
         CASE WHEN task.item ? 'productName' THEN 'PRODUCT'
              WHEN task.item ? 'documentTitle' THEN 'DOCUMENT' END END AS task_type,
       CASE WHEN e.event_name = 'WORK_TASK_COMPLETED' THEN e.event_data->>'selectedResult' END AS selection,
       CASE WHEN e.event_name = 'WORK_TASK_COMPLETED'
             AND jsonb_typeof(e.event_data#>'{response,interaction,correct}') = 'boolean'
            THEN (e.event_data#>>'{response,interaction,correct}')::boolean END AS correct,
       CASE WHEN e.event_name = 'VIRTUAL_WITHDRAWAL_REQUESTED'
            THEN e.event_data#>>'{response,interaction,resultStatus}' END AS withdrawal
FROM action_event e
JOIN play_session s USING (session_id)
JOIN scenario_case c USING (case_id)
LEFT JOIN LATERAL (
   SELECT item FROM jsonb_array_elements(c.content->'workTasks') AS t(item)
   WHERE e.event_name = 'WORK_TASK_COMPLETED' AND item->>'id' = e.target_id LIMIT 1
) task ON true
WHERE e.session_id = ANY(%(ids)s::uuid[])
