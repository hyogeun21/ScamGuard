"""Exercise all 72 current cases in Chrome using the sibling disposable database fixture."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
from uuid import UUID

frontend = Path(__file__).resolve().parents[1]
backend = Path(os.environ.get("SCAMGUARD_BACKEND_ROOT", frontend.parent.parent / "ScamGuard")).resolve()
os.chdir(backend)
sys.path[:0] = [str(backend / "backend/src/test/regression"), str(backend / "data")]
from psycopg.types.json import Jsonb
from authenticated_client import Client
import db_roles as roles
from inv_travel import catalog
from isolated import isolated
from ui_reader import install_both_revisions

cases = catalog()
credentials = {role: secrets.token_urlsafe(32) for role in (roles.APP, roles.READER)}

def setup(port, password, directory):
    runtime = install_both_revisions(port, password, directory, credentials)
    with roles.connect(port, roles.ADMIN, password) as admin:
        for _, case, uid in cases:
            admin.execute("""INSERT INTO scenario_case(case_id,scenario_id,case_type,difficulty,content,evaluation_rules)
                VALUES(%s,%s,%s,%s,%s,%s)""", (uid, case["scenarioId"], case["caseType"], case["difficulty"],
                Jsonb(case["content"]), Jsonb(case["evaluationRules"])))
    return runtime

os.environ["SCAMGUARD_CORS_ORIGINS"] = "http://127.0.0.1:4189"
with isolated(catalog=True, revision="2.0.1", extended=True, runtime_setup=setup) as (sql, http, pg):
    if pg == 5432 or sql("SELECT current_database()") != "scamguard_migration_test":
        raise RuntimeError("Expected disposable database")
    active_cases = list(cases)
    for scenario in ("job", "side"):
        for path in sorted((Path("backend/src/main/resources/seed/v2-ui") / scenario).glob("*.json")):
            case = json.loads(path.read_text(encoding="utf8"))
            key = f"ScamGuard/2.0.1/{case['scenarioId']}/{path.name}".encode()
            active_cases.append((path, case, UUID(bytes=hashlib.md5(key).digest(), version=3)))
    assert len(active_cases) == 72
    sql("UPDATE scenario SET is_active=true WHERE scenario_id IN ('INV','TRAVEL')")
    api = Client(http)
    account = api.signup()
    fixtures = []
    for path, case, uid in active_cases:
        sc = case["scenarioId"]
        sql(f"UPDATE scenario_case SET is_active=(case_id='{uid}') WHERE scenario_id='{sc}'")
        game = api("POST","sessions/start",dict(scenarioId=sc,difficulty=case["difficulty"]),201)
        tools = game.get("tools", [])
        message = next((m for m in game["messages"] if m.get("attachmentIds")), {})
        attachment = next((t["title"] for t in tools if t["targetId"] in message.get("attachmentIds", [])), None)
        first_tool = next((t["title"] for t in tools if t["eventName"] in
                          ("INVESTMENT_APP_VIEWED","BOOKING_VERIFICATION_REQUESTED")), None)
        transactions = case["content"].get("investmentApp", {}).get("transactions", [])
        fixtures.append(dict(sid=game["sessionId"],sc=sc,name=sc+"-"+path.stem,judgment=case["caseType"],
                        company=game["website"]["companyName"],tools=tools,tool=first_tool,
                        transaction=transactions[0]["productName"] if transactions else None,
                        messageTitle=message.get("title"),attachment=attachment))
    sql("UPDATE scenario_case SET is_active=true WHERE content->>'contentRevision'='2.0.1'")
    directory = frontend / "screenshots/final-ui-refinement-v2/after"
    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        fixture_file = Path(tmp) / "cases.json"
        fixture_file.write_text(json.dumps(fixtures),encoding="utf8")
        env = dict(os.environ, SCAMGUARD_ISOLATED_HTTP=f"http://127.0.0.1:{http}",
            SCAMGUARD_CATALOG_PORT="4189", SCAMGUARD_CASE_FIXTURES=str(fixture_file),
            SCAMGUARD_FIXTURE_LOGIN=account["loginId"], SCAMGUARD_FIXTURE_PASSWORD=account["password"],
            SCAMGUARD_UI_CAPTURES=str(directory), SCAMGUARD_LEGACY_FIXTURE="0")
        subprocess.run(["npm.cmd", "run", "test:ui", "--", "--max-failures=1", *sys.argv[1:]], cwd=frontend,env=env,check=True)
