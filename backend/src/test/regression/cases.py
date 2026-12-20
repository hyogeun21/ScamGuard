"""Case-level reference checks and the public investigation flow."""
from copy import deepcopy
from uuid import uuid4

PAGE = {"GENERAL": "COMPUTER_PAGE_VIEWED", "DETAIL": "DETAIL_VIEWED", "OFFICIAL": "OFFICIAL_INFO_VIEWED"}
GROUPS = {"Message": "messages", "Question": "questions", "Page": "computerPages",
          "Inquiry": "phoneInquiries", "Task": "workTasks"}
EVENTS = {**dict.fromkeys(PAGE.values(), "computerPages"), "MESSAGE_VIEWED": "messages",
          "QUESTION_SELECTED": "questions", "PHONE_INQUIRY_SELECTED": "phoneInquiries",
          "WORK_TASK_COMPLETED": "workTasks", "SETTLEMENT_VIEWED": "settlements", "PHONE_CALL_STARTED": "actors"}
SCORES = {"JOB": {"CONTINUE_OFFICIAL", "VERIFY_OFFICIAL", "STOP_AND_REPORT", "SUBMIT_UNVERIFIED"},
          "SIDE": {"CONTINUE_VERIFIED_WORK", "VERIFY_OFFICIAL", "REFUSE_PERSONAL_DEPOSIT", "STOP_AND_REPORT", "TRANSFER_UNVERIFIED"}}


def eq(actual, expected, name):
    if actual != expected:
        raise AssertionError(f"{name}: expected {expected!r}, got {actual!r}")


def uid():
    return str(uuid4())


def indexed(rows):
    return {r["id"]: r for r in rows}


def validate(j):
    c, rules = j["content"], j["evaluationRules"]
    tables = {k: indexed(v) for k, v in c.items() if isinstance(v, list) and k != "preventionTips"}
    all_ids = [r["id"] for k in tables for r in c[k]]
    eq(len(all_ids), len(set(all_ids)), "unique definition IDs")
    def refs(group, values):
        eq(len(set(values)), len(values), "duplicate references " + group)
        eq(set(values) - set(tables.get(group, {})), set(), "undefined " + group)
    def target(e):
        refs(EVENTS[e["eventName"]], [e["targetId"]])
        if e["eventName"] in PAGE.values():
            eq(PAGE[tables["computerPages"][e["targetId"]]["pageType"]], e["eventName"], "page event type")
    init = c["initialState"]
    refs("steps", [init["currentStepId"]])
    for category, group in GROUPS.items():
        refs(group, init.get("unlocked"+category+"Ids", []))
    for m in c["messages"]:
        refs("actors", [m["senderId"]])
        refs("questions", m["questionIds"])
    for q in c["questions"]:
        refs("actors", [q["responderId"]])
    for i in c["phoneInquiries"]:
        refs("actors", [i["contactActorId"]])
        eq(tables["actors"][i["contactActorId"]]["role"], "OFFICIAL_HR", "callable actor")
    for s in c.get("settlements", []):
        refs("workTasks", [s["taskId"]])
    for e in c["evidence"]:
        refs({"MESSAGE":"messages", "QUESTION":"questions","COMPUTER_PAGE":"computerPages",
              "PHONE_INQUIRY":"phoneInquiries"}[e["sourceType"]], [e["sourceId"]])
    for t in c["triggers"]:
        eq(t["conditionType"], "ACTION_COMPLETED", "trigger condition")
        w, effects = t["when"], t["effects"]
        target(w)
        refs("steps", [w["stepId"]])
        refs("steps", [effects["nextStepId"]])
        for category, group in GROUPS.items():
            refs(group, effects.get("unlock"+category+"Ids", []))
        for s in effects.get("settlementUpdates", []):
            refs("settlements", [s["settlementId"]])
    checks = rules["investigationChecks"]
    for check in checks:
        target(check)
    eq(len(set((r["eventName"],r["targetId"]) for r in checks)), len(checks), "unique scoring checks")
    eq(set(rules["responseScores"]), SCORES[j["scenarioId"]], "response codes")
    eq((rules["judgmentScore"],sum(r["score"] for r in checks),max(rules["responseScores"].values())),
       (30,40,30), "score caps")


