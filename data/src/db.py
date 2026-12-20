from contextlib import contextmanager
import hashlib
import json
from uuid import UUID
import os
from pathlib import Path

import pandas as pd
import psycopg

DATA = Path(__file__).resolve().parents[1]
ROOT = DATA.parent


def inventory_sql():
    return (DATA / "sql/inventory.sql").read_text(encoding="utf-8")


@contextmanager
def connection():
    user = os.getenv("PGUSER", "scamguard_reader")
    if user != "scamguard_reader":
        raise ValueError("분석 전용 역할을 지정하세요.")
    with psycopg.connect(host=os.getenv("PGHOST","localhost"), port=os.getenv("PGPORT","5432"),
                         dbname=os.getenv("PGDATABASE","scamguard"), user=user,
                         connect_timeout=4, application_name="scamguard_analysis",
                         options="-c default_transaction_read_only=on -c statement_timeout=30000 -c search_path=pg_catalog,scamguard_analysis") as conn:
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
    public_cases = frame(conn, """SELECT case_id,scenario_id AS scenario,case_type,difficulty,is_active,
                              coalesce(content#>>'{scenarioData,jobPosting,companyName}',
                                       content#>>'{scenarioData,sideJobPosting,companyName}') AS company,
                              content->>'contentVersion' AS content_version FROM scenario_case""")
    if scenario:
        public_cases = public_cases[public_cases.scenario.eq(scenario)]
    catalogue = seed_catalogue(scenario)
    versions = public_cases.merge(catalogue[["case_id","catalog_revision","company"]].dropna(subset=["case_id"])
                                  .rename(columns={"company":"seed_company"}),
                                  on="case_id",how="left",validate="many_to_one")
    versions.loc[versions.content_version.isna(),"catalog_revision"] = "legacy"
    versions["catalog_revision"] = versions.catalog_revision.fillna("unknown")
    versions["company"] = versions.company.fillna(versions.seed_company)
    case_companies = versions.groupby(["scenario","case_type","difficulty","company"],dropna=False).agg(
        total_cases=("case_id","size"),active_cases=("is_active","sum")).reset_index()
    sessions = sessions.merge(versions[["case_id","catalog_revision"]], on="case_id",how="left",validate="many_to_one")
    versions["eligible_case"] = (versions.is_active & versions.catalog_revision.eq("2.0.1")
                                 & versions.difficulty.isin(["EASY","MEDIUM","HARD"]))
    revisions = versions.groupby(["scenario","catalog_revision"]).agg(
        cases=("case_id","size"),active_cases=("is_active","sum"),matching_active_cases=("eligible_case","sum")).reset_index()
    revisions["allocatable_cases"] = revisions.matching_active_cases.astype("Int64").where(
        revisions.matching_active_cases.eq(0) & revisions.catalog_revision.ne("unknown"))
    return dict(inventory=inventory, case_companies=case_companies, catalog_revisions=revisions, sessions=sessions,
                **{k:read(k,cohort) for k in ("events","checks","matched","settlements")})


def seed_catalogue(scenario=None):
    rows = []
    seed = ROOT/"backend/src/main/resources/seed"
    for tree,revision in ((seed,"legacy"),(seed/"v2","2.0"),(seed/"v2-ui","2.0.1")):
        for path in sorted(tree.glob("*/*.json")):
            j = json.loads(path.read_text(encoding="utf-8-sig"))
            sc = j["scenarioId"]
            if scenario and sc != scenario:
                continue
            data = j["content"]["scenarioData"]
            profile = next(iter(data.values()))
            company = profile.get("companyName",profile.get("lodgingName"))
            key = f"ScamGuard/{revision}/{sc}/{path.name}".encode()
            cid = UUID(bytes=hashlib.md5(key).digest(),version=3) if revision != "legacy" else None
            rows.append([sc,j["caseType"],j["difficulty"],company,revision,cid])
    return pd.DataFrame(rows,columns=["scenario","case_type","difficulty","company","catalog_revision","case_id"])


def seed_counts(scenario=None):
    return seed_catalogue(scenario).groupby(["scenario","case_type","difficulty","company"],
                                             dropna=False).size().reset_index(name="seed_cases")
