"""Windows: from the repository root, set JAVA_HOME and run python -B backend/src/test/regression/run.py."""
import csv
import json
import threading
import time
from itertools import combinations
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from pathlib import Path
from uuid import uuid5, NAMESPACE_URL

from cases import Play, eq, validate, uid, PAGE
from isolated import isolated

RESPONSE_LABELS = {
    "CONTINUE_OFFICIAL": "공식 채용 절차 계속하기",
    "CONTINUE_VERIFIED_WORK": "확인된 업무 계속하기",
    "VERIFY_OFFICIAL": "공식 경로로 확인하기",
    "REFUSE_PERSONAL_DEPOSIT": "개인 자금 선입금 거절하기",
    "STOP_AND_REPORT": "중단하고 신고하기",
    "SUBMIT_UNVERIFIED": "확인되지 않은 경로로 자료 제출하기",
    "TRANSFER_UNVERIFIED": "확인되지 않은 요청에 송금하기",
}


def quote(s):
    return "'" + s.replace("'", "''") + "'"


class Client:
    def __init__(self,port):
        self.port = port
        self.local = threading.local()
        self.counts = Counter()
        self.lock = threading.Lock()

    def __call__(self,method,path,body=None,status=200):
        if not hasattr(self.local,"conn"):
            self.local.conn = HTTPConnection("127.0.0.1",self.port,timeout=15)
        conn = self.local.conn
        conn.request(method,"/api/"+path, None if body is None else json.dumps(body).encode(),
                     {"Content-Type":"application/json"})
        r = conn.getresponse()
        data = r.read()
        with self.lock:
            self.counts[r.status] += 1
        if status is None:
            return r.status, json.loads(data) if data else None
        eq(r.status,status,method+" "+path+" "+str((body or {}).get("eventName",""))+" "+str((body or {}).get("targetId","")))
        return json.loads(data) if data else None


def decide(p, judgment, response, row, all_checks=False):
    rules = p.j["evaluationRules"]
    hit,miss = [],[]
    for item in rules["investigationChecks"]:
        (hit if (item["eventName"],item["targetId"]) in p.seen else miss).append(item)
    correct = judgment == p.j["caseType"]
    expected = [rules["judgmentScore"] if correct else 0,sum(k["score"] for k in hit),rules["responseScores"][response]]
    expected.append(sum(expected))
    keys = ("judgmentScore","investigationScore","responseScore","score")
    row.update(judgment=judgment,response=response)
    row.update({"expected_"+k:v for k,v in zip(keys,expected)})
    body = dict(judgment=judgment,responseAction=response,reason="자동화 회귀 검증")
    r = p.api("POST",p.base+"decision",body,201)
    actual = [r[k] for k in keys]
    row.update({"actual_"+k:v for k,v in zip(keys,actual)})
    eq(actual,expected,"independent scoring")
    eq(all(0<=x<=cap for x,cap in zip(actual,(30,40,30,100))), True, "score ranges")
    eq(r["decisionCorrect"],correct,"judgment")
    if all_checks:
        eq(miss,[],"unreachable scoring check")
        eq(actual[-1],100,"optimal score")
    before = p.api("GET",p.base+"result")
    eq((before["feedback"],before["status"],before["difficulty"]),(None,"COMPLETED",p.j["difficulty"]),"pre-feedback result")
    evaluation = before["evaluation"]
    eq([evaluation[k] for k in keys],expected,"result scores")
    eq((evaluation["completedChecks"],evaluation["missedChecks"]),(hit,miss),"completed and missed evidence")
    f = p.api("POST",p.base+"feedback")
    eq(f["feedbackSource"],"FALLBACK","feedback source")
    eq(bool(f["summary"] and f["strengths"] and f["improvements"] and f["recommendation"]),True,"feedback fields")
    eq("올바르게 판단" in f["summary"],correct,"judgment in summary")
    eq(any("조사 행동을 수행" in x for x in f["strengths"]),bool(hit),"feedback on performed investigation")
    eq(any("중요 조사 항목" in x for x in f["improvements"]),bool(miss),"feedback on missing investigation")
    eq(f["preventionTips"],p.c["preventionTips"],"case prevention tips")
    row["missed_checks"] = len(miss)
    row["feedback_source"] = f["feedbackSource"]
    row["feedback_wording"] = "refers to unchecked clues despite zero missed checks" if not miss and "확인하지 않은 단서" in f["summary"] else ""
    eq(row["feedback_wording"], "", "no unfounded missing-clue advice")
    eq(f"판단 {expected[0]}점, 조사 {expected[1]}점, 대응 {expected[2]}점" in f["summary"], True, "feedback subscores")
    if not correct and not miss:
        eq(any("확인한 근거" in x and "해석" in x for x in f["improvements"]),True,"interpret collected evidence")
    if miss:
        eq(any(f"중요 조사 항목이 {len(miss)}개" in x for x in f["improvements"]),True,"actual missing count")
    highest = max(rules["responseScores"].values())
    field = "strengths" if expected[2] == highest else "improvements"
    eq(any(RESPONSE_LABELS[response] in x and f"{expected[2]}점" in x for x in f[field]),True,"selected response advice")
    if expected[2] < highest:
        eq(any(RESPONSE_LABELS[code] in f["recommendation"] for code,points in rules["responseScores"].items()
               if points == highest),True,"case-appropriate alternative")
    row.update(summary=f["summary"], improvements=" ".join(f["improvements"]), recommendation=f["recommendation"])
    eq(p.api("POST",p.base+"feedback"),f,"cached feedback ID and contents")
    after = p.api("GET",p.base+"result")
    eq(after,{**before,"feedback":{k:v for k,v in f.items() if k!="sessionId"}},"persisted feedback and immutable result")
    if all_checks:
        p.api("POST",p.base+"decision",body,409)
        mid = next(iter(p.ids("Message")))
        p.api("POST","events",p.body("MESSAGE_VIEWED",mid),409)
    row["status"] = "PASS"


