-- One-time, as administrator. psql -X -v ON_ERROR_STOP=1 -v target_db=... -f ...
-- Create disabled logins. Provision SCRAM secrets separately using psql \password.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SELECT set_config('scamguard.acl_target', :'target_db', true);
DO $guard$
BEGIN
    IF current_database() <> current_setting('scamguard.acl_target')
       OR current_database() NOT IN ('scamguard','scamguard_migration_test')
       OR to_regclass('public.app_user') IS NULL
       OR to_regnamespace('scamguard_analysis') IS NOT NULL
       OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('scamguard_app','scamguard_reader')) THEN
        RAISE EXCEPTION 'Unexpected database, schema or pre-existing roles';
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolcanlogin AND rolname <> current_user)
       OR EXISTS (SELECT FROM pg_largeobject_metadata) THEN
        RAISE EXCEPTION 'Review other login roles or existing large objects before adjusting PUBLIC privileges';
    END IF;
END
$guard$;

CREATE ROLE scamguard_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
CREATE ROLE scamguard_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

REVOKE CONNECT, CREATE, TEMPORARY ON DATABASE :"target_db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"target_db" TO scamguard_app, scamguard_reader;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
-- Large objects have separate ACLs from ordinary tables. Keep creation with the administrator.
REVOKE EXECUTE ON FUNCTION pg_catalog.lo_create(oid), pg_catalog.lo_creat(integer),
    pg_catalog.lo_from_bytea(oid,bytea) FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO scamguard_app;
ALTER ROLE scamguard_app IN DATABASE :"target_db" SET search_path = pg_catalog, public;

GRANT SELECT (user_id, login_id, password_hash, nickname),
      INSERT (login_id, password_hash, nickname) ON public.app_user TO scamguard_app;
GRANT SELECT (scenario_id, title, description, is_active) ON public.scenario TO scamguard_app;
GRANT SELECT (case_id, scenario_id, case_type, difficulty, content, evaluation_rules, is_active)
    ON public.scenario_case TO scamguard_app;
GRANT SELECT (session_id, case_id, user_id, status, completed_at),
      INSERT (session_id, case_id, user_id), UPDATE (status, completed_at)
    ON public.play_session TO scamguard_app;
GRANT SELECT (session_id, current_step_id, state_data), INSERT (session_id, current_step_id, state_data),
      UPDATE (current_step_id, state_data, updated_at) ON public.play_session_state TO scamguard_app;
-- Both the original installation SQL and the existing DB are supported by MemoService.
DO $memo$
DECLARE memo name;
BEGIN
    SELECT attname INTO STRICT memo FROM pg_attribute
    WHERE attrelid='public.play_session_state'::regclass AND attname IN ('memo_text','memo_txt')
      AND attnum>0 AND NOT attisdropped;
    EXECUTE format('GRANT SELECT (%1$I), UPDATE (%1$I) ON public.play_session_state TO scamguard_app',memo);
END
$memo$;
GRANT SELECT (event_id, session_id, event_name, target_id, elapsed_ms, event_data, sequence_no),
      INSERT (event_id, session_id, event_name, object_id, step_id, target_id, event_data, sequence_no, elapsed_ms, received_at)
    ON public.action_event TO scamguard_app;
GRANT SELECT (session_id, judgment, response_action, reason),
      INSERT (decision_id, session_id, judgment, response_action, reason)
    ON public.play_decision TO scamguard_app;
GRANT SELECT (evaluation_id, session_id, decision_correct, score, completed_checks, missed_checks,
              risk_actions, outcome, evaluation_version, judgment_score, investigation_score, response_score),
      INSERT (evaluation_id, session_id, decision_correct, score, completed_checks, missed_checks,
              risk_actions, outcome, evaluation_version, judgment_score, investigation_score, response_score)
    ON public.play_evaluation TO scamguard_app;
GRANT SELECT (feedback_id, evaluation_id, summary, strengths, improvements, recommendation, feedback_source, prevention_tips),
      INSERT (feedback_id, evaluation_id, summary, strengths, improvements, recommendation, feedback_source, prevention_tips)
    ON public.ai_feedback TO scamguard_app;
GRANT SELECT (session_id, settlement_id, task_id, settlement_status, paid_amount),
      INSERT (session_id, settlement_id, task_id, settlement_status, paid_amount),
      UPDATE (settlement_status, paid_amount, updated_at) ON public.session_settlement TO scamguard_app;

CREATE SCHEMA scamguard_analysis;
REVOKE ALL ON SCHEMA scamguard_analysis FROM PUBLIC;
GRANT USAGE ON SCHEMA scamguard_analysis TO scamguard_reader;
ALTER ROLE scamguard_reader IN DATABASE :"target_db" SET search_path = pg_catalog, scamguard_analysis;
ALTER ROLE scamguard_reader IN DATABASE :"target_db" SET default_transaction_read_only = on;

CREATE VIEW scamguard_analysis.play_session WITH (security_barrier=true) AS
SELECT session_id, case_id, status, started_at, completed_at FROM public.play_session;

CREATE VIEW scamguard_analysis.play_decision WITH (security_barrier=true) AS
SELECT session_id, judgment, response_action FROM public.play_decision;

