import os
from pathlib import Path
import tempfile

os.environ.setdefault("MPLCONFIGDIR",str(Path(tempfile.gettempdir())/"scamguard-mpl-cache"))
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
import numpy as np
import pandas as pd


def korean_font():
    names = {font.name for font in font_manager.fontManager.ttflist}
    for name in ("Malgun Gothic","AppleGothic","Noto Sans CJK KR","NanumGothic"):
        if name in names:
            plt.rcParams.update({"font.family":name,"axes.unicode_minus":False})
            return name
    raise ValueError("한글 폰트(맑은 고딕 또는 Noto Sans CJK KR)가 필요합니다.")


def draw_behavior(ax, behavior, total_sessions):
    rows = behavior.sort_values("session_rate", kind="stable")
    percentages = rows.session_rate * 100
    ax.barh(range(len(rows)), percentages, color="#276c85")
    names = {
        "MESSAGE_VIEWED": "메시지 열람", "QUESTION_SELECTED": "추가 질문",
        "COMPUTER_PAGE_VIEWED": "일반 자료 열람", "DETAIL_VIEWED": "상세 자료 열람",
        "OFFICIAL_INFO_VIEWED": "공식 정보 열람", "PHONE_CALL_STARTED": "통화 시작",
        "PHONE_INQUIRY_SELECTED": "전화 문의 선택", "NOTE_SAVED": "메모 저장",
        "WORK_TASK_COMPLETED": "업무 검수", "SETTLEMENT_VIEWED": "정산 조회",
        "VIRTUAL_WITHDRAWAL_REQUESTED": "가상 출금 요청", "FAQ_VIEWED":"FAQ 답변 열람",
        "NOTICE_VIEWED":"공지 열람", "HINT_USED":"힌트 요청",
    }
    ax.set_yticks(range(len(rows)), labels=[names.get(name, name) for name in rows.event_name])
    maximum = percentages.max()
    ax.set_xlim(0, min(100, maximum * 1.08) if maximum > 0 else 100)
    ax.set_xlabel("행동을 한 세션의 비율 (%)")
    for y, row in enumerate(rows.itertuples()):
        percent = row.session_rate * 100
        rate = f"{percent:.3g}" if percent < 1 else f"{percent:.1f}"
        label = f"{rate}%　 {row.sessions:,}/{total_sessions:,}세션　 {row.events:,}회"
        ax.text(1.02, y, label, transform=ax.get_yaxis_transform(), va="center", fontsize=9)


