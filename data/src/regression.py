import pandas as pd
from .db import ROOT


def latest_legacy_results(folder, scenario=None):
    rows = []
    for suite, name in (("구버전 플레이","case-results.csv"), ("평가","evaluation-results.csv")):
        path = folder/name
        if not path.is_file():
            continue
        keys = ["scenario","file","path"]
        frame = pd.read_csv(path,usecols=["data_source",*keys,"status"])
        if (frame[keys].isna().any().any() or frame.duplicated(keys).any()
                or not frame.data_source.eq("AUTOMATED_TEST").all()
                or not frame.status.isin(["PASS","FAIL"]).all()):
            raise ValueError("최신 회귀 CSV의 키, 출처 또는 판정이 올바르지 않습니다.")
        if scenario:
            frame = frame[frame.scenario.eq(scenario)]
        for group, part in [("ALL",frame),*frame.groupby("scenario")]:
            rows.append((suite,name,group,len(part),int(part.status.eq("PASS").sum()),part.status.eq("PASS").mean()))
    return pd.DataFrame(rows,columns=["suite","artifact","scenario","rows","passed","pass_rate"])


def regression(scenario=None):
    paths, scores, wording = {}, [], []
    keys = ["file","path"]
    for stage,folder in (("before","regression"),("after","regression-after-fix")):
        base = ROOT/"reports"/folder
        frame = pd.read_csv(base/"case-results.csv",usecols=["data_source","scenario","file","path","status"])
        components = ("judgmentScore","investigationScore","responseScore","score")
        fields = [prefix+c for prefix in ("expected_","actual_") for c in components]
        evaluation = pd.read_csv(base/"evaluation-results.csv",usecols=["data_source","scenario","file","path","feedback_wording",*fields])
        if scenario:
            frame = frame[frame.scenario.eq(scenario)]
            evaluation = evaluation[evaluation.scenario.eq(scenario)]
        for data in (frame,evaluation):
            if not data.data_source.eq("AUTOMATED_TEST").all() or data.duplicated(keys).any():
                raise ValueError("회귀 CSV의 출처 또는 행 키가 올바르지 않습니다.")
        paths[stage] = frame.drop(columns="data_source")
        for scope,part in [("ALL",evaluation),*evaluation.groupby("scenario")]:
            for component in components:
                delta = part["actual_"+component]-part["expected_"+component]
                scores.append([stage,scope,component,len(part),delta.count(),int(delta.eq(0).sum()),delta.abs().max(),delta.mean()])
            wording.append([stage,scope,len(part),part.feedback_wording.notna().sum()])
    joined = paths["before"].merge(paths["after"],on=["scenario",*keys],how="outer",validate="one_to_one",suffixes=("_before","_after"))
    joined["comparison"] = joined.status_before.fillna("NEW")+" → "+joined.status_after.fillna("REMOVED")
    rates = []
    for stage,data in paths.items():
        for sc,g in [("ALL",data),*data.groupby("scenario")]:
            rates.append([stage,sc,len(g),g.status.eq("PASS").sum(),g.status.eq("PASS").mean()])
    return dict(regression_rates=pd.DataFrame(rates,columns=["stage","scenario","paths","passed","pass_rate"]),
                path_comparison=joined,transitions=joined.groupby(["scenario","comparison"]).size().reset_index(name="paths"),
                score_differences=pd.DataFrame(scores,columns=["stage","scenario","component","rows","comparable","equal","max_abs_delta","mean_delta"]),
                feedback_wording=pd.DataFrame(wording,columns=["stage","scenario","evaluations","flagged"]),
                latest_legacy_results=latest_legacy_results(ROOT/"reports/regression-v2-legacy",scenario))
