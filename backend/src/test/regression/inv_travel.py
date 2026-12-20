"""Validate authored cases and exercise the real HTTP API on a disposable cluster."""
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path
import sys
from uuid import UUID

from authenticated_client import Client
from isolated import isolated
from v2 import event, parallel

ROOT = Path("backend/src/main/resources/seed/v2-ui")
SCENARIOS = ("INV", "TRAVEL")


def catalog():
    rows = []
    capabilities = Counter()
    for scenario in SCENARIOS:
        entries = {}
        for path in sorted((ROOT/scenario.lower()).glob("*.json")):
            case = json.loads(path.read_text(encoding="utf-8"))
            company, kind, level = path.stem.upper().split("_")
            content, rules = case["content"], case["evaluationRules"]
            assert (scenario, kind, level) == (case["scenarioId"], case["caseType"], case["difficulty"])
            assert content["contentRevision"] == "2.0.1" and content["contentVersion"] == rules["version"] == "2.0"
            assert len(content["phoneInquiries"]) == 2 and sum(p["pageType"] == "FAQ" for p in content["computerPages"]) == 3
            groups = rules["investigationChecks"]
            assert len(groups) == 2 and len({g["id"] for g in groups}) == 2
            assert all(g["score"] == 20 and g["mode"] == "ANY" and g["targets"] for g in groups)
            assert rules["judgmentScore"] == max(rules["responseScores"].values()) == 30
            assert set(content["responseActionCodes"]) == set(rules["responseScores"])
            state = content["initialState"]
            messages = {m["id"] for m in content["messages"]}
            assert len(messages) == len(content["messages"])
            assert all(m["textVariants"] and all(m["textVariants"]) for m in content["messages"])
            unlocked = set(state["unlockedMessageIds"])
            for trigger in content["triggers"]:
                assert trigger["when"]["stepId"] == state["currentStepId"]
                new = set(trigger["effects"]["unlockMessageIds"])
                assert new and not unlocked.intersection(new)
                unlocked |= new
            assert messages == unlocked
            assert len({item["id"] for item in content["computerPages"]})==len(content["computerPages"])
            pages={item["id"]:item for item in content["computerPages"]}
            assert set(state["unlockedPageIds"]).issubset(pages)
            inquiries={item["id"] for item in content["phoneInquiries"]}
            assert set(state["unlockedInquiryIds"]).issubset(inquiries)
            actors={item["id"] for item in content["actors"]}
            assert all(m["senderId"] in actors for m in content["messages"])
            assert all(q["contactActorId"] in actors and all(q["answerVariants"]) for q in content["phoneInquiries"])
            tools={n["id"] for name in ("investmentApp","investmentWithdrawalPolicy","bookingPolicy","bookingDetails","paymentDetails")
                   if (n:=content.get(name))}
            attachments={a["id"] for a in content.get("attachments",[])}
            reachable=messages|set(pages)|inquiries|tools|attachments
            assert all(e["sourceId"] in reachable for e in content["evidence"])
            assert all(set(t["senderIds"]+t["officialIds"]).issubset(reachable) for t in content["comparisonTopics"])
            assert all(t["targetId"] in reachable for goal in groups for t in goal["targets"])
            assert all(set(m.get("attachmentIds",[])).issubset(attachments) for m in content["messages"])
            if scenario == "INV":
                app = content.get("investmentApp")
                rule = content.get("investmentWithdrawalRules")
                entries[company,level,kind] = (bool(app),bool(rule),content["responseActionCodes"])
                if app:
                    assert app["balanceHistory"][-1]["balance"] == app["displayedBalance"]
                    assert app["displayedBalance"]-app["principalAmount"] == app["displayedProfit"]
                    assert abs(100*app["displayedProfit"]/app["principalAmount"]-app["displayedReturnRate"]) < 0.011
                    capabilities["apps"] += 1
                if rule: capabilities[rule["resultStatus"]] += 1
            else:
                booking, payment = content["bookingDetails"], content["paymentDetails"]
                status = content["bookingVerificationRules"]["resultStatus"]
                assert bool(booking) == bool(payment) == (status == "FOUND")
                if payment:
                    assert booking["roomAmount"]+booking["additionalAmount"] == booking["totalAmount"] == payment["totalAmount"]
                    assert 0 <= payment["refundedAmount"] <= payment["paidAmount"]
                else: assert not state["unlockedBookingIds"] and not state["unlockedPaymentIds"]
                capabilities[status] += 1
            key = f"ScamGuard/2.0.1/{scenario}/{path.name}".encode()
            uid = UUID(bytes=hashlib.md5(key).digest(),version=3)
            rows.append((path,case,uid))
        for (company,level,kind),caps in entries.items():
            assert caps == entries[company,level,"NORMAL"]
    for sc in SCENARIOS:
        distribution=Counter((p.stem.split("_")[0],case["caseType"],case["difficulty"]) for p,case,_ in rows if case["scenarioId"]==sc)
        assert len(distribution)==18 and set(distribution.values())=={1}
    assert sum(capabilities[k] for k in ("AVAILABLE","PENDING","RESTRICTED","ADDITIONAL_PAYMENT_REQUIRED"))==8
    assert len(rows) == len({uid for _,_,uid in rows}) == 36
    assert capabilities["apps"] == 12 and capabilities["FOUND"] == 17 and capabilities["NOT_FOUND"] == 1
    assert all(capabilities[k] for k in ("AVAILABLE","PENDING","RESTRICTED","ADDITIONAL_PAYMENT_REQUIRED"))
    return rows


