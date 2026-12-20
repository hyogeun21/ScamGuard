"""Session-grain v2 measures. Only grouped rows leave this module."""
import pandas as pd

VERSIONS = ["content_version", "evaluation_version"]
COHORT = ["scenario", "difficulty", "case_type", *VERSIONS]
MATERIALS = ("COMPUTER_PAGE_VIEWED", "DETAIL_VIEWED", "OFFICIAL_INFO_VIEWED", "FAQ_VIEWED", "NOTICE_VIEWED")
SPECIAL_TOOLS = ("INVESTMENT_APP_VIEWED","INVESTMENT_TRANSACTION_VIEWED","INVESTMENT_POLICY_VIEWED",
                 "ATTACHMENT_VIEWED","LODGING_DETAIL_VIEWED","BOOKING_DETAIL_VIEWED","PAYMENT_DETAIL_VIEWED",
                 "BOOKING_POLICY_VIEWED","BOOKING_VERIFICATION_REQUESTED")
INVESTIGATION = ("MESSAGE_VIEWED", *MATERIALS, *SPECIAL_TOOLS, "PHONE_CALL_STARTED", "PHONE_INQUIRY_SELECTED")
RESPONSES = {
    "CONTINUE_OFFICIAL":"공식 절차 진행", "CONTINUE_VERIFIED_WORK":"공식 절차 진행",
    "VERIFY_OFFICIAL":"공식 경로 추가 확인", "REFUSE_PERSONAL_DEPOSIT":"보증금 요구 거부",
    "STOP_AND_REPORT":"진행 중단 및 신고", "SUBMIT_UNVERIFIED":"검증되지 않은 정보 제출",
    "TRANSFER_UNVERIFIED":"검증되지 않은 송금","STOP_USE":"현재 서비스 이용 중단",
    "CONTINUE_CURRENT_SERVICE":"현재 서비스 계속 이용","REFUSE_UNVERIFIED_PAYMENT":"검증되지 않은 납부 거절",
}


def by(frame, keys):
    return frame.groupby(keys, dropna=False, observed=True)


def event_tables(s, events):
    order = events.sort_values(["sid", "sequence_no"])
    actions = order[order.event_name.isin(INVESTIGATION) |
                    (order.scenario.eq("INV") & order.event_name.eq("VIRTUAL_WITHDRAWAL_REQUESTED"))].copy()
    route = ["scenario", "event_name"]
    known = actions.dropna(subset=["target_id"])
    materials = by(actions,route).agg(views=("sid","size"), sessions=("sid","nunique"),
                                       identifiable_views=("target_id","count")).reset_index()
    distinct = by(known.drop_duplicates(["sid","event_name","target_id"]),route).size()
    materials = materials.join(distinct.rename("unique_session_materials"),on=route)
    materials["repeat_identifiable_views"] = materials.identifiable_views - materials.unique_session_materials
    # Only adjacent investigation actions (ignore intermediate non-investigation events).
    actions["next_event"] = by(actions,"sid").event_name.shift(-1)
    transitions = by(actions.dropna(subset=["next_event"]),[*route,"next_event"]).size().reset_index(name="transitions")
    official = by(actions[actions.event_name.isin(MATERIALS)],"sid").size()
    s["material_views"] = s.sid.map(official).fillna(0).astype(int)

    medium = s.difficulty.eq("MEDIUM") & s.content_version.eq("2.0")
    hint_events = order[order.event_name.eq("HINT_USED")]
    valid = hint_events[hint_events.target_id.isin(["HINT_1","HINT_2"])]
    s["hint_count"] = s.sid.map(by(valid,"sid").target_id.nunique()).fillna(0).where(medium)
    invalid = hint_events[~hint_events.target_id.isin(["HINT_1","HINT_2"])]
    s.loc[s.sid.isin(invalid.sid),"hint_count"] = float("nan")
    first = by(valid,"sid").sequence_no.min()
    timed = actions[actions.sid.isin(s.loc[s.hint_count.gt(0),"sid"])].copy()
    timed["period"] = timed.sequence_no.lt(timed.sid.map(first)).map({True:"BEFORE_FIRST",False:"AFTER_FIRST"})
    timing = by(timed,["scenario","period","event_name"]).agg(events=("sid","size"),sessions=("sid","nunique")).reset_index()
    virtual = order[(order.scenario.eq("INV") & order.event_name.eq("VIRTUAL_WITHDRAWAL_REQUESTED")) |
                    (order.scenario.eq("TRAVEL") & order.event_name.eq("BOOKING_VERIFICATION_REQUESTED"))]
    requests = by(virtual,["scenario","event_name"]).agg(requests=("sid","size"),sessions=("sid","nunique")).reset_index()
    # The reader view does not project response.newlyUnlockedMessages.
    requests["sessions_unlocking_followup"] = pd.array([pd.NA]*len(requests),dtype="Int64")
    return {"virtual_requests":requests,"material_views":materials,"investigation_order":transitions,"hint_actions":timing}


