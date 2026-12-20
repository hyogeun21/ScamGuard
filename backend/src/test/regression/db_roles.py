"""From the repository root: data/.venv/Scripts/python.exe -B backend/src/test/regression/db_roles.py"""
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID
import hashlib
import json
import os
import secrets
import subprocess
import sys

import pandas as pd
import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

from authenticated_client import Client
from isolated import isolated
from v2 import event

ROOT = Path.cwd()
sys.path.insert(0, str(ROOT / "data"))
from src.db import extract

ACCESS = ROOT / "database/access/v2"
DB = "scamguard_migration_test"
APP, READER, ADMIN = "scamguard_app", "scamguard_reader", "regression36"
CATALOG = ROOT / "backend/src/main/resources/seed/v2"


def connect(port, user, password, database=DB):
    assert port not in (5432, 8080) and database in (DB, "postgres")
    return psycopg.connect(host="127.0.0.1", port=port, dbname=database, user=user,
                           password=password, connect_timeout=4, autocommit=True)


def load_cases(conn):
    for path in sorted(CATALOG.glob("*/*.json")):
        case = json.loads(path.read_text(encoding="utf-8"))
        scenario = case["scenarioId"]
        name = f"ScamGuard/2.0/{scenario}/{path.name}".encode()
        case_id = UUID(bytes=hashlib.md5(name).digest(), version=3)
        conn.execute("""INSERT INTO scenario_case
            (case_id,scenario_id,case_type,difficulty,content,evaluation_rules)
            VALUES (%s,%s,%s,%s,%s,%s)""", (case_id, scenario, case["caseType"], case["difficulty"],
                                              Jsonb(case["content"]), Jsonb(case["evaluationRules"])))


def game_fingerprints(conn):
    tables = conn.execute("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1").fetchall()
    result = {}
    for (table,) in tables:
        query = sql.SQL("""SELECT count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),''
                              ORDER BY md5(to_jsonb(t)::text)),'')) FROM public.{} t""").format(sql.Identifier(table))
        result[table] = conn.execute(query).fetchone()
    return result


def install(port, admin_password, data, passwords):
    with connect(port, ADMIN, admin_password) as admin:
        assert Path(admin.execute("SHOW data_directory").fetchone()[0]).resolve() == data.resolve()
        # The migrated live DB uses memo_text. Clean schema.sql installations use memo_txt.
        admin.execute("ALTER TABLE play_session_state RENAME COLUMN memo_txt TO memo_text")
        load_cases(admin)
        before = game_fingerprints(admin)
        psql = Path(os.environ.get("PG_BIN", r"C:\Program Files\PostgreSQL\18\bin")) / "psql"
        def apply_script(name):
            subprocess.run([psql, "-X", "-w", "-P", "pager=off", "-h", "127.0.0.1", "-p", str(port),
                            "-U", ADMIN, "-d", DB, "-v", "ON_ERROR_STOP=1", "-v", "target_db="+DB,
                            "-f", ACCESS/name], env={**os.environ, "PGPASSWORD": admin_password},
                           check=True, stdout=subprocess.DEVNULL)
        apply_script("roles.sql")
        assert before == game_fingerprints(admin) and before["scenario_case"][0] == 36
        assert admin.execute("SELECT bool_and(NOT rolcanlogin) FROM pg_roles WHERE rolname=ANY(%s)",
                             ([APP, READER],)).fetchone()[0]
        hba = data/"pg_hba.conf"
        local_rules = (ACCESS/"pg_hba.roles.conf").read_text(encoding="utf-8").replace("host    scamguard ", "host    "+DB+" ")
        hba.write_bytes(local_rules.encode() + b"\n" + hba.read_bytes())
        assert admin.execute("SELECT count(*) FROM pg_hba_file_rules WHERE error IS NOT NULL").fetchone()[0] == 0
        assert admin.execute("SELECT pg_reload_conf()").fetchone()[0]
        for name in (APP, READER):
            verifier = admin.pgconn.encrypt_password(passwords[name].encode(), name.encode(), b"scram-sha-256")
            admin.execute(sql.SQL("ALTER ROLE {} PASSWORD {}").format(sql.Identifier(name), sql.Literal(verifier.decode())))
        apply_script("activate.sql")
        print("ACL installation preserved all 10 public tables; verified 36 catalog rows.", flush=True)
    return APP, passwords[APP]


