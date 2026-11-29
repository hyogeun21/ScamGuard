"""Synthetic fixtures are written exclusively to a newly initialized loopback cluster."""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tempfile
from uuid import UUID, uuid4

import psycopg
from psycopg.types.json import Jsonb

from .db import ROOT

SAMPLE_NOW = datetime(2026, 1, 10, tzinfo=timezone.utc)


def pg_bin():
    return Path(os.getenv("PG_BIN") or (Path(shutil.which("initdb")).parent if shutil.which("initdb")
                                         else r"C:\Program Files\PostgreSQL\18\bin"))


@contextmanager
def sample_connection():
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
            with psycopg.connect(**options) as writer:
                actual = writer.execute("SHOW data_directory").fetchone()[0]
                if Path(actual).resolve()!=data.resolve():
                    raise RuntimeError("Temporary data directory mismatch")
                for file in ("schema.sql","constraints.sql"):
                    writer.execute((ROOT/"database"/file).read_text(encoding="utf-8-sig"))
                populate(writer)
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