def plots(t, folder, subtitle, mode):
    korean_font()
    def figure(title):
        fig,ax = plt.subplots(figsize=(9.6,5.6),layout="constrained")
        fig.suptitle(title,fontsize=16,fontweight="bold")
        ax.set_title(subtitle,fontsize=10,color="#465966")
        return fig,ax
    def save(fig,key):
        fig.savefig(folder/(key+".png"),dpi=135)
        plt.close(fig)
    def empty(ax):
        ax.text(.5,.5,"데이터 없음 또는 계산 불가",ha="center",va="center",transform=ax.transAxes)
        ax.set_xticks([])
        ax.set_yticks([])
    def bar(key,title,values,unit,n):
        fig,ax = figure(title)
        series = values.dropna().sort_index(ascending=False)
        if n and not series.empty:
            values = series*100 if unit=="%" else series
            ax.barh(range(len(values)),values,color="#276c85")
            ax.set_yticks(range(len(values)),labels=list(map(str,values.index)))
            ax.bar_label(ax.containers[0],fmt="%.1f",padding=3,fontsize=9)
            ax.set_xlim(0, (110 if unit=="%" else max(1, float(values.max())*1.18)))
            ax.set_xlabel(unit)
        else:
            empty(ax)
        save(fig,key)
    if mode=="regression":
        rates = t["regression_rates"]
        bar("pass_rates","시나리오별 수정 전후 경로 통과율",
            rates.set_index(rates.stage+" · "+rates.scenario).pass_rate,"%",len(rates))
        paths = t["path_comparison"]
        bar("path_changes","공통 경로 변화 및 추가 경로",paths.comparison.value_counts(),"경로 수",len(paths))
        diff = t["score_differences"].query("scenario=='ALL'")
        bar("score_delta","기대 점수와 실제 점수의 최대 절대 차이",
            diff.set_index(diff.stage+" · "+diff.component).max_abs_delta,"점",diff.comparable.sum())
        failures = paths[paths.status_before.eq("FAIL") | paths.status_after.eq("FAIL")]
        counts = {}
        for name,g in failures.groupby("path"):
            counts["수정 전 · "+name] = g.status_before.eq("FAIL").sum()
            counts["수정 후 · "+name] = g.status_after.eq("FAIL").sum()
        for row in t["feedback_wording"].query("scenario=='ALL'").itertuples():
            stage = "수정 전" if row.stage=="before" else "수정 후"
            counts[stage+" · 피드백 문구 불일치"] = row.flagged
        bar("error_types","오류 유형별 수정 전후 관측",pd.Series(counts),"건 (경로 또는 평가)",len(paths))
        return
    s = t["sessions"].query("scope=='scenario'").set_index("group")
    dec = t["decisions"].query("scope=='scenario'").set_index("group")
    scores = t["scores"].query("scope=='difficulty'").set_index("group")
    all_scores = t["scores"].iloc[0]
    bar("plays","시나리오별 생성 세션",s.sessions,"세션 수",s.sessions.sum())
    bar("accuracy","시나리오별 판단 정답률",dec.accuracy,"%",dec.n.sum())
    bar("difficulty","난이도별 평균 점수",scores["mean"],"점",all_scores.n)
    bar("scores","저장된 총점의 구간별 분포",t["score_bands"].set_index("band")["count"],"평가 수",all_scores.n)
    component = all_scores[["judgment_mean","investigation_mean","response_mean"]].astype(float)
    component.index = ["판단 (30점)","조사 (40점)","대응 (30점)"]
    bar("components","제출 당시 저장된 세부 점수 평균",component,"점",component.count())
    fig,ax = figure("정상·사기 판단 혼동행렬")
    row = t["decisions"].iloc[0]
    if row.n:
        matrix = np.array([[row.tn,row.fp],[row.fn,row.tp]],dtype=int)
        ax.imshow(matrix,cmap="Blues",vmin=0,vmax=max(1,matrix.max()))
        for (i,j),val in np.ndenumerate(matrix):
            ax.text(j,i,str(val),ha="center",va="center",color="white" if val>matrix.max()/2 else "black")
        ax.set_xticks([0,1],labels=["정상","사기"])
        ax.set_yticks([0,1],labels=["정상","사기"])
        ax.set(xlabel="제출한 판단",ylabel="실제 사례")
    else:
        empty(ax)
    save(fig,"confusion")
    names = [f"사기 탐지 (n={int(row.actual_scam)})", f"사기 미탐 (n={int(row.actual_scam)})",
             f"정상 오탐 (n={int(row.actual_normal)})"]
    bar("judgment_rates","실제 사례 유형별 판단 결과",
        pd.Series([row.detected_rate,row.miss_rate,row.false_alarm_rate],index=names),"%",row.n)
    hints = t["medium_hints"]
    hint_labels = (hints.scenario+" · 평가 "+hints.evaluation_version.fillna("미상")+" · "
                   +hints.hint_count.astype(int).astype(str)+"회 (n="+hints.score_n.astype(str)+")")
    bar("hint_scores","MEDIUM 고유 힌트 사용 횟수별 완료 점수",hints.set_index(hint_labels).score_mean,"점",hints.score_n.sum())
    fig,ax = figure("전체 세션 중 각 조사 행동 수행률")
    total_sessions = s.sessions.sum()
    if total_sessions:
        draw_behavior(ax, t["behavior"], total_sessions)
    else:
        empty(ax)
    save(fig,"behavior")
    items = t["check_items"].head(12)
    index = items.case_id.astype(str).str[:8]+"/"+items.target.astype(str)
    bar("missed","사례별 핵심 조사 항목 누락률 · 상위 12개",items.set_index(index).miss_rate,"%",len(items))
    r = t["responses"]
    bar("responses","시나리오별 대응 선택 분포",r.set_index(r.scenario+" · "+r.response_action.fillna("UNKNOWN")).share,"%",len(r))
    task = t["side_tasks"].query("task_type!='ALL'").set_index("task_type")
    bar("side_reviews","SIDE 업무 유형별 검수 정답률",task.accuracy,"%",task.known.sum())
    w = t["withdrawals"].set_index("result")
    bar("withdrawals","SIDE 가상 출금 요청 결과",w.share,"%",w["count"].sum())