def play(http, query):
    client, other = Client(http), Client(http)
    client.signup()
    other.signup()
    withdrawals = Counter()
    for scenario in ("JOB", "SIDE"):
        for level in ("EASY", "MEDIUM", "HARD"):
            session = client("POST", "sessions/start", dict(scenarioId=scenario, difficulty=level), 201)
            sid = str(UUID(session["sessionId"]))
            path = f"sessions/{sid}/"
            other("GET", path+"state", status=403)
            state = client("GET", path+"state")
            content, rules, correct = json.loads(query(f"""SELECT jsonb_build_array(content,evaluation_rules,case_type)
                FROM play_session JOIN scenario_case USING(case_id) WHERE session_id='{sid}'"""))
            msg = event(sid, "MESSAGE_VIEWED", state["messages"][0]["id"])
            assert client("POST","events",msg) == client("POST","events",msg)
            if level == "MEDIUM":
                client("POST","events",event(sid,"HINT_USED","HINT_1"))
            if scenario == "SIDE":
                for task in content["workTasks"]:
                    client("POST","events",event(sid,"WORK_TASK_COMPLETED",task["id"],selectedResult=task["correctResult"]))
                    settlement = next(s for s in content["settlements"] if s["taskId"]==task["id"])
                    client("POST","events",event(sid,"SETTLEMENT_VIEWED",settlement["id"]))
                outcome = client("POST","events",event(sid,"VIRTUAL_WITHDRAWAL_REQUESTED","SIDE_WITHDRAWAL"))
                withdrawals[outcome["interaction"]["resultStatus"]] += 1
            client("POST",path+"decision",dict(judgment=correct, responseAction=max(
                rules["responseScores"],key=rules["responseScores"].get), reason="private_reason_fixture"),201)
            result = client("GET",path+"result")
            assert result["evaluation"]["evaluationVersion"]=="2.0"
            assert client("POST",path+"feedback")["feedbackSource"]=="FALLBACK"
    sid = client("POST","sessions/start",dict(scenarioId="JOB",difficulty="EASY"),201)["sessionId"]
    client("POST",f"sessions/{sid}/abandon")
    assert client("GET","users/me/stats")["completedPlays"]==6
    assert len(client("GET","users/me/history"))==len(client("GET","users/me/progress"))==6
    client("POST","auth/logout",status=204)
    print("Six authenticated JOB/SIDE and difficulty flows, duplicate event, ownership, withdrawal, evaluation, FALLBACK and history passed.",flush=True)


def denied(conn, statement):
    # Run each negative check in its own transaction and discard even an unexpected success.
    try:
        with conn.transaction(force_rollback=True):
            conn.execute(statement)
    except psycopg.errors.InsufficientPrivilege:
        return
    raise AssertionError("Expected SQLSTATE 42501: "+statement)


