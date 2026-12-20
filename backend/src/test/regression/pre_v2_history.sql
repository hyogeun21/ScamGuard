-- The original schema, before ownership and score snapshots are introduced.
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'scamguard_migration_test' THEN RAISE EXCEPTION 'Expected isolated test database'; END IF;
END $$;
INSERT INTO scenario(scenario_id,title) VALUES ('JOB','JOB');
WITH old_case AS (
    INSERT INTO scenario_case(case_id,scenario_id,case_type,difficulty,content,evaluation_rules,is_active)
    VALUES (gen_random_uuid(),'JOB','NORMAL','EASY','{"archiveFixture":true}','{"judgmentScore":30}',false)
    RETURNING case_id
), old_play AS (
    INSERT INTO play_session(session_id,case_id,status,completed_at)
    SELECT gen_random_uuid(),case_id,'COMPLETED',now() FROM old_case RETURNING session_id
)
INSERT INTO play_evaluation(evaluation_id,session_id,decision_correct,score,completed_checks,missed_checks,risk_actions,outcome)
SELECT gen_random_uuid(),session_id,true,71,'[]','[]','[]','CORRECT' FROM old_play;
COMMIT;
