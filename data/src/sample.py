"""Synthetic fixtures are written exclusively to a newly initialized loopback cluster."""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import os
import json
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tempfile
from uuid import UUID, uuid4

import psycopg
import pandas as pd
from psycopg import sql
from psycopg.types.json import Jsonb

from .db import ROOT

SAMPLE_NOW = datetime(2026, 1, 10, tzinfo=timezone.utc)


def pg_bin():
    return Path(os.getenv("PG_BIN") or (Path(shutil.which("initdb")).parent if shutil.which("initdb")
                                         else r"C:\Program Files\PostgreSQL\18\bin"))


@contextmanager
def sample_connection(extended=True, context=None):
    pg = pg_bin()
    with tempfile.TemporaryDirectory(prefix="scamguard-analysis-") as tmp:
        root = Path(tmp)
        data = root/"pgdata"
        pw = secrets.token_hex(24)
        secret = root/"init-password"
        secret.write_text(pw,encoding="ascii")
        def run(tool,*args):
            subprocess.run([str(pg/tool),*map(str,args)],check=True,stdout=subprocess.DEVNULL)
        run("initdb","-D",data,"-U","analysis_fixture","--pwfile="+str(secret),"-A","scram-sha-256","-E","UTF8","--locale=C")
        secret.unlink()
        with socket.socket() as probe:
            probe.bind(("127.0.0.1",0))
            port = probe.getsockname()[1]
        if port in (5432,8080):
            raise RuntimeError("Reserved port")
        run("pg_ctl","-D",data,"-l",root/"pg.log","-o",f"-h 127.0.0.1 -p {port}","-w","start")
        try:
            options = dict(host="127.0.0.1",port=port,dbname="postgres",user="analysis_fixture",password=pw,connect_timeout=4)
            # The role installer checks this test database name and the empty cluster.
            with psycopg.connect(**options, autocommit=True) as admin:
                admin.execute("CREATE DATABASE scamguard_migration_test")
            options["dbname"] = "scamguard_migration_test"
            with psycopg.connect(**options) as writer:
                actual = writer.execute("SHOW data_directory").fetchone()[0]
                if Path(actual).resolve()!=data.resolve():
                    raise RuntimeError("Temporary data directory mismatch")
                for file in ("schema.sql","constraints.sql"):
                    writer.execute((ROOT/"database"/file).read_text(encoding="utf-8-sig"))
                populate(writer)
            def install(path):
                subprocess.run([str(pg/"psql"), "-X", "--pset=pager=off", "-h", "127.0.0.1", "-p", str(port),
                                "-U", "analysis_fixture", "-d", options["dbname"], "-v",
                                "target_db="+options["dbname"], "-f", str(ROOT/"database"/path)],
                               env={**os.environ, "PGPASSWORD":pw, "PGCLIENTENCODING":"UTF8"},
                               check=True, stdout=subprocess.DEVNULL)
            install("migrations/v2/02_account_history.sql")
            with psycopg.connect(**options) as writer:
                if extended:
                    populate_v2(writer)
                if context is not None:
                    # Fixture-only metadata from the isolated cluster. No account table is read.
                    context["links"] = dict(writer.execute("SELECT session_id,user_id FROM play_session"))
                    context["amounts"] = pd.DataFrame.from_records(
                        writer.execute("SELECT session_id,settlement_id,paid_amount FROM session_settlement").fetchall(),
                        columns=["sid","settlement_id","paid_amount"])
            install("access/v2/roles.sql")
            with psycopg.connect(**options) as writer:
                writer.execute(sql.SQL("ALTER ROLE scamguard_reader LOGIN PASSWORD {}").format(sql.Literal(pw)))
            options["user"] = "scamguard_reader"
            with psycopg.connect(**options,options="-c default_transaction_read_only=on -c statement_timeout=30000") as reader:
                reader.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
                yield reader
        finally:
            run("pg_ctl","-D",data,"-w","stop","-m","fast")


