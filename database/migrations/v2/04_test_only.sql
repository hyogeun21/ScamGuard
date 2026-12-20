-- Run only against a populated disposable clone after 02 and 03. All fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
DO $test$
DECLARE
    owner_a uuid;
    owner_b uuid;
    owner_empty uuid;
    case_key uuid;
    legacy_key uuid;
    session_a uuid := gen_random_uuid();
    session_b uuid := gen_random_uuid();
    test_login text := gen_random_uuid()::text;
    completed bigint;
    average_score numeric;
    highest_score integer;
    accuracy numeric;
BEGIN
    IF current_database() <> 'scamguard_migration_test' THEN
        RAISE EXCEPTION 'Fixtures require scamguard_migration_test';
    END IF;
    SELECT case_id, session_id INTO STRICT case_key, legacy_key
    FROM public.play_session WHERE user_id IS NULL ORDER BY session_id LIMIT 1;
    -- Opaque synthetic values only. Authentication is outside this SQL test.
    INSERT INTO public.app_user (login_id, nickname, password_hash)
    VALUES (test_login, 'fixture A', gen_random_uuid()::text) RETURNING user_id INTO owner_a;
    INSERT INTO public.app_user (login_id, nickname, password_hash)
    VALUES (gen_random_uuid()::text, 'fixture B', gen_random_uuid()::text) RETURNING user_id INTO owner_b;
    INSERT INTO public.app_user (login_id, nickname, password_hash)
    VALUES (gen_random_uuid()::text, 'fixture C', gen_random_uuid()::text) RETURNING user_id INTO owner_empty;

    BEGIN
        INSERT INTO public.app_user (login_id, nickname, password_hash)
        VALUES (test_login, 'duplicate', gen_random_uuid()::text);
        RAISE EXCEPTION 'Duplicate login accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO public.play_session (session_id, case_id) VALUES (gen_random_uuid(), case_key);
        RAISE EXCEPTION 'Anonymous insert accepted';
    EXCEPTION WHEN not_null_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO public.play_session (session_id, case_id, user_id)
        VALUES (gen_random_uuid(), case_key, gen_random_uuid());
        RAISE EXCEPTION 'Unknown owner accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    BEGIN
        UPDATE public.play_session SET user_id = owner_a WHERE session_id = legacy_key;
        RAISE EXCEPTION 'Legacy session claimed';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    UPDATE public.play_session SET status = status WHERE session_id = legacy_key;

    INSERT INTO public.play_session (session_id, case_id, user_id, status, completed_at) VALUES
        (session_a, case_key, owner_a, 'COMPLETED', now()),
        (session_b, case_key, owner_b, 'COMPLETED', now()),
        (gen_random_uuid(), case_key, owner_a, 'ABANDONED', now()),
        (gen_random_uuid(), case_key, owner_a, 'IN_PROGRESS', NULL);
    BEGIN
        UPDATE public.play_session SET user_id = owner_b WHERE session_id = session_a;
        RAISE EXCEPTION 'Session owner changed';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    -- Both completed rows use the same case and version. B must not affect A.
    INSERT INTO public.play_evaluation (
        evaluation_id, session_id, decision_correct, score, completed_checks, missed_checks,
        risk_actions, outcome, evaluation_version, judgment_score, investigation_score, response_score
    ) VALUES
        (gen_random_uuid(), session_a, true, 90, '[]', '[]', '[]', 'fixture', 'fixture-v2', 30, 30, 30),
        (gen_random_uuid(), session_b, false, 40, '[]', '[]', '[]', 'fixture', 'fixture-v2', 0, 20, 20);
    BEGIN
        UPDATE public.play_evaluation SET judgment_score = NULL WHERE session_id = session_a;
        RAISE EXCEPTION 'Partial snapshot accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        UPDATE public.play_evaluation SET score = 80 WHERE session_id = session_a;
        RAISE EXCEPTION 'Incorrect score sum accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    SELECT count(*), avg(e.score), max(e.score), avg(e.decision_correct::int)
      INTO completed, average_score, highest_score, accuracy
    FROM public.play_session s JOIN public.play_evaluation e ON e.session_id = s.session_id
    WHERE s.user_id = owner_a AND s.status = 'COMPLETED';
    IF (completed, average_score, highest_score, accuracy) IS DISTINCT FROM (1::bigint, 90::numeric, 90, 1::numeric)
       OR EXISTS (SELECT FROM public.play_session WHERE user_id = owner_empty) THEN
        RAISE EXCEPTION 'Unexpected per-user statistics';
    END IF;
END
$test$;
ROLLBACK;