def memo(p):
    eq(p.api("GET",p.base+"memo"),{"sessionId":p.sid,"memoText":""},"initial memo")
    value = "ScamGuard.memo/1\n"+json.dumps({"note":"자동 조사","evidence":[p.sid]},ensure_ascii=False)
    body = {"eventId":uid(),"memoText":value}
    r = p.api("PUT",p.base+"memo",body)
    p.seq += 1
    eq(r,dict(**body,sessionId=p.sid,sequenceNo=p.seq,saved=True),"saved memo")
    eq(p.api("GET",p.base+"memo")["memoText"],value,"restored memo")
    eq(p.sql(f"select event_name from action_event where event_id='{body['eventId']}'"),"NOTE_SAVED","memo event")


def partial(p):
    choices,_ = p.menus()
    checks = p.j["evaluationRules"]["investigationChecks"]
    for c in checks:
        key = c["eventName"],c["targetId"]
        if key in choices and key[0] in PAGE.values():
            p.event(*key)
            p.event(*key)
            return
    for name,i in choices:
        if any((r["eventName"],r["targetId"])==(name,i) for r in checks):
            if name == "PHONE_INQUIRY_SELECTED":
                p.event("PHONE_CALL_STARTED",p.rows["phoneInquiries"][i]["contactActorId"])
            p.event(name,i)
            return
    raise AssertionError("No publicly available scored action for partial path")


def errors(p):
    mid = sorted(p.ids("Message"))[0]
    locked = next(i for i in p.rows["messages"] if i not in p.ids("Message"))
    p.api("GET",p.base+"questions?messageId="+locked,status=404)
    p.api("POST","events",p.body("MESSAGE_VIEWED",locked),409)
    p.api("POST","events",p.body("MESSAGE_VIEWED","UNDEFINED_TARGET"),400)
    p.api("POST","events",dict(p.body("MESSAGE_VIEWED",mid),sessionId=uid()),404)
    p.api("POST","events",dict(p.body("MESSAGE_VIEWED",mid),sessionId="bad-uuid"),400)
    p.api("POST",p.base+"decision",dict(judgment="NORMAL",responseAction="INVALID",reason="test"),400)
    p.api("GET",p.base+"result",status=409)
    p.api("POST",p.base+"feedback",status=409)
    choices,_ = p.menus()
    q = next(x for x in choices if x[0]=="QUESTION_SELECTED")
    b,r = p.event(*q)
    p.api("POST","events",dict(b,eventId=uid()),409)
    p.api("POST","events",dict(b,elapsedMs=b["elapsedMs"]+1),409)
    p.api("POST","events",dict(b,targetId=mid),409)
    page = next(x for x in choices if x[0] in PAGE.values())
    same = p.body(*page)
    def send(body):
        return p.api("POST","events",body)
    with ThreadPoolExecutor(max_workers=4) as pool:
        repeated = list(pool.map(send,[same]*4))
        eq(all(r==repeated[0] for r in repeated),True,"concurrent replay")
        eq(repeated[0]["sequenceNo"],2,"concurrent replay sequence")
        distinct = list(pool.map(send,[p.body(*page) for _ in range(4)]))
        eq(sorted(r["sequenceNo"] for r in distinct),[3,4,5,6],"concurrent unique sequence")
    eq(p.sql(f"select count(*) from action_event where session_id='{p.sid}'"),"6","committed event count")
    p.api("POST",p.base+"abandon")
    eq(p.sql(f"select status from play_session where session_id='{p.sid}'"),"ABANDONED","abandoned status")
    p.api("POST","events",p.body(*page),409)
    eq(p.api("POST","events",same),repeated[0],"accepted original replay after abandon")