def inspect(port, passwords, query):
    with connect(port, APP, passwords[APP]) as app, connect(port, READER, passwords[READER]) as reader:
        assert reader.execute("SHOW default_transaction_read_only").fetchone()[0]=="on"
        assert reader.execute("SELECT current_schema(),current_user").fetchone()==("pg_catalog",READER)
        assert app.execute("SELECT current_user").fetchone()[0]==APP
        assert int(query("SELECT count(*) FROM pg_stat_activity WHERE usename='scamguard_app' AND application_name='PostgreSQL JDBC Driver'"))>0
        # Check underlying ACLs as well as the READ ONLY startup default.
        reader.execute("SET default_transaction_read_only=off")
        negatives = [
            "SELECT password_hash FROM public.app_user","SELECT login_id,nickname FROM public.app_user",
            "SELECT user_id FROM public.play_session","SELECT reason FROM public.play_decision",
            "SELECT memo_text,state_data FROM public.play_session_state","SELECT event_data FROM public.action_event",
            "SELECT summary FROM public.ai_feedback","SELECT content FROM public.scenario_case",
            "INSERT INTO public.play_decision DEFAULT VALUES","UPDATE public.play_session SET status=status WHERE false",
            "DELETE FROM public.action_event WHERE false","TRUNCATE public.session_settlement",
            "INSERT INTO scamguard_analysis.play_decision DEFAULT VALUES",
            "UPDATE scamguard_analysis.play_session SET status=status WHERE false",
            "DELETE FROM scamguard_analysis.play_decision WHERE false",
            "CREATE TABLE public.acl_probe(n int)","CREATE TABLE scamguard_analysis.acl_probe(n int)",
            "CREATE SCHEMA acl_probe","CREATE TEMP TABLE acl_probe(n int)",
            "ALTER TABLE public.play_session ADD COLUMN acl_probe int","CREATE ROLE acl_probe","SET ROLE scamguard_app",
            "SELECT pg_catalog.lo_create(0)"
        ]
        for statement in negatives:
            denied(reader,statement)
        for statement in ("UPDATE public.scenario_case SET evaluation_rules='{}' WHERE false",
                          "INSERT INTO public.scenario_case DEFAULT VALUES","UPDATE public.scenario SET is_active=false WHERE false",
                          "UPDATE public.app_user SET password_hash='unused' WHERE false",
                          "UPDATE public.play_session SET user_id=NULL WHERE false",
                          "UPDATE public.play_evaluation SET score=0 WHERE false",
                          "DELETE FROM public.action_event WHERE false","CREATE TEMP TABLE acl_probe(n int)",
                          "SELECT reason FROM scamguard_analysis.play_decision"):
            denied(app,statement)
        # Operator fixture with extra nested fields; the reader must see only analytical values.
        query("""UPDATE public.action_event SET event_data=event_data || '{"note":"private_memo_fixture"}'::jsonb""")
        assert reader.execute("""SELECT count(*) FROM scamguard_analysis.action_event
            WHERE event_data::text LIKE '%private_memo_fixture%'""").fetchone()[0]==0
        assert reader.execute("SELECT count(*) FROM scamguard_analysis.play_session").fetchone()[0]==7
        assert reader.execute("SELECT count(*) FROM scamguard_analysis.play_decision").fetchone()[0]==6
        assert reader.execute("SELECT coalesce(sum(score),0)>0 FROM scamguard_analysis.play_evaluation").fetchone()[0]
        print(f"Reader {len(negatives)} negative checks returned 42501, application 9 negative checks returned 42501.",flush=True)
    for role in (APP, READER):
        try:
            with connect(port,role,passwords[role],"postgres"):
                raise AssertionError("Cross-database connection accepted")
        except psycopg.OperationalError as e:
            # The same credentials successfully connected to the target above.
            if e.sqlstate not in ("28000",None) or "pg_hba.conf" not in str(e):
                raise
    print("Both roles rejected on the other database by HBA.",flush=True)


def compare_analysis(port, passwords, admin_password):
    with connect(port,ADMIN,admin_password) as admin, connect(port,READER,passwords[READER]) as reader:
        original,limited = extract(admin),extract(reader)
        for name, frame in original.items():
            def ordered(f):
                return f.sort_values(list(f.columns),na_position="first").reset_index(drop=True)
            pd.testing.assert_frame_equal(ordered(frame),ordered(limited[name]))
        print("Five unchanged analysis queries matched the administrator baseline:",
              {k:len(v) for k,v in limited.items()},flush=True)
    with TemporaryDirectory(prefix="scamguard-role-analysis-") as output:
        env={**os.environ,"PGHOST":"127.0.0.1","PGPORT":str(port),"PGDATABASE":DB,"PGUSER":READER,
             "PGPASSWORD":passwords[READER],"PGPASSFILE":os.devnull,"MPLCONFIGDIR":str(Path(output)/"mpl"),
             "PYTHONDONTWRITEBYTECODE":"1"}
        subprocess.run([sys.executable,"-B","data/main.py","--mode","db","--output",output],
                       env=env,check=True,stdout=subprocess.DEVNULL)
        print("Unmodified data/main.py --mode db completed under the reader login.",flush=True)


def main():
    passwords = {role:secrets.token_urlsafe(32) for role in (APP,READER)}
    admin_credentials = {}
    def setup(port, password, data):
        admin_credentials["password"]=password
        return install(port,password,data,passwords)
    with isolated(catalog=True,runtime_setup=setup) as (query, http, port):
        with connect(port,ADMIN,admin_credentials["password"]) as admin:
            original = game_fingerprints(admin)
        play(http,query)
        inspect(port,passwords,query)
        compare_analysis(port,passwords,admin_credentials["password"])
        with connect(port,ADMIN,admin_credentials["password"]) as admin:
            final=game_fingerprints(admin)
            assert all(original[t]==final[t] for t in ("scenario","scenario_case"))
        print("Scenario content and rules preserved; isolated HTTP and PostgreSQL ports",http,port,flush=True)


if __name__=="__main__":
    main()
