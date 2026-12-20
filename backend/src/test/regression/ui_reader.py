"""Run from the repository root with the data virtual environment, after building the JAR."""
import hashlib
import json
from pathlib import Path
import secrets
from uuid import UUID

from psycopg.types.json import Jsonb

import db_roles as roles
from isolated import isolated
from src.analysis import analysis


def install_both_revisions(port, password, directory, credentials):
    runtime = roles.install(port, password, directory, credentials)
    with roles.connect(port, roles.ADMIN, password) as admin:
        for path in sorted(p for s in ("job","side") for p in (Path("backend/src/main/resources/seed/v2-ui")/s).glob("*.json")):
            case = json.loads(path.read_text(encoding="utf-8"))
            key = f"ScamGuard/2.0.1/{case['scenarioId']}/{path.name}".encode("utf-8")
            case_id = UUID(bytes=hashlib.md5(key).digest(), version=3)
            admin.execute("""
                INSERT INTO scenario_case(case_id,scenario_id,case_type,difficulty,content,evaluation_rules)
                VALUES (%s,%s,%s,%s,%s,%s)
                """, (case_id, case["scenarioId"], case["caseType"], case["difficulty"],
                      Jsonb(case["content"]), Jsonb(case["evaluationRules"])))
    return runtime


def main():
    credentials = {role: secrets.token_urlsafe(24) for role in (roles.APP,roles.READER)}
    def setup(port, password, directory):
        return install_both_revisions(port, password, directory, credentials)

    with isolated(catalog=True, runtime_setup=setup, revision="2.0.1") as (query,http,pg):
        roles.play(http,query)
        assert query("""SELECT count(*) FROM play_session JOIN scenario_case USING(case_id)
                        WHERE content->>'contentRevision'='2.0.1'""") == "7"
        with roles.connect(pg,roles.READER,credentials[roles.READER]) as reader:
            assert reader.execute("SHOW default_transaction_read_only").fetchone()[0]=="on"
            tables = analysis(roles.extract(reader))
        assert tables["scores"].iloc[0].n==6 and tables["medium_hints"].sessions.sum()==2
        assert tables["repeat_coverage"].iloc[0].linked==0
        assert tables["virtual_rewards"].iloc[0].amount_known==0
        print("Both revisions preserved; six completed UI plays analyzed through the reader views.")


if __name__=="__main__":
    main()