def csvwrite(path,rows):
    keys = list(dict.fromkeys(k for r in rows for k in r))
    with path.open("w",encoding="utf-8-sig",newline="") as f:
        w = csv.DictWriter(f,keys)
        w.writeheader()
        w.writerows(rows)


def queued_requests(p, requests):
    # Hold the same row in the disposable database until every HTTP writer is
    # actually waiting. This exercises both serialization orders without sleeps as evidence.
    with ThreadPoolExecutor(max_workers=len(requests)) as pool:
        pending = []
        p.sql(f"begin; select session_id from play_session_state where session_id='{p.sid}' for update")
        try:
            for request in requests:
                pending.append(pool.submit(p.api,*request,None))
                deadline = time.monotonic()+8
                while int(p.sql("select count(distinct pid) from pg_locks where not granted")) < len(pending):
                    if time.monotonic() >= deadline:
                        raise AssertionError("HTTP writer did not enter the database lock queue")
                    time.sleep(0.01)
        finally:
            p.sql("rollback")
        return [job.result() for job in pending]


def mixed_writers(p, order):
    choices,_ = p.menus()
    checks = p.j["evaluationRules"]["investigationChecks"]
    check = next(c for c in checks if (c["eventName"],c["targetId"]) in choices and c["eventName"] in PAGE.values())
    note = dict(eventId=uid(),memoText="병행 저장")
    requests = {
        "D": ("POST",p.base+"decision",dict(judgment=p.j["caseType"],
              responseAction=next(iter(p.j["evaluationRules"]["responseScores"])),reason="concurrent writes")),
        "M": ("PUT",p.base+"memo",note),
        "E": ("POST","events",p.body(check["eventName"],check["targetId"])),
    }
    replies = queued_requests(p,[requests[k] for k in order])
    statuses = [s for s,_ in replies]
    eq(statuses,[201 if k=="D" else 200 if order.index(k)<order.index("D") else 409 for k in order],"serialized statuses")
    accepted = order[:order.index("D")]
    for index,k in enumerate(accepted):
        reply = replies[index][1]
        eq(reply["sequenceNo"],index+1,"concurrent sequence")
        eq(p.api(*requests[k]),reply,"original event or memo replay after completion")
    for k in ("M","E"):
        event_id = requests[k][2]["eventId"]
        eq(p.sql(f"select count(*) from action_event where event_id='{event_id}'"),str(int(k in accepted)),"committed write")
    result = p.api("GET",p.base+"result")
    eq((result["status"],result["evaluation"]["investigationScore"]),
       ("COMPLETED",check["score"] if "E" in accepted else 0),"event and evaluation agree")
    eq(p.sql(f"select memo_txt from play_session_state where session_id='{p.sid}'"),
       note["memoText"] if "M" in accepted else "", "memo at completion")
    return f"{order} {statuses}; persisted writes={len(accepted)}"


def abandon_and_decide(p, first):
    body = dict(judgment=p.j["caseType"],responseAction=next(iter(p.j["evaluationRules"]["responseScores"])),
                reason="concurrent session closure")
    calls = {"decision":("POST",p.base+"decision",body), "abandon":("POST",p.base+"abandon",None)}
    second = "abandon" if first == "decision" else "decision"
    replies = queued_requests(p,[calls[first],calls[second]])
    statuses = [code for code,_ in replies]
    decided = first == "decision"
    eq(statuses,[201 if decided else 200,409],"only one terminal transition")
    eq(p.sql(f"select status from play_session where session_id='{p.sid}'"),
       "COMPLETED" if decided else "ABANDONED","winning terminal status")
    p.api("GET",p.base+"result",status=200 if decided else 409)
    return f"{first} followed by {second}: {statuses}"