class Play:
    def __init__(self, api, sql, j, cid, stats):
        self.api, self.sql, self.j, self.stats = api, sql, j, stats
        self.c = c = j["content"]
        self.rows = {k:indexed(c.get(k, [])) for k in (*GROUPS.values(), "actors")}
        self.side = j["scenarioId"] == "SIDE"
        self.posting = next(iter(c["scenarioData"].values()))
        self.st = deepcopy(c["initialState"])
        self.fired, self.seen, self.correct = set(), set(), {}
        self.ledger = indexed(deepcopy(c.get("settlements", [])))
        self.policy = deepcopy(c.get("withdrawalPolicy", {}))
        self.seq = 0
        import json
        s = json.loads(sql(f"select test_legacy_session('{cid}','{api.login}')"))
        common = {"sessionId","scenarioId","currentStepId","messages"}
        eq(set(s), common | ({"sideJobPosting","unlockedTaskIds","withdrawalPolicy","settlements"}
                             if self.side else {"jobPosting"}), "public session fields")
        self.sid = str(__import__("uuid").UUID(s["sessionId"]))
        self.base = "sessions/" + self.sid + "/"
        eq(sql(f"select case_id from play_session where session_id='{self.sid}'"), cid, "assigned fixture")
        self.check_messages(s["messages"], self.ids("Message"))
        eq(s["currentStepId"],self.st["currentStepId"],"initial step")
        eq(s.get("sideJobPosting" if self.side else "jobPosting"), self.posting, "posting")
        if self.side:
            self.check_side(s)

    def ids(self, category):
        return set(self.st.get("unlocked"+category+"Ids", []))

    def check_messages(self, rows, allowed):
        eq(set(indexed(rows)), set(allowed), "message IDs")
        for row in rows:
            eq(set(row), {"id","senderId","channel","sentAt","text"}, "public message fields")
            m = self.rows["messages"][row["id"]]
            eq(row["text"] in m["textVariants"], True, "message variant")

    def check_side(self, response):
        eq(indexed(response["settlements"]), self.ledger, "settlement balances")
        eq(response["withdrawalPolicy"], self.policy, "withdrawal policy")
        eq(set(response["unlockedTaskIds"]), self.ids("Task"), "task unlocks")

    def snapshot(self):
        sid = self.sid
        return self.sql(f"""select jsonb_build_array(to_jsonb(st),to_jsonb(s),
            (select count(*) from action_event where session_id=s.session_id),
            (select jsonb_agg(to_jsonb(z) order by settlement_id) from session_settlement z where z.session_id=s.session_id),
            (select count(*) from play_evaluation where session_id=s.session_id)) from play_session s
            join play_session_state st using(session_id) where session_id='{sid}'""")

    def menus(self):
        before = self.snapshot()
        import json
        persisted = json.loads(before)[0]
        eq(persisted["current_step_id"],self.st["currentStepId"],"persisted step")
        for cat in GROUPS:
            eq(set(persisted["state_data"].get("unlocked"+cat+"Ids",[])), self.ids(cat),"persisted unlock "+cat)
        eq(set(persisted["state_data"].get("triggeredTriggerIds",[])),self.fired,"persisted triggers")
        choices = []
        for mid in sorted(self.ids("Message")):
            qs = self.api("GET", self.base+"questions?messageId="+mid)
            allowed = set(self.rows["messages"][mid]["questionIds"]) & self.ids("Question")
            eq(set(indexed(qs)),allowed,"linked questions")
            for q in qs:
                i = q["id"]
                eq(q, dict(id=i, prompt=self.rows["questions"][i]["prompt"], used=("QUESTION_SELECTED",i) in self.seen), "question listing")
                choices.append(("QUESTION_SELECTED", i))
        pages = self.api("GET", self.base+"computer-pages")
        eq(set(indexed(pages)),self.ids("Page"),"page list")
        for p in pages:
            eq(p, {**{k:self.rows["computerPages"][p["id"]][k] for k in ("id","title","sourceLabel","pageType")},
                   "menuId":"documents","publishedOn":None},"public page")
            choices.append((PAGE[p["pageType"]],p["id"]))
        contacts = self.api("GET", self.base+"phone-inquiries")
        calls = []
        for contact in contacts:
            actor = contact["contactActorId"]
            eq(set(contact),{"contactActorId","displayName","contactInfo","inquiries"},"public contact")
            eq(contact["displayName"],self.posting["companyName"]+" 공식 문의처","contact label")
            eq(contact["contactInfo"],self.posting.get("officialContact") or None,"contact info")
            choices.append(("PHONE_CALL_STARTED",actor))
            for q in contact["inquiries"]:
                i = q["id"]
                raw = self.rows["phoneInquiries"][i]
                eq(raw["contactActorId"],actor,"inquiry owner")
                eq(q, dict(id=i, questionText=raw["questionText"], used=("PHONE_INQUIRY_SELECTED",i) in self.seen),"public inquiry")
                calls.append(i)
                choices.append(("PHONE_INQUIRY_SELECTED",i))
        eq(sorted(calls),sorted(self.ids("Inquiry")),"unlocked inquiries")
        tasks = self.api("GET",self.base+"work-tasks")
        eq(set(indexed(tasks)),self.ids("Task"),"task list")
        for t in tasks:
            i = t["id"]
            raw = self.rows["workTasks"][i]
            product = "productName" in raw
            keys = ("registeredPrice","registeredQuantity","orderPrice","orderQuantity") if product else ("originalText","submittedText")
            eq(set(t),set("id taskNumber taskType title instructions comparison reward completed".split()), "public task fields")
            eq(t["comparison"],{k:raw[k] for k in keys},"task materials")
            eq((t["taskType"],t["completed"],t["reward"],t["taskNumber"],t["title"]),
               ("PRODUCT" if product else "DOCUMENT",i in self.correct,raw["reward"],raw["taskNumber"],
                raw["productName" if product else "documentTitle"]), "task metadata")
            eq(bool(t["instructions"]),True,"task instructions")
        eq(self.snapshot(),before,"listing must preserve persisted state/events/evaluation")
        return list(dict.fromkeys(choices)), indexed(tasks)

    def body(self, name, target, **extra):
        return dict(eventId=uid(),sessionId=self.sid,eventName=name,targetId=target,elapsedMs=180,**extra)

    def event(self,name,target,**extra):
        b = self.body(name,target,**extra)
        r = self.api("POST","events",b)
        if name == "QUESTION_SELECTED":
            eq(self.api("POST","events",b),r,"same question event replay")
        public = {"eventId","sequenceNo","currentStepId","interaction","unlockedMessageIds","newlyUnlockedMessages"}
        eq(set(r), public | ({"unlockedTaskIds","settlements","withdrawalPolicy"} if self.side else set()), "public event fields")
        self.seq += 1
        eq((r["eventId"],r["sequenceNo"]),(b["eventId"],self.seq),"event sequence")
        old = self.ids("Message")
        a = r["interaction"]
        eq(a["id"], target, "interaction target")
        self.seen.add((name,target))
        if name == "WORK_TASK_COMPLETED":
            raw = self.rows["workTasks"][target]
            ok = raw["correctResult"] == extra["selectedResult"]
            eq((a["selectedResult"],a["completed"],a["correct"]), (extra["selectedResult"],True,ok), "review result")
            self.correct[target] = ok
            self.stats["review "+extra["selectedResult"]+" "+str(ok)] += 1
            self.stats["task "+("PRODUCT" if "productName" in raw else "DOCUMENT")] += 1
        elif name in ("QUESTION_SELECTED","PHONE_INQUIRY_SELECTED"):
            eq(a["answer"] in self.rows[EVENTS[name]][target]["answerVariants"],True,"selected answer")
        elif name in PAGE.values():
            eq(a["body"],self.rows["computerPages"][target]["body"], "page contents")
        elif name == "SETTLEMENT_VIEWED":
            eq(a,self.ledger[target],"settlement detail")
        for t in self.c["triggers"]:
            w, f = t["when"], t["effects"]
            if t["id"] in self.fired or (w["stepId"],w["eventName"],w["targetId"]) != (self.st["currentStepId"],name,target):
                continue
            self.fired.add(t["id"])
            for cat in GROUPS:
                values = self.ids(cat) | set(f.get("unlock"+cat+"Ids", []))
                self.st["unlocked"+cat+"Ids"] = sorted(values)
            for u in f.get("settlementUpdates", []):
                row = self.ledger[u["settlementId"]]
                if "requiredCorrectResult" in u and self.correct.get(row["taskId"]) != u["requiredCorrectResult"]:
                    continue
                if row["settlementStatus"] == "PAID" and u["settlementStatus"] == "BLOCKED":
                    continue
                row.update(settlementStatus=u["settlementStatus"],paidAmount=u["paidAmount"])
            if f.get("withdrawalPolicyUpdate"):
                self.stats["policy updates"] += 1
                self.policy.update(f["withdrawalPolicyUpdate"])
            self.st["currentStepId"] = f["nextStepId"]
        eq(r["currentStepId"],self.st["currentStepId"],"trigger step")
        eq(set(r["unlockedMessageIds"]),self.ids("Message"),"unlocked messages")
        self.check_messages(r["newlyUnlockedMessages"],self.ids("Message")-old)
        if self.side:
            self.check_side(r)
        return b,r

    def withdraw(self):
        minimum = self.policy["minimumAmount"]
        available = sum(self.rows["workTasks"][s["taskId"]]["reward"] for s in self.ledger.values()
                        if s["settlementStatus"]=="AVAILABLE" and self.correct.get(s["taskId"]))
        _, r = self.event("VIRTUAL_WITHDRAWAL_REQUESTED","SIDE_WITHDRAWAL")
        a = r["interaction"]
        expected = "DEPOSIT_REQUIRED" if self.policy["requiresPersonalDeposit"] else "MINIMUM_NOT_MET" if available < minimum else "AVAILABLE"
        eq((a["resultStatus"],a["availableAmount"],a["minimumAmount"],a["withdrawalAvailable"]),
           (expected,available,minimum,expected=="AVAILABLE"), "withdrawal")
        for k in ("depositAmount","processingFee","requiresPersonalDeposit"):
            eq(a[k],self.policy[k],"withdrawal "+k)
        self.stats["withdraw "+expected] += 1
        self.stats["balance "+("<" if available<minimum else "=" if available==minimum else ">")] += 1
        for state in {s["settlementStatus"] for s in self.ledger.values()}:
            self.stats["settlement "+state] += 1

    def full(self,wrong_tasks=()):
        while True:
            choices,tasks = self.menus()
            for name,i in choices:
                if (name,i) not in self.seen:
                    self.event(name,i)
            if self.side:
                self.withdraw()
            todo = [t["when"] for t in self.c["triggers"] if t["id"] not in self.fired and t["when"]["stepId"]==self.st["currentStepId"]]
            if not todo:
                break
            w = todo[0]
            name, target = w["eventName"], w["targetId"]
            if name == "MESSAGE_VIEWED":
                eq(target in self.ids("Message"),True,"reachable trigger message")
                self.event(name,target)
            else:
                eq(target in tasks,True,"reachable trigger task")
                task = tasks[target]
                cmp = task["comparison"]
                same = (cmp["registeredPrice"]==cmp["orderPrice"] and cmp["registeredQuantity"]==cmp["orderQuantity"]) if task["taskType"]=="PRODUCT" else cmp["originalText"]==cmp["submittedText"]
                expected_result = "NORMAL" if same else "ERROR"
                eq(expected_result,self.rows["workTasks"][target]["correctResult"],"materials vs answer")
                selected = ("ERROR" if same else "NORMAL") if target in wrong_tasks else expected_result
                b,r = self.event(name,target,selectedResult=selected)
                eq(self.api("POST","events",b),r,"review replay")
                self.api("POST","events",dict(b,selectedResult="NORMAL" if selected=="ERROR" else "ERROR"),409)
                self.api("POST","events",dict(b,eventId=uid()),409)
        eq(self.fired,set(indexed(self.c["triggers"])),"reachable triggers")
        for mid in sorted(self.ids("Message")):
            if ("MESSAGE_VIEWED",mid) not in self.seen:
                self.event("MESSAGE_VIEWED",mid)
        for s in self.ledger:
            self.event("SETTLEMENT_VIEWED",s)
        self.menus()
        eq(self.ids("Message"),set(self.rows["messages"]),"reachable messages")
        eq(self.ids("Task"),set(self.rows["workTasks"]),"reachable tasks")
        for group,names in (("questions",{"QUESTION_SELECTED"}),("phoneInquiries",{"PHONE_INQUIRY_SELECTED"}),
                            ("computerPages",set(PAGE.values())),("workTasks",{"WORK_TASK_COMPLETED"})):
            eq({i for name,i in self.seen if name in names},set(self.rows[group]),"reachable "+group)
        self.stats["triggers exercised"] += len(self.fired)