CREATE VIEW scamguard_analysis.ai_feedback WITH (security_barrier=true) AS
SELECT evaluation_id, feedback_source FROM public.ai_feedback;

CREATE VIEW scamguard_analysis.session_settlement WITH (security_barrier=true) AS
SELECT session_id, settlement_id, settlement_status FROM public.session_settlement;

-- Preserve the JSON paths that data/sql/events.sql reads, without returning the stored request/response.
CREATE VIEW scamguard_analysis.action_event WITH (security_barrier=true) AS
SELECT event_id, session_id, event_name, sequence_no,
       CASE WHEN event_name IN ('WORK_TASK_COMPLETED','FAQ_VIEWED') THEN target_id
            WHEN event_name='HINT_USED' AND target_id IN ('HINT_1','HINT_2') THEN target_id END AS target_id,
       CASE WHEN event_name='WORK_TASK_COMPLETED' THEN
           jsonb_strip_nulls(jsonb_build_object(
               'selectedResult', CASE WHEN event_data->>'selectedResult' IN ('NORMAL','ERROR')
                                      THEN event_data->>'selectedResult' END,
               'response', jsonb_build_object('interaction', jsonb_build_object('correct',
                   CASE WHEN jsonb_typeof(event_data#>'{response,interaction,correct}')='boolean'
                        THEN event_data#>'{response,interaction,correct}' END))))
            WHEN event_name='VIRTUAL_WITHDRAWAL_REQUESTED'
             AND event_data#>>'{response,interaction,resultStatus}' IN ('AVAILABLE','MINIMUM_NOT_MET','DEPOSIT_REQUIRED')
            THEN jsonb_build_object('response',jsonb_build_object('interaction',jsonb_build_object(
                      'resultStatus', event_data#>>'{response,interaction,resultStatus}')))
            ELSE '{}'::jsonb END AS event_data
FROM public.action_event;

-- Only authored company names, activity IDs/titles, versions and scoring weights needed by analysis.
CREATE VIEW scamguard_analysis.scenario_case WITH (security_barrier=true) AS
SELECT case_id, scenario_id, case_type, difficulty, is_active,
       jsonb_strip_nulls(jsonb_build_object('contentVersion',content->>'contentVersion',
           'scenarioData',jsonb_build_object(
               'jobPosting',jsonb_build_object('companyName',content#>>'{scenarioData,jobPosting,companyName}'),
               'sideJobPosting',jsonb_build_object('companyName',content#>>'{scenarioData,sideJobPosting,companyName}'))))
       || (SELECT jsonb_object_agg(kind, (
             SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 'id',obj->>'id','title',obj->>'title','prompt',obj->>'prompt',
                 'questionText',obj->>'questionText','productName',obj->>'productName',
                 'documentTitle',obj->>'documentTitle')) ORDER BY ord),'[]'::jsonb)
             FROM jsonb_array_elements(c.content->kind) WITH ORDINALITY items(obj,ord)))
           FROM unnest(ARRAY['computerPages','questions','phoneInquiries','workTasks']) kinds(kind)) AS content,
       jsonb_strip_nulls(jsonb_build_object('version',evaluation_rules->>'version',
           'judgmentScore',evaluation_rules->'judgmentScore','responseScores',evaluation_rules->'responseScores')) AS evaluation_rules
FROM public.scenario_case c;

-- Emit only declared score and route fields of legacy and v2 evaluations.
CREATE FUNCTION scamguard_analysis.check_items(items jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $checks$
    SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', goal->>'id', 'label', goal->>'label', 'score', (goal->>'score')::integer,
        'eventName',goal->>'eventName', 'targetId',goal->>'targetId'))
        || (SELECT coalesce(jsonb_object_agg(kind,(
                SELECT coalesce(jsonb_agg(jsonb_build_object('eventName',route->>'eventName','targetId',route->>'targetId')
                                         ORDER BY pos),'[]'::jsonb)
                FROM jsonb_array_elements(goal->kind) WITH ORDINALITY paths(route,pos))),'{}'::jsonb)
            FROM unnest(ARRAY['targets','matched']) kinds(kind) WHERE jsonb_typeof(goal->kind)='array')
        ORDER BY ord),'[]'::jsonb)
    FROM jsonb_array_elements(items) WITH ORDINALITY goals(goal,ord)
$checks$;
REVOKE ALL ON FUNCTION scamguard_analysis.check_items(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION scamguard_analysis.check_items(jsonb) TO scamguard_reader;
CREATE VIEW scamguard_analysis.play_evaluation WITH (security_barrier=true) AS
SELECT evaluation_id, session_id, decision_correct, score, evaluation_version,
       judgment_score, investigation_score, response_score,
       scamguard_analysis.check_items(completed_checks) AS completed_checks,
       scamguard_analysis.check_items(missed_checks) AS missed_checks
FROM public.play_evaluation;

GRANT SELECT ON scamguard_analysis.play_session, scamguard_analysis.scenario_case,
    scamguard_analysis.play_decision, scamguard_analysis.play_evaluation,
    scamguard_analysis.action_event, scamguard_analysis.session_settlement,
    scamguard_analysis.ai_feedback TO scamguard_reader;
\ir verify.sql
COMMIT;
