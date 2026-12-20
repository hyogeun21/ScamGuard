-- Read-only assertions. Run standalone or before COMMIT from roles.sql.
\set ON_ERROR_STOP on
DO $verify$
DECLARE r record;
BEGIN
    FOR r IN SELECT * FROM pg_catalog.pg_roles WHERE rolname IN ('scamguard_app','scamguard_reader')
    LOOP
        IF r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls
           OR EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member=r.oid)
           OR has_database_privilege(r.oid,current_database(),'CREATE')
           OR has_database_privilege(r.oid,current_database(),'TEMP')
           OR EXISTS (SELECT FROM pg_catalog.pg_namespace n WHERE has_schema_privilege(r.oid,n.oid,'CREATE'))
           OR EXISTS (SELECT FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
                      WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND p.prosecdef
                      AND has_function_privilege(r.oid,p.oid,'EXECUTE')) THEN
            RAISE EXCEPTION 'Unexpected effective privileges for %',r.rolname;
        END IF;
    END LOOP;
    IF NOT has_database_privilege('scamguard_app',current_database(),'CONNECT')
       OR NOT has_database_privilege('scamguard_reader',current_database(),'CONNECT')
       OR EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
                  WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') AND
                      (has_any_column_privilege('scamguard_reader',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
                       OR has_table_privilege('scamguard_reader',c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN')))
       OR EXISTS (SELECT FROM pg_catalog.pg_class c WHERE c.relnamespace='scamguard_analysis'::regnamespace
                  AND c.relkind='v' AND (NOT has_table_privilege('scamguard_reader',c.oid,'SELECT')
                      OR has_any_column_privilege('scamguard_reader',c.oid,'INSERT,UPDATE,REFERENCES')
                      OR has_table_privilege('scamguard_reader',c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN')))
       OR EXISTS (SELECT FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace
                  AND c.relkind='r' AND has_table_privilege('scamguard_app',c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN'))
       OR has_any_column_privilege('scamguard_app','public.scenario_case','INSERT,UPDATE')
       OR has_any_column_privilege('scamguard_app','public.scenario','INSERT,UPDATE')
       OR has_function_privilege('scamguard_reader','pg_catalog.lo_create(oid)','EXECUTE')
       OR has_function_privilege('scamguard_reader','pg_catalog.lo_creat(integer)','EXECUTE')
       OR has_function_privilege('scamguard_reader','pg_catalog.lo_from_bytea(oid,bytea)','EXECUTE') THEN
        RAISE EXCEPTION 'Role access verification failed';
    END IF;
END
$verify$;