def repeat_tables(s):
    keys = ["scenario","difficulty","evaluation_version"]
    done = s[s.status.eq("COMPLETED") & s.score.notna()]
    eligible = done.dropna(subset=["participant","completed_at",*keys]).sort_values(["completed_at","sid"])
    series = by(eligible,["participant",*keys])
    attempt = series.cumcount()+1
    metrics = ["score","valid_correct","investigation_points","response_points","material_views","hint_count"]
    fields = ["case_id", *metrics]
    rows = []
    for basis in ("FIRST","PREVIOUS"):
        if basis=="FIRST":
            # Use the first row, including its missing metrics (GroupBy.first skips nulls).
            baseline = eligible.drop_duplicates(["participant",*keys]).set_index(["participant",*keys])[fields]
            prev = eligible[["participant",*keys]].join(baseline,on=["participant",*keys])
        else:
            prev = series[fields].shift()
        pairs = eligible.loc[attempt.gt(1),keys].copy()
        pairs["attempt"] = attempt
        pairs["case_match"] = eligible.case_id.eq(prev.case_id).map({True:"SAME_CASE",False:"DIFFERENT_CASE"})
        for col in metrics:
            pairs[col] = eligible[col] - prev[col]
        for group,g in by(pairs,[*keys,"attempt","case_match"]):
            row = dict(zip([*keys,"attempt","case_match"],group),baseline=basis,pairs=len(g))
            for col in metrics:
                row[col+"_n"] = g[col].count()
                row[col+"_delta"] = g[col].mean()
            rows.append(row)
    columns = [*keys,"attempt","case_match","baseline","pairs",*[col+suffix for col in metrics for suffix in ("_n","_delta")]]
    counts = pd.DataFrame([dict(completed_evaluations=len(done),linked=int(done.participant.notna().sum()),
                                eligible=len(eligible),followups=int(attempt.gt(1).sum()))])
    return {"repeat_learning":pd.DataFrame(rows,columns=columns), "repeat_coverage":counts}


def learning_tables(s, events, checks, settlements):
    out = event_tables(s,events)
    complete = s.status.eq("COMPLETED")
    s["valid_correct"] = s.is_correct.astype(float).where(complete & s.case_type.isin(["NORMAL","SCAM"])
                                                            & s.judgment.isin(["NORMAL","SCAM"]))
    s["finished_score"] = s.score.where(complete)
    s["finished_investigation"] = s.investigation_points.where(complete & s.score.notna())
    s["finished_response"] = s.response_points.where(complete & s.score.notna())
    s["finished_judgment"] = s.judgment_points.where(complete & s.score.notna())
    s["completed"] = complete
    aggregates = dict(sessions=("sid","size"),completed=("completed","sum"),
                      score_n=("finished_score","count"),score_mean=("finished_score","mean"),
                      decisions=("valid_correct","count"),accuracy=("valid_correct","mean"),
                      investigation_n=("finished_investigation","count"),investigation_mean=("finished_investigation","mean"))
    revision_keys = ["catalog_revision"] if "catalog_revision" in s else []
    out["cohort_results"] = by(s,COHORT+revision_keys+["rule_version"]).agg(**aggregates,
        judgment_n=("finished_judgment","count"),judgment_mean=("finished_judgment","mean"),
        response_n=("finished_response","count"),response_mean=("finished_response","mean")).reset_index()
    out["record_context"] = by(s,["record_generation","account_context",*VERSIONS,"status"]).size().reset_index(name="sessions")
    out["medium_hints"] = by(s[s.hint_count.notna()],["scenario",*VERSIONS,"hint_count"]).agg(**aggregates).reset_index()
    out.update(repeat_tables(s))

    d = s[complete & s.response_action.notna()].copy()
    d["response_type"] = d.response_action.map(RESPONSES).fillna("기타 코드")
    comparable = (d.evaluation_version.notna() & d.evaluation_version.eq(d.rule_version)
                  & d.response_points.eq(d.rule_response_points) & d.best_response.gt(0))
    d["safe"] = d.response_points.eq(d.best_response).astype(float).where(comparable)
    out["safe_responses"] = by(d,[*COHORT,"response_action","response_type"]).agg(
        selected=("sid","size"),known=("safe","count"),highest=("safe",lambda x:x.sum(min_count=1)),
        highest_rate=("safe","mean")).reset_index()
    out["safe_response_rates"] = by(d,COHORT).agg(selected=("sid","size"),known=("safe","count"),
        highest=("safe",lambda x:x.sum(min_count=1)),highest_rate=("safe","mean")).reset_index()

    side = s[s.scenario.eq("SIDE")].copy()
    side["did_work"] = side.sid.isin(events.loc[events.event_name.eq("WORK_TASK_COMPLETED"),"sid"])
    policy = checks[checks.scenario.eq("SIDE") & checks.event_name.eq("GOAL") & checks.target.eq("policy")]
    side["policy_met"] = side.sid.map(policy.set_index("sid").completed).map({True:1.,False:0.})
    side["deposit_request"] = side.sid.isin(events.loc[events.withdrawal.eq("DEPOSIT_REQUIRED"),"sid"])
    side = side.merge(d[["sid","safe"]],on="sid",how="left",validate="one_to_one")
    side["refused"] = side.response_action.eq("REFUSE_PERSONAL_DEPOSIT").astype(float).where(
        side.completed & side.response_action.notna() & side.deposit_request)
    out["side_prevention"] = by(side,[*COHORT,"status","did_work","deposit_request"]).agg(
        sessions=("sid","size"),policy_known=("policy_met","count"),policy_rate=("policy_met","mean"),
        refusal_known=("refused","count"),refusal_rate=("refused","mean"),safe_known=("safe","count"),safe_rate=("safe","mean")).reset_index()
    paid = settlements.loc[settlements.sid.isin(side.sid)].copy()
    amounts = pd.to_numeric(paid.get("paid_amount",pd.Series(index=paid.index,dtype=float)))
    out["virtual_rewards"] = pd.DataFrame([dict(settlements=len(paid),amount_known=amounts.count(),
                                                known_virtual_total=amounts.sum(min_count=1))])
    return out
