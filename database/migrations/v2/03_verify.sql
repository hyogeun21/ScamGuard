\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;

DO $verify$
BEGIN
    IF NOT EXISTS (
        SELECT FROM pg_constraint
        WHERE conrelid = 'public.play_session'::regclass AND confrelid = 'public.app_user'::regclass
          AND conname = 'fk_play_session_app_user' AND contype = 'f' AND convalidated
    ) OR NOT EXISTS (
        SELECT FROM pg_trigger WHERE tgrelid = 'public.play_session'::regclass
          AND tgname = 'guard_play_session_owner' AND tgenabled IN ('O', 'A')
    ) OR NOT EXISTS (
        SELECT FROM pg_index WHERE indexrelid = 'public.ix_play_session_owner_status_completed'::regclass
          AND indisvalid AND indisready
    ) OR NOT EXISTS (
        SELECT FROM pg_constraint WHERE conrelid = 'public.play_evaluation'::regclass
          AND conname = 'chk_evaluation_snapshot' AND convalidated
    ) THEN
        RAISE EXCEPTION 'Account/history schema verification failed';
    END IF;

    IF EXISTS (
        SELECT FROM public.play_session s LEFT JOIN public.app_user u ON u.user_id = s.user_id
        WHERE s.user_id IS NOT NULL AND u.user_id IS NULL
    ) THEN
        RAISE EXCEPTION 'Orphaned session owner';
    END IF;
END
$verify$;

SELECT (SELECT count(*) FROM public.app_user) AS accounts,
       count(*) FILTER (WHERE user_id IS NULL) AS anonymous_sessions,
       count(user_id) AS owned_sessions FROM public.play_session;
SELECT count(*) AS evaluations,
       count(evaluation_version) AS versioned_evaluations FROM public.play_evaluation;
SELECT pg_get_indexdef('public.ix_play_session_owner_status_completed'::regclass) AS history_index;
COMMIT;
