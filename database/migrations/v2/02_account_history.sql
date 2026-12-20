-- psql -X -v target_db=<intended database> -f 02_account_history.sql
-- One-time migration. Coordinate deployment with the authenticated session writer.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SELECT set_config('scamguard.migration_target', :'target_db', true);
DO $preflight$
BEGIN
    IF current_database() <> current_setting('scamguard.migration_target') THEN
        RAISE EXCEPTION 'Connected database differs from target_db';
    END IF;
    IF to_regclass('public.app_user') IS NOT NULL THEN
        RAISE EXCEPTION 'app_user already exists. Inspect migration state before proceeding';
    END IF;
    IF NOT EXISTS (
        SELECT FROM pg_attribute
        WHERE attrelid = 'public.play_session'::regclass AND attname = 'user_id'
          AND atttypid = 'uuid'::regtype AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped
    ) THEN
        RAISE EXCEPTION 'Expected nullable play_session.user_id of type uuid with no default';
    END IF;
END
$preflight$;

LOCK TABLE public.play_session IN SHARE ROW EXCLUSIVE MODE;
DO $ownership$
BEGIN
    IF EXISTS (SELECT FROM public.play_session WHERE user_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Existing session owners require an explicit account mapping';
    END IF;
END
$ownership$;

CREATE TABLE public.app_user (
    user_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    login_id text COLLATE "C" NOT NULL UNIQUE,
    password_hash text NOT NULL,
    nickname text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_app_user_login_id CHECK (login_id !~ '^[[:space:]]|[[:space:]]$' AND login_id <> ''),
    CONSTRAINT chk_app_user_password_hash CHECK (password_hash ~ '[^[:space:]]'),
    CONSTRAINT chk_app_user_nickname CHECK (nickname ~ '[^[:space:]]')
);

ALTER TABLE public.play_session ADD CONSTRAINT fk_play_session_app_user
    FOREIGN KEY (user_id) REFERENCES public.app_user (user_id) ON DELETE RESTRICT;

-- A table-wide NOT NULL would invalidate anonymous history. Status changes on
-- old sessions remain possible. Ownership is fixed when a session is created.
CREATE FUNCTION public.guard_play_session_owner() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $function$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.user_id IS NULL THEN
            RAISE EXCEPTION 'New play sessions require an owner' USING ERRCODE = '23502';
        END IF;
    ELSIF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'Play session ownership is immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$function$;

CREATE TRIGGER guard_play_session_owner
BEFORE INSERT OR UPDATE OF user_id ON public.play_session
FOR EACH ROW EXECUTE FUNCTION public.guard_play_session_owner();

CREATE INDEX ix_play_session_owner_status_completed
    ON public.play_session (user_id, status, completed_at DESC, session_id DESC)
    WHERE user_id IS NOT NULL;

-- DecisionService computes these values at submission. Keep historical totals
-- intact when the original rule version / score breakdown is unknown.
ALTER TABLE public.play_evaluation
    ADD COLUMN evaluation_version text,
    ADD COLUMN judgment_score integer,
    ADD COLUMN investigation_score integer,
    ADD COLUMN response_score integer,
    ADD CONSTRAINT chk_evaluation_snapshot CHECK (
        num_nonnulls(evaluation_version, judgment_score, investigation_score, response_score) = 0
        OR (
            num_nonnulls(evaluation_version, judgment_score, investigation_score, response_score) = 4
            AND evaluation_version ~ '[^[:space:]]'
            AND judgment_score BETWEEN 0 AND 30
            AND investigation_score BETWEEN 0 AND 40
            AND response_score BETWEEN 0 AND 30
            AND score = judgment_score + investigation_score + response_score
        )
    );
COMMIT;