def verify_http(api, peer, query, case, uid):
    sc, level = case["scenarioId"], case["difficulty"]
    c = case["content"]
    query(f"UPDATE scenario_case SET is_active=(case_id='{uid}') WHERE scenario_id='{sc}'")
    start = api("POST","sessions/start",dict(scenarioId=sc,difficulty=level),201)
    sid = start["sessionId"]
    path = "sessions/"+sid+"/"
    def state(): return api("GET",path+"state")
    def send(name,target): return api("POST","events",event(sid,name,target))
    def tools(): return {i["eventName"]:i["targetId"] for i in state()["tools"]}
    assert query(f"SELECT case_id FROM play_session WHERE session_id='{sid}'") == str(uid)
    peer("GET",path+"state",status=403)
    api("POST","events",event(sid,"ATTACHMENT_VIEWED" if sc=="INV" else "INVESTMENT_APP_VIEWED","invalid"),400)
    api("POST","events",event(sid,"VIRTUAL_WITHDRAWAL_REQUESTED","SIDE_WITHDRAWAL"),400)
    if level == "HARD": api("POST","events",event(sid,"HINT_USED","HINT_1"),409)
    before = state()
    assert set(before["responseActionCodes"]) == set(case["evaluationRules"]["responseScores"])
    denied = {"caseType","evaluationRules","triggers","evidence","resultStatus","participantIds","textVariants","preventionTips"}
    assert not any('"'+k+'"' in json.dumps(before) for k in denied)
    assert not before["openedToolDetails"] and not before.get("comparisonGroups")
    for m in before["messages"]: assert not m["read"]
    for t in c["triggers"]:
        for locked in t["effects"]["unlockMessageIds"]:
            assert locked not in json.dumps(before)
            api("POST","events",event(sid,"MESSAGE_VIEWED",locked),409)
    if level == "MEDIUM":
        api("POST","events",event(sid,"HINT_USED","HINT_2"),409)
        for h in ("HINT_1","HINT_2"):
            payload = event(sid,"HINT_USED",h)
            assert api("POST","events",payload) == api("POST","events",payload)
            if h=="HINT_1":
                send("HINT_USED",h)
                assert state()["remainingHints"]==1 and "comparison" not in state()
        assert state()["remainingHints"] == 0
    if level == "HARD": assert "guide" not in before and "comparison" not in before
    inquiries = api("GET",path+"phone-inquiries")
    assert len(inquiries) == 1 and len(inquiries[0]["inquiries"]) == 2
    # Full score via initially available evidence before any virtual operation.
    for goal in case["evaluationRules"]["investigationChecks"]:
        target = goal["targets"][0]
        send(target["eventName"],target["targetId"])
    if level != "HARD": assert state()["comparisonGroups"]
    send("PHONE_CALL_STARTED",inquiries[0]["contactActorId"])
    phone = inquiries[0]["inquiries"][0]
    if not phone["used"] and not next(q for q in api("GET",path+"phone-inquiries")[0]["inquiries"] if q["id"]==phone["id"])["used"]:
        send("PHONE_INQUIRY_SELECTED",phone["id"])
    visited=set()
    while True:
        remaining=[t for t in state()["tools"] if t["targetId"] not in visited]
        if not remaining: break
        for t in remaining:
            name, target = t["eventName"], t["targetId"]
            payload=event(sid,name,target)
            if name.endswith("REQUESTED"):
                replies=parallel(lambda _:api("POST","events",payload), range(2))
                assert replies[0] == replies[1]
                expected=c["investmentWithdrawalRules" if sc=="INV" else "bookingVerificationRules"]["resultStatus"]
                assert replies[0]["interaction"]["resultStatus"] == expected
            else: send(name,target)
            visited.add(target)
    after=state()
    for trigger in c["triggers"]:
        for mid in trigger["effects"]["unlockMessageIds"]:
            followup=next(m for m in after["messages"] if m["id"]==mid)
            assert not followup["read"] and send("MESSAGE_VIEWED",mid)["interaction"]["text"]==followup["text"]
    assert set(after["openedToolDetails"]) == visited
    assert {m["id"] for m in after["messages"]} == {m["id"] for m in c["messages"]}
    assert query(f"SELECT jsonb_array_length(coalesce(state_data->'triggeredTriggerIds','[]')) FROM play_session_state WHERE session_id='{sid}'") == str(len(c["triggers"]))
    codes=case["evaluationRules"]["responseScores"]
    reply=api("POST",path+"decision",dict(judgment=case["caseType"],responseAction=max(codes,key=codes.get),reason="공식 기록과 받은 자료를 대조했습니다."),201)
    assert (reply["score"],reply["investigationScore"]) == (100,40)
    assert api("POST",path+"feedback")["feedbackSource"] == "FALLBACK"
    evaluation=api("GET",path+"result")["evaluation"]
    assert evaluation["contentRevision"] == "2.0.1" and all(isinstance(e["viewed"],bool) for e in evaluation["keyEvidence"])
    alternate=peer("POST","sessions/start",dict(scenarioId=sc,difficulty=level),201)["sessionId"]
    for goal in case["evaluationRules"]["investigationChecks"]:
        target=next(t for t in reversed(goal["targets"]) if t["eventName"]!="MESSAGE_VIEWED" or
                    t["targetId"] in c["initialState"]["unlockedMessageIds"])
        payload=event(alternate,target["eventName"],target["targetId"])
        assert peer("POST","events",payload)==peer("POST","events",payload)
    alt=peer("POST",f"sessions/{alternate}/decision",dict(judgment=case["caseType"],responseAction=max(codes,key=codes.get),
             reason="대체 조사 경로를 확인했습니다."),201)
    assert alt["investigationScore"]==40 and alt["score"]==100
    assert query(f"""SELECT count(*) FROM action_event WHERE session_id='{alternate}'
                 AND event_name IN ('VIRTUAL_WITHDRAWAL_REQUESTED','BOOKING_VERIFICATION_REQUESTED')""")=="0"
    # Replay this assigned case without opening anything or issuing the optional request.
    other=peer("POST","sessions/start",dict(scenarioId=sc,difficulty=level),201)["sessionId"]
    lowest=min(codes,key=codes.get)
    poor=peer("POST",f"sessions/{other}/decision",dict(judgment="SCAM" if case["caseType"]=="NORMAL" else "NORMAL",
               responseAction=lowest,reason="자료 미열람 경로"),201)
    assert poor["investigationScore"]==poor["judgmentScore"]==0 and poor["score"]==codes[lowest]
    assert all(not e["viewed"] for e in peer("GET",f"sessions/{other}/result")["evaluation"]["keyEvidence"])


