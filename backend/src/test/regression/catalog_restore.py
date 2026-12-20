"""Read an existing custom dump and rehearse registration on a new instance."""
import os
from pathlib import Path
from isolated import isolated

backup = Path(os.environ["SCAMGUARD_REHEARSAL_DUMP"]).resolve(strict=True)
tables = ["app_user","play_session","play_session_state","play_decision","play_evaluation",
          "ai_feedback","action_event","session_settlement","scenario","scenario_case"]
before = {}
def signature(sql,table):
    predicate="WHERE case_id IN (SELECT case_id FROM historic_cases)" if table=="scenario_case" else ""
    return sql(f"""SELECT count(*),md5(coalesce(string_agg(h,'' ORDER BY h),'')) FROM
               (SELECT md5(to_jsonb(t)::text) h FROM public.{table} t {predicate}) rows""")

def inventory(sql):
    sql("CREATE TEMP TABLE historic_cases AS SELECT case_id FROM scenario_case")
    for t in tables: before[t]=signature(sql,t)
    assert sql("SELECT count(*) FROM scenario WHERE scenario_id IN ('INV','TRAVEL') AND NOT is_active")=="2"
    print("Restored rows:",{t:v.split("|")[0] for t,v in before.items()},flush=True)

with isolated(catalog=True,revision="2.0.1",extended=True,backup=backup,before_seed=inventory) as (sql,http,pg):
    assert all(signature(sql,t)==v for t,v in before.items())
    assert sql("SELECT count(*) FROM scenario_case WHERE content->>'contentRevision'='2.0.1'")=="72"
    sql("UPDATE scenario SET is_active=true WHERE scenario_id IN ('INV','TRAVEL')")
    counts=sql("""SELECT c.scenario_id,difficulty,count(*) FROM scenario_case c JOIN scenario s USING(scenario_id)
              WHERE c.is_active AND s.is_active AND content->>'contentRevision'='2.0.1' GROUP BY 1,2""").splitlines()
    assert len(counts)==12 and all(row.endswith("|6") for row in counts)
    print("Existing 10 table fingerprints preserved, total cases",sql("SELECT count(*) FROM scenario_case"),
          "eligible",len(counts)*6,"isolated port",pg)
