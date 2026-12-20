"""Exercise the deployed HTTP contract against an ephemeral, migrated PostgreSQL cluster."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys
import time
from uuid import uuid4

from authenticated_client import Client
from isolated import isolated


def event(session, name, target, **extra):
    return dict(sessionId=session, eventId=str(uuid4()), eventName=name, targetId=target, **extra)


def parallel(function, args):
    with ThreadPoolExecutor(max_workers=len(args)) as pool:
        return list(pool.map(function, args))

def public_payload(value):
    private = {"caseType", "correctJudgment", "correctResult", "responseScores", "evaluationRules",
               "preventionTips", "evidence", "selectedVariants", "triggers", "passwordHash", "password_hash"}
    if isinstance(value, dict):
        assert private.isdisjoint(value), private.intersection(value)
        for item in value.values():
            public_payload(item)
    elif isinstance(value, list):
        for item in value:
            public_payload(item)


def partial_play_and_history(api, peer, sql):
    # Compare three independent routes in the same educational case with no work completed.
    sql("""UPDATE scenario_case SET is_active=(scenario_id='SIDE' AND difficulty='EASY'
        AND case_type='SCAM' AND content#>>'{scenarioData,sideJobPosting,companyName}'='온리데이터')""")
    def start():
        return peer("POST","sessions/start",dict(scenarioId="SIDE",difficulty="EASY"),201)["sessionId"]
    ids=[]
    for route in ([], [("FAQ_VIEWED","SIDE_FAQ_001")],
                  [("DETAIL_VIEWED","SIDE_PAGE_001"),("OFFICIAL_INFO_VIEWED","SIDE_PAGE_003")]):
        sid=start()
        for name,target in route:
            peer("POST","events",event(sid,name,target))
        judgment="SCAM" if route else "NORMAL"
        reply=peer("POST",f"sessions/{sid}/decision",dict(judgment=judgment,
                   responseAction="STOP_AND_REPORT",reason="안내와 정책을 비교했습니다."),201)
        assert reply["investigationScore"]==20*len(route)
        assert sql(f"select count(*) from action_event where session_id='{sid}' and event_name='WORK_TASK_COMPLETED'")=="0"
        ids.append(sid)
    pending=start()
    peer("POST",f"sessions/{start()}/abandon")
    stats=peer("GET","users/me/stats")
    assert stats["completedPlays"]==3 and stats["averageInvestigation"]==20
    assert abs(stats["accuracyPercent"] - 200/3)<1e-8 and len(stats["byScenarioDifficulty"])==1
    history=peer("GET","users/me/history?scenarioId=SIDE&difficulty=EASY")
    assert [row["sessionId"] for row in history]==ids[::-1]
    assert all(row["sessionId"]!=pending for row in history)
    trend=peer("GET","users/me/progress")
    assert [row["scoreChange"] for row in trend]==[None,50,20]
    assert not set(ids).intersection(r["sessionId"] for r in api("GET","users/me/history?size=100"))
    # Simulate a terminated feedback worker. Its durable claim expires, with no
    # connection or transaction held by that worker.
    sid=ids[-1]
    sql(f"""UPDATE play_session_state SET state_data=jsonb_set(state_data,'{{feedbackGeneration}}',
        jsonb_build_object('token','fixture','expires',clock_timestamp()+interval '1 second'))
        WHERE session_id='{sid}'""")
    replies=parallel(lambda _:peer("POST",f"sessions/{sid}/feedback"),range(2))
    assert replies[0]==replies[1] and replies[0]["feedbackSource"]=="FALLBACK"
    assert sql(f"SELECT state_data ? 'feedbackGeneration' FROM play_session_state WHERE session_id='{sid}'")=="f"

def sample_assignments(api, sql):
    observed=set()
    for _ in range(4):
        for scenario in ("JOB", "SIDE"):
            for difficulty in ("EASY", "MEDIUM", "HARD"):
                start=api("POST","sessions/start",{"scenarioId":scenario,"difficulty":difficulty},201)
                sid=start["sessionId"]
                row=json.loads(sql(f"""SELECT jsonb_build_array(c.scenario_id,c.difficulty,c.case_type,
                    c.is_active,u.login_id,c.case_id) FROM play_session s JOIN scenario_case c USING(case_id)
                    JOIN app_user u USING(user_id) WHERE s.session_id='{sid}'"""))
                assert row[:2]==[scenario,difficulty] and row[3:5]==[True,api.login]
                observed.add(row[-1])
                assert all(m["text"] for m in start["messages"])
                api("POST",f"sessions/{sid}/abandon")
    print("Random allocation sample: 24 sessions,",len(observed),"distinct active cases",flush=True)


def play(api, peer, sql, case, filename, outcomes):
    sc, difficulty = case["scenarioId"], case["difficulty"]
    content = case["content"]
    posting = next(iter(content["scenarioData"].values()))
    company = posting["companyName"].replace("'", "''")
    sql(f"""UPDATE scenario_case SET is_active=(scenario_id='{sc}' AND difficulty='{difficulty}'
        AND case_type='{case["caseType"]}' AND coalesce(content#>>'{{scenarioData,jobPosting,companyName}}',
        content#>>'{{scenarioData,sideJobPosting,companyName}}')='{company}')""")
    start = api("POST", "sessions/start", dict(scenarioId=sc, difficulty=difficulty, userId=str(uuid4())), 201)
    sid = start["sessionId"]
    path = f"sessions/{sid}/"
    assert start["difficulty"] == difficulty and "caseType" not in start
    state = api("GET", path+"state")
    public_payload([start,state])
    assert state["usedHints"]==[] and state["remainingHints"]==(2 if difficulty=="MEDIUM" else 0)
    if difficulty=="MEDIUM":
        assert "guide" not in state and "comparison" not in state
    api("GET",path+"result",status=409)
    api("POST",path+"feedback",status=409)
    assert len(state["messages"]) == len(content["initialState"]["unlockedMessageIds"])
    assert {m["id"]: m["text"] for m in state["messages"]} == {m["id"]: m["text"] for m in start["messages"]}
    assert sql(f"select c.difficulty from play_session s join scenario_case c using(case_id) where session_id='{sid}'") == difficulty
    if difficulty == "EASY":
        assert state["guide"] and state["comparison"] == []
    if difficulty == "HARD":
        assert "comparison" not in state and "guide" not in state
    pages = api("GET", path+"computer-pages")
    public_payload([pages,api("GET",path+"work-tasks"),api("GET",path+"phone-inquiries")])
    assert all("body" not in page for page in pages)
    for m in content["messages"]:
        if m["id"] not in content["initialState"]["unlockedMessageIds"]:
            api("POST","events",event(sid,"MESSAGE_VIEWED",m["id"]),409)
    for page in content["computerPages"]:
        if page["id"] not in content["initialState"]["unlockedPageIds"]:
            api("POST","events",event(sid,"NOTICE_VIEWED",page["id"]),409)
    faq = api("GET", path+"computer-pages?menu=faq")
    ui = content.get("contentRevision") == "2.0.1"
    assert len(faq) == (3 if ui else 1) and all(p["pageType"]=="FAQ" and "body" not in p for p in faq)
    if ui:
        assert start["website"]["defaultMenuId"]=="home"
        for message in state["messages"]:
            definition=next(m for m in content["messages"] if m["id"]==message["id"])
            assert message["text"] in definition["textVariants"] and message["title"]==definition["title"]
            assert message["senderDisplayName"]==definition["senderDisplayName"] and "사칭" not in message["senderDisplayName"]
            if "_INFO_" in message["id"]:
                assert all("?" not in v and "\n" not in v for v in definition["textVariants"])
        if difficulty=="EASY": assert state["comparisonGroups"]==[]
        else: assert "comparisonGroups" not in state
    assert api("GET", path+"computer-pages?menu=faq&q=absent") == []
    assert sql(f"select count(*) from action_event where session_id='{sid}'") == "0"
    api("GET",path+"questions?messageId=unused",status=410)
    api("PUT",path+"memo",dict(eventId=str(uuid4()),memoText="test"),410)
    for removed in ("NOTE_SAVED","QUESTION_SELECTED"):
        api("POST","events",event(sid,removed,"unused"),410)
    msg=state["messages"][0]
    req=event(sid,"MESSAGE_VIEWED",msg["id"])
    replies=parallel(lambda _: api("POST","events",req),range(2))
    assert replies[0]==replies[1] and replies[0]["sequenceNo"]==1
    assert not replies[0]["newlyUnlockedMessages"]
    assert replies[0]["interaction"]["text"]==msg["text"]
    if sc=="SIDE":
        refreshed=api("GET",path+"state")
        assert refreshed["settlements"]==start["settlements"]
        assert refreshed["withdrawalPolicy"]==start["withdrawalPolicy"]
    peer("POST","events",req,403)
    for endpoint in ("state","work-tasks","computer-pages","phone-inquiries","result","memo","questions?messageId=x"):
        peer("GET",path+endpoint,status=403)
    for endpoint in ("abandon","feedback","decision"):
        peer("POST",path+endpoint,dict(judgment="NORMAL",responseAction="VERIFY_OFFICIAL",reason="test"),403)
    peer("PUT",path+"memo",dict(eventId=str(uuid4()),memoText="test"),403)
    api("POST","events",{**req,"elapsedMs":3},409)
    if difficulty == "MEDIUM":
        api("POST","events",event(sid,"HINT_USED","HINT_2"),409)
        hint=event(sid,"HINT_USED","HINT_1")
        a,b=parallel(lambda _: api("POST","events",hint),range(2))
        assert a==b
        more=parallel(lambda _: api("POST","events",event(sid,"HINT_USED","HINT_2")),range(2))
        assert sorted(r["interaction"]["firstUse"] for r in more)==[False,True]
        api("POST","events",event(sid,"HINT_USED","HINT_3"),400)
        state=api("GET",path+"state")
        assert state["remainingHints"]==0 and len(state["usedHints"])==2
        assert [item["id"] for item in state["comparison"]]==[msg["id"]]
        if ui: assert state["comparisonGroups"]==[]
    else:
        api("POST","events",event(sid,"HINT_USED","HINT_1"),409)
    if ui and difficulty != "HARD":
        assert api("GET",path+"state")["comparisonGroups"]==[]
        first_faq=faq[0]["id"]
        api("POST","events",event(sid,"FAQ_VIEWED",first_faq))
        assert api("GET",path+"state")["comparisonGroups"]==[]
    if sc == "SIDE":
        def withdraw():
            result=api("POST","events",event(sid,"VIRTUAL_WITHDRAWAL_REQUESTED","SIDE_WITHDRAWAL"))
            outcomes[result["interaction"]["resultStatus"]] += 1
            return result["interaction"]
        withdraw()
        for task in content["workTasks"]:
            offered=api("GET",path+"work-tasks")
            assert any(t["id"]==task["id"] and "correctResult" not in t for t in offered)
            result=api("POST","events",event(sid,"WORK_TASK_COMPLETED",task["id"],selectedResult=task["correctResult"]))
            assert result["interaction"]["correct"]
            settlement=next(s for s in content["settlements"] if s["taskId"]==task["id"])
            api("POST","events",event(sid,"SETTLEMENT_VIEWED",settlement["id"]))
        balance=withdraw()
        withdraw()
        if ui and sc=="SIDE" and filename=="3_scam_easy.json":
            ledger=api("GET",path+"state")["settlements"]
            assert [task["reward"] for task in content["workTasks"]]==[1000,1500]
            assert len(ledger)==2 and all(r["settlementStatus"]=="BLOCKED" and r["paidAmount"]==0 for r in ledger)
            assert balance["availableAmount"]==0 and balance["resultStatus"]=="MINIMUM_NOT_MET"
            print("SocialCheck EASY: correct rewards 1000/1500, BLOCKED, paid 0, available 0, MINIMUM_NOT_MET",flush=True)
    state=api("GET",path+"state")
    if difficulty=="HARD":
        assert "comparison" not in state and "guide" not in state and not state["usedHints"]
    revealed={m["id"] for m in state["messages"]}
    assert revealed=={m["id"] for m in content["messages"]}, filename
    rules=case["evaluationRules"]
    for check in rules["investigationChecks"]:
        targets=check["targets"]
        # Exercise all equivalent official paths over separate cases.
        target=targets[(int(filename[0])+["EASY","MEDIUM","HARD"].index(difficulty))%len(targets)]
        for _ in range(2):
            api("POST","events",event(sid,target["eventName"],target["targetId"]))
    if ui:
        verify_ui_materials(api,sid,path,content,difficulty)
    action=max(rules["responseScores"],key=rules["responseScores"].get)
    decision=dict(judgment=case["caseType"],responseAction=action,reason="공식 자료와 안내를 대조했습니다.")
    responses=parallel(lambda _:api("POST",path+"decision",decision,None),range(2))
    assert sorted(code for code,_ in responses)==[201,409]
    reply=next(value for code,value in responses if code==201)
    assert reply["score"]==100 and reply["investigationScore"]==40
    result=api("GET",path+"result")
    ev=result["evaluation"]
    assert ev["evaluationVersion"]=="2.0" and ev["contentVersion"]=="2.0" and not ev["missedChecks"]
    if ui: assert ev["contentRevision"]=="2.0.1"
    assert ev["hintCount"]==(2 if difficulty=="MEDIUM" else 0)
    assert ev["keyEvidence"] and all(x["matched"] for x in ev["completedChecks"])
    first,second=parallel(lambda _:api("POST",path+"feedback"),range(2))
    assert first==second and first["feedbackSource"]=="FALLBACK"
    assert api("GET",path+"result")["feedback"]["feedbackId"]==first["feedbackId"]
    return sid


def verify_revision(old, new):
    assert {k:v for k,v in old.items() if k!="content"}=={k:v for k,v in new.items() if k!="content"}
    a,b=old["content"],new["content"]
    edited={"contentRevision","introduction","website","messages","computerPages","initialState","comparisonTopics"}
    assert {k:v for k,v in a.items() if k not in edited}=={k:v for k,v in b.items() if k not in edited}
    assert b["contentVersion"]=="2.0" and b["contentRevision"]=="2.0.1"
    assert {k:v for k,v in a["initialState"].items() if k!="unlockedPageIds"}=={k:v for k,v in b["initialState"].items() if k!="unlockedPageIds"}
    assert len(a["messages"])==len(b["messages"])
    for original, item in zip(a["messages"],b["messages"]):
        assert {k:item[k] for k in original if k!="textVariants"}=={k:v for k,v in original.items() if k!="textVariants"}
        assert item["title"] and item["senderDisplayName"] and not any(x in item["senderDisplayName"] for x in ("정상","사칭","사기"))
        assert len(set(item["textVariants"]))==len(set(original["textVariants"]))
        if "_INFO_" in item["id"]:
            assert all("?" not in v and "\n" not in v for v in item["textVariants"])
        else:
            assert item["textVariants"]==original["textVariants"]
    pages={p["id"]:p for p in b["computerPages"]}
    for page in a["computerPages"]:
        assert all(pages[page["id"]][k]==v for k,v in page.items() if k!="menuId")
    added=set(pages)-{p["id"] for p in a["computerPages"]}
    assert set(b["initialState"]["unlockedPageIds"])==set(a["initialState"]["unlockedPageIds"])|added

def verify_ui_materials(api,sid,path,content,difficulty):
    topic=content["comparisonTopics"][0]
    messages={m["id"]:m for m in content["messages"]}
    pages={p["id"]:p for p in content["computerPages"]}
    types={"OFFICIAL":"OFFICIAL_INFO_VIEWED","FAQ":"FAQ_VIEWED","NOTICE":"NOTICE_VIEWED","DETAIL":"DETAIL_VIEWED","GENERAL":"COMPUTER_PAGE_VIEWED"}
    def open_item(item):
        kind="MESSAGE_VIEWED" if item in messages else types[pages[item]["pageType"]]
        return api("POST","events",event(sid,kind,item))["interaction"]
    opened={}
    for item in [*topic["senderIds"],*topic["officialIds"]]:
        opened[item]=open_item(item)
    state=api("GET",path+"state")
    if difficulty=="HARD":
        assert "comparisonGroups" not in state
    else:
        group,=state["comparisonGroups"]
        assert group["title"]==topic["title"]
        for side in ("sender","official"):
            assert {x["id"] for x in group[side]}==set(topic[side+"Ids"])
            for x in group[side]:
                raw=opened[x["id"]]
                assert x["text"]==raw.get("body",raw.get("text")) and x["title"]==raw["title"]
                assert x["sourceLabel"] and "matched" not in x
    listings=api("GET",path+"computer-pages")
    for page in listings:
        if page["menuId"] in ("home","faq","notice"):
            assert open_item(page["id"])["body"]==pages[page["id"]]["body"]
    for contact in api("GET",path+"phone-inquiries"):
        opened_contact=api("POST","events",event(sid,"PHONE_CALL_STARTED",contact["contactActorId"]))["interaction"]
        assert "role" not in opened_contact and "사칭" not in opened_contact["displayName"]
        for inquiry in contact["inquiries"]:
            answer=api("POST","events",event(sid,"PHONE_INQUIRY_SELECTED",inquiry["id"]))["interaction"]
            assert answer["answer"]

def main():
    ui = "--ui-content" in sys.argv
    root=Path("backend/src/main/resources/seed") / ("v2-ui" if ui else "v2")
    files=sorted(p for s in ("job","side") for p in (root/s).glob("*.json"))
    assert len(files)==36 and all(len(list((root/sc).glob("*.json")))==18 for sc in ("job","side"))
    outcomes=Counter()
    with isolated(catalog=True, revision="2.0.1" if ui else "2.0") as (sql, port, dbport):
        api,peer=Client(port),Client(port)
        api("GET","users/me/stats",status=401)
        api("POST","auth/register",{},403)
        reg=api.signup()
        peer.signup()
        api("POST","auth/register",reg,409)
        api("POST","auth/register",{**reg,"passwordConfirm":""},400)
        competing={**reg,"loginId":"r"+uuid4().hex[:12]}
        assert sorted(parallel(lambda _:api("POST","auth/register",competing,None)[0],range(2)))==[201,409]
        peer("POST","auth/login",dict(loginId=reg["loginId"],password=""),401)
        assert peer("GET","users/me/stats")["completedPlays"]==0
        assert peer("GET","users/me/history")==peer("GET","users/me/progress")==[]
        api("POST","sessions/start",dict(scenarioId="JOB"),400)
        api("POST","sessions/start",dict(scenarioId="SIDE",difficulty="UNKNOWN"),400)
        sample_assignments(api,sql)
        for file in files:
            case=json.loads(file.read_text(encoding="utf-8"))
            if ui:
                original=Path("backend/src/main/resources/seed/v2")/file.relative_to(root)
                verify_revision(json.loads(original.read_text(encoding="utf-8")),case)
            play(api,peer,sql,case,file.name,outcomes)
            print("PASS",file.relative_to(root),flush=True)
        stats=api("GET","users/me/stats")
        assert stats["completedPlays"]==len(files) and stats["averageScore"]==stats["bestScore"]==100
        assert stats["accuracyPercent"]==100 and len(api("GET","users/me/history?size=1"))==1
        assert all(r["scenarioId"]=="JOB" for r in api("GET","users/me/history?scenarioId=JOB"))
        assert len(api("GET","users/me/progress"))==len(files)
        assert all(r["scoreChange"] in (None,0) for r in api("GET","users/me/progress"))
        assert len(stats["byScenarioDifficulty"])==6 and stats["hintCount"]==24
        partial_play_and_history(api,peer,sql)
        if ui:
            sid=peer("POST","sessions/start",dict(scenarioId="SIDE",difficulty="EASY"),201)["sessionId"]
            reply=peer("POST",f"sessions/{sid}/decision",dict(judgment="NORMAL",responseAction="VERIFY_OFFICIAL",reason="추가 확인"),201)
            feedback=peer("POST",f"sessions/{sid}/feedback")
            assert reply["investigationScore"]==0 and 0<reply["responseScore"]<30
            assert any("공식 경로로 다시 확인하는 대응을 선택" in x for x in feedback["strengths"])
            assert not any("확인한 조사 항목" in x for x in feedback["strengths"])
        assert set(outcomes)=={"AVAILABLE","MINIMUM_NOT_MET","DEPOSIT_REQUIRED"},outcomes
        sql("UPDATE scenario_case SET is_active=false")
        api("POST","sessions/start",dict(scenarioId="JOB",difficulty="EASY"),409)
        cookie=api.cookie
        api("POST","auth/logout",status=204)
        api.cookie=cookie
        api("GET","auth/me",status=401)
        api.token()
        bad=dict(loginId=reg["loginId"],password=uuid4().hex)
        attempts=[]
        for _ in range(25):
            attempts.append(api("POST","auth/login",bad,None)[0])
            if attempts[-1]==429:
                break
        assert 401 in attempts and attempts[-1]==429
        if "--expiry" in sys.argv:
            peer("GET","auth/me")
            time.sleep(65)
            peer("GET","auth/me",status=401)
        print("Verified",len(files),"cases; isolated ports",port,dbport,"withdrawals",dict(outcomes),flush=True)

if __name__=="__main__":
    main()
