-- ONLY FOR A NEW, EMPTY local development database.
-- psql -X -v ON_ERROR_STOP=1 -v target_db=scamguard -d scamguard -f database/init-local.sql
\set ON_ERROR_STOP on
SET client_encoding = 'UTF8';
DO $guard$
BEGIN
    IF current_database() <> 'scamguard' OR
       EXISTS (SELECT 1 FROM pg_catalog.pg_tables WHERE schemaname = 'public') THEN
        RAISE EXCEPTION 'Create a new empty scamguard database before running init-local.sql';
    END IF;
END
$guard$;
\ir schema.sql
\ir constraints.sql
\ir migrations/v2/02_account_history.sql
INSERT INTO public.scenario(scenario_id,title,description,is_active) VALUES
 ('JOB','채용','채용 연락과 공식 채용 절차를 조사합니다.',true),
 ('SIDE','재택부업','업무 조건과 정산 안내를 조사합니다.',true),
 ('INV','투자 리딩방','투자 안내와 공식 정보를 조사합니다.',true),
 ('TRAVEL','숙소 예약','예약 정보와 결제 안내를 조사합니다.',true);
\ir migrations/v2/03_verify.sql