def populate(db):
    def insert(table, columns, values):
        # Only fixed fixture identifiers reach this helper; values are bound.
        db.execute(f"INSERT INTO {table} ({columns}) VALUES ({','.join(['%s']*len(values))})",values)
    case_ids = {}
    for sc,kind,level in [("JOB","NORMAL","EASY"),("SIDE","SCAM","HARD")]:
        insert("scenario","scenario_id,title",[sc,sc])
        key = uuid4()
        case_ids[sc] = key
        posting = "jobPosting" if sc=="JOB" else "sideJobPosting"
        responses = {"VERIFY_OFFICIAL":30,"SUBMIT_UNVERIFIED" if sc=="JOB" else "TRANSFER_UNVERIFIED":0}
        content = {"scenarioData":{posting:{"companyName":"합성 시험 업체"}},
                   "computerPages":[{"id":"P1","title":"공식 안내"}],
                   "workTasks":[{"id":"T1","productName":"시험 상품"},{"id":"T2","documentTitle":"시험 문서"}]}
        insert("scenario_case","case_id,scenario_id,case_type,difficulty,content,evaluation_rules,is_active",
               [key,sc,kind,level,Jsonb(content),Jsonb({"judgmentScore":30,"responseScores":responses}),sc=="JOB"])
    cases = [("JOB","COMPLETED","NORMAL",2,True),("JOB","COMPLETED","SCAM",0,False),
             ("SIDE","COMPLETED","SCAM",2,False),("SIDE","COMPLETED","NORMAL",1,True),
             ("JOB","IN_PROGRESS",None,0,False),("SIDE","ABANDONED",None,0,False)]
    for i,(sc,status,judgment,hit,best) in enumerate(cases,1):
        sid = UUID(int=i)
        start = SAMPLE_NOW-timedelta(days=8-i)
        end = None if status=="IN_PROGRESS" else start+timedelta(minutes=i*3)
        insert("play_session","session_id,case_id,status,started_at,completed_at",[sid,case_ids[sc],status,start,end])
        if not judgment:
            continue
        is_correct = judgment==("NORMAL" if sc=="JOB" else "SCAM")
        response = "VERIFY_OFFICIAL" if best else ("SUBMIT_UNVERIFIED" if sc=="JOB" else "TRANSFER_UNVERIFIED")
        pairs = [("OFFICIAL_INFO_VIEWED","P1"),("MESSAGE_VIEWED","M1")]
        if sc=="SIDE":
            pairs[1] = ("WORK_TASK_COMPLETED","T1")
        checks = [dict(eventName=name,targetId=target,score=20) for name,target in pairs]
        eid = uuid4()
        insert("play_decision","decision_id,session_id,judgment,response_action,reason",
               [uuid4(),sid,judgment,response,"fixture"])
        insert("play_evaluation","evaluation_id,session_id,decision_correct,score,completed_checks,missed_checks,risk_actions,outcome",
               [eid,sid,is_correct,30*is_correct+20*hit+30*best,Jsonb(checks[:hit]),Jsonb(checks[hit:]),Jsonb([]),
                "CORRECT" if is_correct else "INCORRECT"])
        if i!=4:
            insert("ai_feedback","feedback_id,evaluation_id,summary,strengths,improvements,recommendation,feedback_source,prevention_tips",
                   [uuid4(),eid,"fixture",Jsonb([]),Jsonb([]),"fixture","FALLBACK",Jsonb([])])
        events = [(name,target,{}) for name,target in pairs[:hit]]
        if sc=="SIDE":
            if i==3:
                events[-1] = ("WORK_TASK_COMPLETED","T1",{"correct":True,"selectedResult":"NORMAL"})
                events.append(("WORK_TASK_COMPLETED","T2",{"correct":False,"selectedResult":"ERROR"}))
            for result in (["MINIMUM_NOT_MET","AVAILABLE"] if i==3 else ["DEPOSIT_REQUIRED"]):
                events.append(("VIRTUAL_WITHDRAWAL_REQUESTED","SIDE_WITHDRAWAL",{"resultStatus":result}))
            for n,settled in enumerate(["AVAILABLE","PENDING"] if i==3 else ["PAID","BLOCKED"],1):
                insert("session_settlement","session_id,settlement_id,task_id,settlement_status,paid_amount",
                       [sid,"S"+str(n),"T"+str(n),settled,100 if settled=="PAID" else 0])
        for seq,(name,target,interaction) in enumerate(events,1):
            payload = {"response":{"interaction":interaction},"selectedResult":interaction.get("selectedResult")}
            insert("action_event","event_id,session_id,event_name,target_id,event_data,sequence_no",
                   [uuid4(),sid,name,target,Jsonb(payload),seq])