METHODS = """
| 지표 | 분모·계산 기준 |
|---|---|
| 사례 | 카탈로그 집계에는 세션 기간 필터를 적용하지 않는다. 기존 보존 형식은 contentVersion 미지정, v2는 2.0이다. 그 밖의 명시 버전은 other_version_cases에 집계한다. 사례 활성·v2·선택 가능 난이도를 충족하는 수가 allocation_candidates다. 최종 배정에는 상위 시나리오의 활성도 필요하다. reader는 이 값을 제공하지 않아 후보가 있으면 allocatable_cases는 NA, 후보가 없으면 0이다. |
| 세션 | 생성 시각이 선택 기간에 속한 세션. 완료율은 COMPLETED / 전체. 기록 상태 그대로 구분한다. 완료 시간은 유효한 완료 세션의 completed_at − started_at(분). 일별 추이는 같은 코호트의 생성일·완료일(한국 시간) 기준이다. |
| 점수 | 완료 평가의 저장 총점과 세부 점수(30·40·30). 분모는 각 값이 있는 건수이며 과거 NULL은 제외한다. 표준편차는 표본 표준편차다. cohort_results는 시나리오·난이도·사례 유형·콘텐츠/평가/규칙 버전을 함께 구분한다. |
| 판단 | 완료 세션 중 유효한 판단 N건. 정답률=(TP+TN)/N, 탐지율=TP/(TP+FN), 미탐률=FN/(TP+FN), 정상 오탐률=FP/(TN+FP). decisions의 actual_scam과 actual_normal이 각 분모다. |
| 행동 | event_id당 1건. 수행률=해당 행동을 한 고유 세션/전체 선택 세션. 세션당 평균=횟수/전체 선택 세션. 순서는 세션 내 sequence_no 기준, 첫 행동 순번 중앙값과 인접 행동 전이 횟수. |
| 핵심 조사 | 완료 평가의 completed_checks·missed_checks에서 v2는 세션·목표 id당 한 기회, 구형식은 세션·이벤트·대상당 한 기회다. 달성률=달성/기회, 누락률=누락/기회. 대체 경로와 재열람은 기회를 늘리지 않는다. |
| 대응 | safe_response_rates의 highest_rate는 사례 규칙과 제출 평가 버전·선택 배점이 일치하는 완료 응답 중 최고점을 받은 비율이다. 동점 최고점과 정상 사례의 공식 진행을 인정한다. 코드별 선택·평가 건수는 safe_responses에 있다. |
| SIDE | 검수 정답률·오류율은 정오를 아는 검수만, 선택 비율은 전체 검수, 가상 출금 비율은 전체 요청 기준. 알 수 없는 결과는 UNKNOWN. 정산 수는 조회 시점의 고유 정산 행. |
| 피드백 | 생성률=피드백 행이 있는 완료 평가/전체 완료 평가. share는 전체 완료 평가 기준, share_of_generated는 생성된 피드백 기준. |
"""

