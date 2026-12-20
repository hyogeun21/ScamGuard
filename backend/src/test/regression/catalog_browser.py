"""Drive the adjacent Chrome suite with preassigned sessions on the isolated app role."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile

from psycopg.types.json import Jsonb
from authenticated_client import Client
import db_roles as roles
from inv_travel import catalog
from isolated import isolated
from ui_reader import install_both_revisions
from src.analysis import analysis

frontend = Path("../ScamGuard-frontend/frontend").resolve()
cases = catalog()
credentials = {role:secrets.token_urlsafe(40) for role in (roles.APP,roles.READER)}

def setup(port,password,data):
    runtime = install_both_revisions(port,password,data,credentials)
    with roles.connect(port,roles.ADMIN,password) as admin:
        for _,case,uid in cases:
            admin.execute("""INSERT INTO scenario_case(case_id,scenario_id,case_type,difficulty,content,evaluation_rules)
                          VALUES(%s,%s,%s,%s,%s,%s)""",(uid,case["scenarioId"],case["caseType"],case["difficulty"],
                          Jsonb(case["content"]),Jsonb(case["evaluationRules"])))
    return runtime

os.environ["SCAMGUARD_CORS_ORIGINS"]="http://127.0.0.1:4188"
with isolated(catalog=True, revision="2.0.1",extended=True,runtime_setup=setup) as (sql,http,pg):
    assert pg != 5432 and sql("SELECT current_database()")=="scamguard_migration_test"
    assert int(sql("SELECT count(*) FROM pg_stat_activity WHERE usename='scamguard_app'")) > 0
    sql("UPDATE scenario SET is_active=true WHERE scenario_id IN ('INV','TRAVEL')")
    api=Client(http)
    account=api.signup()
    fixtures=[]
    for path,c,uid in cases:
        sc,level=c["scenarioId"],c["difficulty"]
        sql(f"UPDATE scenario_case SET is_active=(case_id='{uid}') WHERE scenario_id='{sc}'")
        session=api("POST","sessions/start",dict(scenarioId=sc,difficulty=level),201)
        tool=next((t["title"] for t in session["tools"] if t["eventName"] in
                  ("INVESTMENT_APP_VIEWED","BOOKING_VERIFICATION_REQUESTED")),None)
        message=next((m for m in session["messages"] if m.get("attachmentIds")),None)
        attachment=next((t["title"] for t in session["tools"] if message and t["targetId"] in message["attachmentIds"]),None)
        app=c["content"].get("investmentApp",{})
        transactions=app.get("transactions",[])
        fixtures.append(dict(messageTitle=message["title"] if message else None,attachment=attachment,
                             transaction=transactions[0]["productName"] if transactions else None,tools=session["tools"],
                             name=sc+"-"+path.stem,sid=session["sessionId"],sc=sc,level=level,
                             company=c["content"]["website"]["companyName"],tool=tool,judgment=c["caseType"]))
    sql("UPDATE scenario_case SET is_active=true WHERE scenario_id IN ('INV','TRAVEL')")
    output=Path("reports/inv-travel-verification").resolve()
    output.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/"sessions.json"
        path.write_text(json.dumps(fixtures),encoding="utf8")
        env=dict(os.environ,SCAMGUARD_ISOLATED_HTTP=f"http://127.0.0.1:{http}",SCAMGUARD_CASE_FIXTURES=str(path),
                 SCAMGUARD_FIXTURE_LOGIN=account["loginId"],SCAMGUARD_FIXTURE_PASSWORD=account["password"],
                 SCAMGUARD_UI_CAPTURES=str(output))
        subprocess.run(["npm.cmd","run","test:ui","--","--max-failures=1"],cwd=frontend,env=env,check=True)
    with roles.connect(pg,roles.READER,credentials[roles.READER]) as reader:
        tables=analysis(roles.extract(reader))
        assert tables["scores"].iloc[0].n==36
        totals=tables["catalog_revisions"].groupby("catalog_revision").cases.sum().to_dict()
        assert totals=={"2.0":36,"2.0.1":72}
        assert tables["cohort_results"].completed.sum()==36
        assert tables["virtual_requests"].sessions_unlocking_followup.isna().all()
        for key in ("scores","cohort_results","material_views","behavior","case_inventory","seed_comparison","catalog_revisions","virtual_requests","decisions"):
            tables[key].to_csv(output/(key+".csv"),index=False)
    print("36 browser sessions evaluated; isolated reader aggregates verified.")