def decision_concurrency(p):
    body = dict(judgment=p.j["caseType"],responseAction=next(iter(p.j["evaluationRules"]["responseScores"])),reason="parallel decision")
    def pair(endpoint, body):
        barrier = threading.Barrier(2,timeout=10)
        def submit(_):
            barrier.wait()
            return p.api("POST",p.base+endpoint,body,None)
        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(submit,range(2)))
    decisions = sorted(status for status,_ in queued_requests(p,[("POST",p.base+"decision",body)]*2))
    replies = pair("feedback",None)
    feedback_status = sorted(status for status,_ in replies)
    ids = {r.get("feedbackId") for _,r in replies if r}
    counts = p.sql(f"""select jsonb_build_array((select count(*) from play_decision where session_id='{p.sid}'),
        (select count(*) from play_evaluation where session_id='{p.sid}'),(select count(*) from ai_feedback
        join play_evaluation using(evaluation_id) where session_id='{p.sid}'))""")
    eq((decisions,feedback_status,len(ids),json.loads(counts)),([201,409],[200,200],1,[1,1,1]),"concurrent decision/feedback")
    eq(p.api("GET",p.base+"result")["status"],"COMPLETED","completion after concurrent submissions")
    return f"decision {decisions}, feedback {feedback_status}, persisted {counts}"