def publish(t, root, mode, source, selection, run_time):
    dirs = {name:root/name/mode for name in ("csv","charts","reports")}
    for folder in dirs.values():
        folder.mkdir(parents=True,exist_ok=True)
    for key,table in t.items():
        table.assign(data_source=source).to_csv(dirs["csv"]/(key+".csv"),index=False,encoding="utf-8-sig",na_rep="NA")
    plots(t,dirs["charts"],source,mode)
    lines = ["# ScamGuard 분석 결과","",f"실행 시각 {run_time.isoformat()}  ",f"데이터 출처 **{source}**  ",selection,""]
    if mode=="regression":
        rates = t["regression_rates"].query("scenario=='ALL'").set_index("stage")
        diff = t["score_differences"].query("scenario=='ALL' and component=='score'")
        for stage,r in rates.iterrows():
            lines.append(f"- {stage} 경로 {int(r.passed)}/{int(r.paths)} 통과. 분모는 해당 실행의 사례·경로 수.")
        delta = t["path_comparison"].comparison.value_counts()
        lines.extend([f"- {kind}　{count}개" for kind,count in delta.items()])
        lines += [f"- {r.stage} 기대·실제 총점 일치 {int(r.equal)}/{int(r.rows)}건." for r in diff.itertuples()]
        wording = t["feedback_wording"].query("scenario=='ALL'")
        lines += [f"- {r.stage} 피드백 문구 불일치 표식 {r.flagged}건." for r in wording.itertuples()]
        fixed = t["path_comparison"].query("status_before=='FAIL' and status_after=='PASS'")
        lines += [f"- 기존 실패 유형 {k} 해결 {v}건." for k,v in fixed.path.value_counts().items()]
        lines += ["","파일·경로 키로 두 실행을 외부 조인했다. 서로 다른 세션 UUID를 매칭 키로 쓰지 않았다. 원본의 기대·실제 점수가 모두 있는 행에서 차이를 계산했다. 학습자 판단·학습 효과 분석에는 포함하지 않는다."]
        lines += ["","## v2 적용 후 백엔드 회귀","",
                  "reports/regression-v2-legacy의 원본 CSV별 PASS 행 수와 전체 행 수를 집계했다.",""]
        latest = t["latest_legacy_results"].query("scenario=='ALL'")
        lines.extend(f"- {r.suite} 회귀 {r.passed}/{r.rows} 통과 ({r.artifact})." for r in latest.itertuples())
        if latest.empty:
            lines.append("- 집계 가능한 최신 구버전 회귀 CSV 없음.")
        lines.append("- v2 사례 HTTP 검증은 사례별 표준출력 원본이 보관된 것을 확인할 수 없어 통과율을 산출하지 않았다.")
    else:
        s,score,dec = (t[name].iloc[0] for name in ("sessions","scores","decisions"))
        case = t["case_inventory"].query("level==7")
        def number(value,fmt=".2f"):
            return "계산 불가" if pd.isna(value) else format(value,fmt)
        def component(value,n):
            return f"{'계산 불가' if pd.isna(value) else f'{value:.2f}점'}(n={int(n)})"
        allocatable = "계산 불가" if case.allocatable_cases.isna().any() else f"{case.allocatable_cases.sum():.0f}개"
        fb = t["feedback_coverage"].iloc[0]
        task = t["side_tasks"].query("task_type=='ALL'").iloc[0]
        lines += [f"- 전체 저장 사례 {case.total_cases.sum():.0f}개, 기존 보존 형식 {case.legacy_cases.sum():.0f}개, v2 {case.v2_cases.sum():.0f}개, 기타 명시 버전 {case.other_version_cases.sum():.0f}개.",
                  f"- DB 사례 활성 플래그 {case.active_cases.sum():.0f}개, 사례 조건을 충족한 배정 후보 {case.allocation_candidates.sum():.0f}개. 신규 게임 배정 가능 수는 {allocatable}. 분석 뷰에는 상위 시나리오 활성 여부가 없다.",
                  f"- 생성 세션 {s.sessions}개, 완료 {s.completed}, 명시적 중도 종료 {s.abandoned}, 기록상 진행 중 {s.in_progress}, 장시간 미완료 {s.long_open}.",
                  f"- 평가 {int(score.n)}건, 저장 총점 평균 {number(score['mean'])}, 중앙값 {number(score['median'])}. 제출 당시 판단·조사·대응 평균은 {component(score.judgment_mean,score.judgment_n)}, {component(score.investigation_mean,score.investigation_n)}, {component(score.response_mean,score.response_n)}이다.",
                  f"- 유효 판단 {int(dec.n)}건 중 정답률 {number(dec.accuracy,'.1%')}. 정상→정상 {dec.tn}, 정상→사기 {dec.fp}, 사기→정상 {dec.fn}, 사기→사기 {dec.tp}건이다.",
                  f"- 사기 {int(dec.actual_scam)}건 중 탐지율 {number(dec.detected_rate,'.1%')}, 미탐률 {number(dec.miss_rate,'.1%')}. 정상 {int(dec.actual_normal)}건 중 오탐률 {number(dec.false_alarm_rate,'.1%')}.",
                  f"- 행동 {t['behavior'].events.sum()}건, 핵심 조사 {t['case_checks'].opportunities.sum()}개 기회 중 {t['case_checks'].missed.sum()}개 누락.",
                  f"- SIDE 검수 {task.reviews}건, 정오 확인 {task.known}건, 정답률 {number(task.accuracy,'.1%')}. 가상 출금 요청 {t['withdrawals']['count'].sum()}건.",
                  f"- 완료 평가 {int(fb.evaluated_completed)}건 중 피드백 생성 {int(fb.generated)}건, 미생성 {int(fb.not_generated)}건.",
                  "", "## 지표 정의",METHODS,"## 제외 및 품질",""]
        lines.extend(f"- {r.indicator}　{r.count}건" for r in t["quality"].itertuples())
        repeat = t["repeat_coverage"].iloc[0]
        hints = t["medium_hints"]
        ledger = t["virtual_rewards"].iloc[0]
        lines += ["", f"- 같은 시나리오·난이도·평가 버전에서 연결 가능한 완료 평가 {int(repeat.eligible)}건, 후속 플레이 {int(repeat.followups)}건. "
                  "repeat_learning은 완료 시각·세션 키 순으로 첫 회 및 직전 회와의 차이를 보여준다. 표본이 적거나 연결 키가 없으면 개인 변화를 판단하기 어렵다.",
                  f"- v2 MEDIUM 힌트 횟수를 확인한 세션 {hints.sessions.sum()}건. medium_hints는 고유 힌트 0·1·2회 기준이다. "
                  "hint_actions는 첫 사용 전후의 실제 조사 행동을 센다. EASY 안내 제공과 HARD 자율 조사는 이 분모에서 제외한다.",
                  f"- 가상 정산 금액이 확인된 행 {int(ledger.amount_known)}/{int(ledger.settlements)}건. "
                  "side_prevention은 업무 수행·가상 보증금 요구 여부, 공식 정책 목표와 대응을 구분한다. 업무 없이 종료한 이유는 로그로 판단할 수 없다.",
                  "- 분모 0·미상은 NA다. material_views는 대상 ID가 공개된 열람만 고유 자료와 재열람으로 나눈다. "
                  "운영 뷰는 계정 연결 키와 정산 금액을 공개하지 않는다. 구버전 버전값 누락은 미상으로 남긴다.",
                  "- 전체 평균에는 여러 버전이 섞일 수 있다. 버전별 수치는 cohort_results를 참조한다. "
                  "자료 열람은 이해도를 측정하지 않는다. 힌트 사용과 점수의 관계, 검수 정오, 가상 보수 및 반복 플레이만으로 실제 피해 예방 효과를 판단할 수 없다."]
    path = dirs["reports"]/"analysis.md"
    path.write_text("\n".join(lines)+"\n",encoding="utf-8")
    return path