# These links describe only the deterministic synthetic plays below.
V2_PLAYS = (
    ("side/1_scam_medium", 1, "NORMAL", "TRANSFER_UNVERIFIED", 0, 0),
    ("side/1_scam_medium", 1, "SCAM", "REFUSE_PERSONAL_DEPOSIT", 1, 1),
    ("side/2_normal_medium", 1, "NORMAL", "CONTINUE_VERIFIED_WORK", 2, 2),
    ("job/1_normal_easy", 1, "NORMAL", "CONTINUE_OFFICIAL", 2, 0),
    ("side/1_scam_hard", 2, "SCAM", "STOP_AND_REPORT", 2, 0),
)


def add_sample_context(raw, context):
    # All NULL owners in this fixture are the explicitly constructed anonymous legacy sessions.
    sessions = raw["sessions"]
    sessions["participant"] = sessions.sid.map(context["links"])
    sessions["account_context"] = sessions.participant.notna().map({True:"LINKED", False:"LEGACY_ANONYMOUS"})
    raw["settlements"] = raw["settlements"].merge(context["amounts"],on=["sid","settlement_id"],
                                                 how="left",validate="one_to_one")


def populate_v2(db):
    published = {}
    for owner in {play[1] for play in V2_PLAYS}:
        db.execute("INSERT INTO app_user (user_id,login_id,nickname,password_hash) VALUES (%s,%s,%s,%s)",
                   (UUID(int=owner), f"fixture-{owner}", "fixture", "fixture-disabled"))
    for i, (file,owner,judgment,response,hit,hints) in enumerate(V2_PLAYS, 101):
        fixture = json.loads((ROOT/"backend/src/main/resources/seed/v2"/(file+".json")).read_text(encoding="utf-8-sig"))
        rules = fixture["evaluationRules"]
        if file not in published:
            published[file] = uuid4()
            db.execute("""INSERT INTO scenario_case
                (case_id,scenario_id,difficulty,case_type,content,evaluation_rules)
                VALUES (%s,%s,%s,%s,%s,%s)""", (published[file],fixture["scenarioId"],fixture["difficulty"],
                    fixture["caseType"],Jsonb(fixture["content"]),Jsonb(rules)))
        sid = UUID(int=i)
        end = SAMPLE_NOW - timedelta(hours=106-i)
        db.execute("""INSERT INTO play_session (session_id,user_id,case_id,status,started_at,completed_at)
                      VALUES (%s,%s,%s,'COMPLETED',%s,%s)""",
                   (sid,UUID(int=owner),published[file],end-timedelta(minutes=8),end))
        db.execute("""INSERT INTO play_decision (decision_id,session_id,judgment,response_action,reason)
                      VALUES (%s,%s,%s,%s,%s)""",(uuid4(),sid,judgment,response,"private-fixture-reason"))
        events = []
        goals = rules["investigationChecks"]
        for index,goal in enumerate(goals):
            routes = goal["targets"]
            goal["matched"] = []
            if index < hit:
                route = next((r for r in routes if r["eventName"]=="FAQ_VIEWED"), routes[0])
                goal["matched"] = [route]
                events.append((route["eventName"], route["targetId"]))
                if route["eventName"]=="FAQ_VIEWED":
                    events.append(events[-1])
            if index==0 and hints:
                events.extend([("HINT_USED","HINT_1")] * 2)
                if hints==2:
                    events.append(("HINT_USED","HINT_2"))
        for seq,(name,target) in enumerate(events,1):
            db.execute("""INSERT INTO action_event (event_id,session_id,event_name,target_id,event_data,sequence_no)
                          VALUES (%s,%s,%s,%s,'{}',%s)""",(uuid4(),sid,name,target,seq))
        correct = judgment==fixture["caseType"]
        j = rules["judgmentScore"] * correct
        inv = sum(goal["score"] for goal in goals[:hit])
        r = rules["responseScores"][response]
        db.execute("""INSERT INTO play_evaluation (evaluation_id,session_id,decision_correct,score,
            completed_checks,missed_checks,risk_actions,outcome,evaluation_version,judgment_score,
            investigation_score,response_score) VALUES (%s,%s,%s,%s,%s,%s,'[]',%s,%s,%s,%s,%s)""",
            (uuid4(),sid,correct,j+inv+r,Jsonb(goals[:hit]),Jsonb(goals[hit:]),
             "CORRECT" if correct else "INCORRECT",rules["version"],j,inv,r))