def main():
    root = Path("backend/src/main/resources/seed")
    report = Path("reports/regression-after-fix")
    report.mkdir(parents=True,exist_ok=True)
    files = [(p.relative_to(root).as_posix(),json.loads(p.read_text(encoding="utf-8-sig"))) for folder in ("job","side")
             for p in sorted((root/folder).glob("*.json"))]
    eq(Counter(j["scenarioId"] for _,j in files),{"JOB":18,"SIDE":18},"scenario counts")
    cases,evals = [],[]
    stats = Counter()
    with isolated() as (sql,http_port,pg_port):
        api = Client(http_port)
        sql("insert into scenario(scenario_id,title) values ('JOB','JOB'),('SIDE','SIDE')")
        fixtures = {}
        for filename,j in files:
            cid = str(uuid5(NAMESPACE_URL,"scamguard-regression/"+filename))
            fixtures[filename] = cid
            fields = [cid,j["scenarioId"],j["caseType"],j["difficulty"],json.dumps(j["content"]),json.dumps(j["evaluationRules"])]
            sql("insert into scenario_case(case_id,scenario_id,case_type,difficulty,content,evaluation_rules,is_active) values ("+
                ",".join(map(quote,fields))+",false)")
        eq(sql("select count(*) from scenario_case"),"36","seed count")
        for filename,j in files:
            cid = fixtures[filename]
            sql(f"update scenario_case set is_active=(case_id='{cid}') where is_active or case_id='{cid}'")
            eq(sql("select count(*) from scenario_case where is_active"),"1","single active fixture")
            posting = next(iter(j["content"]["scenarioData"].values()))
            base = dict(data_source="AUTOMATED_TEST",file=filename,scenario=j["scenarioId"],company=posting["companyName"],
                        case_type=j["caseType"],difficulty=j["difficulty"])
            rules = j["evaluationRules"]
            best = max(rules["responseScores"],key=rules["responseScores"].get)
            def run(path,features,expected,action,start=True):
                r = dict(**base,path=path,session_id="",features=features,expected=expected,actual="",status="FAIL",failure="")
                cases.append(r)
                before = stats.copy()
                try:
                    p = Play(api,sql,j,cid,stats) if start else None
                    if p:
                        r["session_id"] = p.sid
                    detail = action(p)
                    r.update(actual=detail or expected,status="PASS")
                except Exception as e:
                    r.update(failure=str(e),actual=type(e).__name__)
                    print(filename,path,str(e)[:240],flush=True)
                r["coverage_counts"] = json.dumps(dict(stats-before),sort_keys=True) if stats!=before else ""
            def score(p,path,judge,code,full=False):
                row = {**base,"path":path,"session_id":p.sid,"status":"FAIL"}
                evals.append(row)
                decide(p,judge,code,row,full)
            def optimal(p):
                eq([s["scenarioId"] for s in api("GET","scenarios") if s["isActive"]],["JOB","SIDE"],"scenario list")
                p.full()
                memo(p)
                score(p,"OPTIMAL",j["caseType"],best,True)
                return f"100/100; triggers={len(p.fired)}; checks={len(rules['investigationChecks'])}; events={p.seq}"
            run("STATIC","IDs, references, rules, score caps","resolved, unique IDs",lambda _:validate(j),False)
            run("OPTIMAL","public investigation, read-only state, trigger effects, review, memo, decision, feedback, result",
                "all investigation checks; score=100; FALLBACK",optimal)
            wrongjudge = "SCAM" if j["caseType"]=="NORMAL" else "NORMAL"
            for n,code in enumerate(rules["responseScores"]):
                path = ("PARTIAL_REPEAT" if n==0 else "NO_INVESTIGATION")+"/"+code
                def variant(p):
                    if n==0:
                        partial(p)
                    score(p,path,wrongjudge,code)
                run(path,"independent session, opposite judgment, response score, feedback",
                    "seed score; completed/missed checks; persisted FALLBACK",variant)
            if j["scenarioId"]=="SIDE":
                tasks = [t["id"] for t in j["content"]["workTasks"]]
                for count in range(1,len(tasks)+1):
                    for wrong in combinations(tasks,count):
                        path = "WRONG_TASKS" if count==len(tasks) else "MIXED_TASKS/"+",".join(wrong)
                        def review(p):
                            p.full(wrong)
                            score(p,path,wrongjudge,best)
                        run(path,"review combination, settlement, withdrawal, decision, feedback",
                            "conditional settlement; seed score; FALLBACK",review)
            def scope(p):
                choices,_ = p.menus()
                hidden = p.ids("Question")-{i for name,i in choices if name=="QUESTION_SELECTED"}
                if hidden:
                    before = p.snapshot()
                    for i in sorted(hidden):
                        b = p.body("QUESTION_SELECTED",i)
                        try:
                            err_body = api("POST","events",b,409)
                        except AssertionError as err:
                            if sql(f"select event_name from action_event where event_id='{b['eventId']}'")=="QUESTION_SELECTED":
                                raise AssertionError("Hidden question accepted and persisted: "+i+"; "+str(err)) from err
                            raise
                        error_json = json.dumps(err_body,ensure_ascii=False)
                        eq(any(answer in error_json for answer in p.rows["questions"][i]["answerVariants"]),False,"no early answer")
                        eq(p.snapshot(),before,"rejected selection left state and event count unchanged")
                    p.full()
                    eq(all(("QUESTION_SELECTED",i) in p.seen for i in hidden),True,"accepted after message unlock")
                    return "409 before unlock; selected, replayed and marked used after unlock: "+",".join(sorted(hidden))
                return "No hidden initial question"
            run("QUESTION_SCOPE","initial visible questions vs direct event",
                "a question absent from every visible message cannot be selected",scope)
            if filename.endswith("1_normal_easy.json"):
                for first in ("decision","abandon"):
                    run("TERMINAL_ORDER/"+first,"concurrent decision and abandon",
                        "exactly one terminal transition",lambda p:abandon_and_decide(p,first))
                for order in ("DME","EMD","MDE","EDM"):
                    run("WRITER_ORDER/"+order,"queued decision, ordinary event and memo",
                        "only writes preceding completion persisted",lambda p:mixed_writers(p,order))
                def correct_partial(p):
                    partial(p)
                    score(p,"CORRECT_PARTIAL",j["caseType"],min(rules["responseScores"],key=rules["responseScores"].get))
                run("CORRECT_PARTIAL","correct judgment with missing checks and low-scoring response",
                    "independent dimension-specific feedback",correct_partial)
                run("CONCURRENT_DECISION","two simultaneous decisions, then two feedback requests",
                    "201+409; two 200; single stored decision/evaluation/feedback",decision_concurrency)
                run("ERROR_CONCURRENCY","invalid/locked targets, conflicts, concurrent events, abandon",
                    "400/404/409; 6 unique consecutive records",errors)
                def isolation(p):
                    other = Play(api,sql,j,cid,stats)
                    before = other.snapshot()
                    memo(p)
                    p.event("MESSAGE_VIEWED",sorted(p.ids("Message"))[0])
                    eq(other.snapshot(),before,"independent session state")
                    eq(api("GET",other.base+"memo")["memoText"],"","independent memo")
                    return "Peer session preserved: "+other.sid
                run("SESSION_ISOLATION","memo and trigger isolation","peer state, events and memo unchanged",isolation)
            csvwrite(report/"case-results.csv",cases)
            csvwrite(report/"evaluation-results.csv",evals)
            print("Finished",filename,flush=True)
        print("PORTS",http_port,pg_port,"HTTP",dict(api.counts),"COVERAGE",dict(stats),flush=True)
        print("DB totals",sql("select jsonb_build_array((select count(*) from play_session),(select count(*) from action_event),(select count(*) from play_evaluation),(select count(*) from ai_feedback))"))
        print("Counts",dict(Counter(r["status"] for r in cases)),dict(Counter(r["status"] for r in evals)))
        return any(r["status"]=="FAIL" for r in cases)


if __name__=="__main__":
    raise SystemExit(1 if main() else 0)

