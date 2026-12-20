-- Run with psql -X -v ON_ERROR_STOP=1. All counts share one snapshot.
\set ON_ERROR_STOP on
\pset pager off
\pset null '(NULL)'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;

SELECT current_database() AS database_name, current_user AS role_name,
       current_setting('server_version') AS server_version,
       current_setting('transaction_read_only') AS read_only,
       transaction_timestamp() AS snapshot_time;

-- Include ordinary and partitioned tables in all application schemas.
SELECT n.nspname AS schema_name, c.relname AS table_name, a.attnum AS position,
       a.attname AS column_name, format_type(a.atttypid, a.atttypmod) AS data_type,
       a.attnotnull AS not_null, pg_get_expr(d.adbin, d.adrelid) AS default_expr
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid
LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
WHERE c.relkind IN ('r', 'p') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
  AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY n.nspname, c.relname, a.attnum;

SELECT n.nspname AS schema_name, c.relname AS table_name, k.conname AS name,
       k.contype AS kind, pg_get_constraintdef(k.oid) AS definition, k.convalidated AS validated
FROM pg_constraint k
JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
  AND k.contype IN ('p', 'f', 'u', 'c', 'x')
ORDER BY n.nspname, c.relname, k.contype, k.conname;

SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname !~ '^pg_' AND schemaname <> 'information_schema'
ORDER BY schemaname, tablename, indexname;

SELECT string_agg(format('SELECT %L AS table_name, count(*) AS rows FROM %I.%I',
                         n.nspname || '.' || c.relname, n.nspname, c.relname),
                  ' UNION ALL ' ORDER BY n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
\gexec

SELECT count(*) AS sessions, count(*) FILTER (WHERE user_id IS NULL) AS anonymous_sessions,
       count(user_id) AS sessions_with_owner, count(DISTINCT user_id) AS distinct_owners
FROM public.play_session;
SELECT status, count(*) AS sessions FROM public.play_session GROUP BY status ORDER BY status;
SELECT scenario_id, difficulty, count(*) AS active_cases
FROM public.scenario_case WHERE is_active GROUP BY scenario_id, difficulty ORDER BY scenario_id, difficulty;

COMMIT;