def main():
    cases=catalog()
    if "--manifest" in sys.argv:
        with Path("reports/inv-travel-catalog-v2.csv").open("w",encoding="utf-8-sig",newline="") as file:
            w=csv.writer(file)
            w.writerow(["file","company","difficulty","caseType","contentRevision","case_id","sha256","static_validation"])
            for p,c,uid in cases:
                w.writerow([p.as_posix(),c["content"]["website"]["companyName"],c["difficulty"],c["caseType"],"2.0.1",uid,hashlib.sha256(p.read_bytes()).hexdigest(),"PASS"])
        print("Validated 36 cases")
        return
    with isolated(catalog=True,revision="2.0.1",extended=True) as (query,http,port):
        api,peer=Client(http),Client(http)
        api.signup()
        peer.signup()
        for sc in SCENARIOS: api("POST","sessions/start",dict(scenarioId=sc,difficulty="EASY"),400)
        query("UPDATE scenario SET is_active=true WHERE scenario_id IN ('INV','TRAVEL')")
        assert len([r for r in api("GET","scenarios") if r["isActive"]])==4
        groups=query("""SELECT scenario_id,difficulty,count(*) FROM scenario_case JOIN scenario USING(scenario_id)
                     WHERE scenario.is_active AND scenario_case.is_active AND content->>'contentRevision'='2.0.1'
                     GROUP BY 1,2""").splitlines()
        assert len(groups)==12 and all(row.endswith("|6") for row in groups)
        # Draw from the complete pool before deterministic case isolation.
        for sc in SCENARIOS:
            for level in ("EASY","MEDIUM","HARD"):
                for _ in range(2):
                    sid=api("POST","sessions/start",dict(scenarioId=sc,difficulty=level),201)["sessionId"]
                    assert query(f"""SELECT count(*) FROM play_session JOIN scenario_case c USING(case_id) WHERE session_id='{sid}'
                              AND scenario_id='{sc}' AND difficulty='{level}' AND c.is_active AND content->>'contentRevision'='2.0.1'""")=="1"
                    api("POST",f"sessions/{sid}/abandon")
        for p,case,uid in cases:
            verify_http(api,peer,query,case,uid)
            print(case["scenarioId"],p.stem,"PASS",flush=True)
        assert len(api("GET","users/me/history?size=100"))==36
        assert len(api("GET","users/me/stats")["byScenarioDifficulty"])==6
        assert len(api("GET","users/me/progress"))==36
        # PENDING is a fixture result, never part of the authored catalog.
        _,travel,uid=cases[-1]
        query(f"""UPDATE scenario_case SET content=jsonb_set(content,'{{bookingVerificationRules}}',
              '{{"targetId":"TRAVEL_BOOKING_CHECK","resultStatus":"PENDING","resultMessage":"조회 대기","bookingId":null}}')
              WHERE case_id='{uid}'""")
        sid=api("POST","sessions/start",dict(scenarioId="TRAVEL",difficulty=travel["difficulty"]),201)["sessionId"]
        query("UPDATE scenario SET is_active=false WHERE scenario_id='TRAVEL'")
        api("POST","sessions/start",dict(scenarioId="TRAVEL",difficulty=travel["difficulty"]),400)
        assert api("GET",f"sessions/{sid}/state")["tools"]
        assert api("POST","events",event(sid,"BOOKING_VERIFICATION_REQUESTED","TRAVEL_BOOKING_CHECK"))["interaction"]["resultStatus"]=="PENDING"
        print("Verified 36 full HTTP sessions and private history",port,flush=True)


if __name__=="__main__":
    main()
