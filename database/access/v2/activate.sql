-- Use after provisioning each role's SCRAM secret with psql \password and reloading HBA.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=pg_catalog;
SELECT set_config('scamguard.acl_target', :'target_db', true);
DO $activate$
DECLARE
    expected_db text := current_setting('scamguard.acl_target');
    valid_rules integer;
BEGIN
    IF current_database() <> expected_db OR expected_db NOT IN ('scamguard','scamguard_migration_test')
       OR (SELECT count(*) FROM pg_authid
           WHERE rolname IN ('scamguard_app','scamguard_reader')
             AND NOT rolcanlogin AND rolpassword LIKE 'SCRAM-SHA-256$%') <> 2 THEN
        RAISE EXCEPTION 'Expected two disabled roles with separately provisioned SCRAM secrets';
    END IF;
    IF EXISTS (SELECT FROM pg_hba_file_rules WHERE error IS NOT NULL) THEN
        RAISE EXCEPTION 'Invalid HBA configuration';
    END IF;
    -- A later rule cannot override an earlier matching rule. Compare the first five parsed rules.
    WITH first_five AS (
        SELECT *, row_number() OVER (ORDER BY rule_number) AS pos FROM pg_hba_file_rules
    ), expected(pos, typ, db, addr, mask, auth) AS (VALUES
        (1,'host',expected_db,'127.0.0.1'::inet,'255.255.255.255'::inet,'scram-sha-256'),
        (2,'host',expected_db,'::1'::inet,'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'::inet,'scram-sha-256'),
        (3,'host','all','0.0.0.0'::inet,'0.0.0.0'::inet,'reject'),
        (4,'host','all','::'::inet,'::'::inet,'reject'),
        (5,'local','all',NULL::inet,NULL::inet,'reject'))
    SELECT count(*) INTO valid_rules FROM first_five r JOIN expected e ON e.pos=r.pos
    WHERE r.type=e.typ AND r.database=ARRAY[e.db] AND r.auth_method=e.auth
      AND cardinality(r.user_name)=2 AND r.user_name @> ARRAY['scamguard_app','scamguard_reader']
      AND r.address::inet IS NOT DISTINCT FROM e.addr AND r.netmask::inet IS NOT DISTINCT FROM e.mask;
    IF valid_rules<>5 THEN RAISE EXCEPTION 'Role-specific HBA rules must be first'; END IF;
END
$activate$;
\ir verify.sql
ALTER ROLE scamguard_app LOGIN;
ALTER ROLE scamguard_reader LOGIN;
COMMIT;
