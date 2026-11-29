from contextlib import contextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import re

import pandas as pd
import psycopg

DATA = Path(__file__).resolve().parents[1]
ROOT = DATA.parent


def inventory_sql():
    """Use the reviewed report's query, never execute arbitrary Markdown SQL."""
    source = (ROOT / "reports/regression/regression-summary.md").read_text(encoding="utf-8")
    blocks = re.findall(r"^~~~sql\n(.*?)^~~~".replace("~~~", chr(96)*3), source, re.M | re.S)
    digest = "a2b41a7ccaa0d62faeafe98dc98bd5150dd12cf44f6f4906d8990186ef45a4d6"
    for block in blocks:
        block = block.strip()
        if sha256(block.encode()).hexdigest() == digest:
            select = block.removeprefix("BEGIN READ ONLY;\n").removesuffix(";\nCOMMIT;")
            return select.replace("COUNT(*) AS total_cases", "GROUPING(case_type,difficulty,company) AS level, COUNT(*) AS total_cases")
    raise ValueError("기존 사례 분포 SQL이 변경되었습니다. 보고서의 조회문을 검토하세요.")


@contextmanager
def connection():
    with psycopg.connect(host=os.getenv("PGHOST","localhost"), port=os.getenv("PGPORT","5432"),
                         dbname=os.getenv("PGDATABASE","scamguard"), user=os.getenv("PGUSER","postgres"),
                         connect_timeout=4, application_name="scamguard_analysis",
                         options="-c default_transaction_read_only=on -c statement_timeout=30000") as conn:
        # A consistent cohort across all four fact queries.
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        yield conn


def frame(conn, query, params=None):
    with conn.cursor() as cur:
        cur.execute(query,params)
        return pd.DataFrame.from_records(cur.fetchall(), columns=[c.name for c in cur.description])


def extract(conn, scenario=None, since=None, until=None, ids=None):
    def read(name, params):
        return frame(conn,(DATA / "sql" / (name+".sql")).read_text(encoding="utf-8"),params)
    inventory = frame(conn, inventory_sql()).rename(columns={"scenario_id":"scenario"})
    if scenario:
        inventory = inventory[inventory.scenario.eq(scenario)].copy()
    sessions = read("sessions",dict(scenario=scenario,since=since,until=until,ids=ids))
    cohort = {"ids":sessions.sid.tolist()}
    return dict(inventory=inventory,sessions=sessions,
                **{k:read(k,cohort) for k in ("events","checks","settlements")})


def seed_counts(scenario=None):
    rows = []
    for folder in ("job","side"):
        for path in sorted((ROOT/"backend/src/main/resources/seed"/folder).glob("*.json")):
            j = json.loads(path.read_text(encoding="utf-8-sig"))
            if scenario and j["scenarioId"] != scenario:
                continue
            posting = j["content"]["scenarioData"]
            company = posting.get("jobPosting",posting.get("sideJobPosting",{})).get("companyName")
            rows.append([j["scenarioId"],j["caseType"],j["difficulty"],company])
    keys = ["scenario","case_type","difficulty","company"]
    return pd.DataFrame(rows,columns=keys).groupby(keys,dropna=False).size().reset_index(name="seed_cases")
