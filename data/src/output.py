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
        "VIRTUAL_WITHDRAWAL_REQUESTED": "가상 출금 요청",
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
    bar("components","현재 규칙 기준 세부 점수 평균",component,"점",all_scores.n)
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
| 사례 | JOB·SIDE 전체 사례와 활성 사례. 사례 목록에는 세션 기간 필터를 적용하지 않는다. 시드와의 차이는 업체·유형·난이도 조합별 건수 차이다. |
| 세션 | 생성 시각이 선택 기간에 속한 세션. 완료율은 COMPLETED / 전체. 기록 상태 그대로 구분한다. 완료 시간은 유효한 완료 세션의 completed_at − started_at(분). 일별 추이는 같은 코호트의 생성일·완료일(한국 시간) 기준이다. |
| 점수 | 평가가 있는 세션. 저장 score를 우선하며 표준편차는 표본 표준편차(ddof=1). 총점 구간은 양 끝을 포함한다. 판단점수는 현재 판단 배점과 저장 정오, 대응점수는 현재 사례별 선택 코드 배점, 조사점수는 총점에서 두 점수를 뺀 값이다. 각 평균은 해당 값이 있는 행만 사용한다. |
| 판단 | 실제 사례와 제출 판단이 모두 NORMAL/SCAM인 세션. SCAM 양성. 정답률=(TP+TN)/N, precision=TP/(TP+FP), recall=TP/(TP+FN), F1=2TP/(2TP+FP+FN). |
| 행동 | event_id당 1건. 수행률=해당 행동을 한 고유 세션/전체 선택 세션. 세션당 평균=횟수/전체 선택 세션. 순서는 세션 내 sequence_no 기준, 첫 행동 순번 중앙값과 인접 행동 전이 횟수. |
| 핵심 조사 | 저장 completed_checks·missed_checks만 사용. 사례·이벤트·대상의 평가 기회 중 누락 비율. case_checks는 사례별 전체 기회 가중 비율. 배점 및 있으면 현재 시드 제목도 표시한다. 조사 점수별 정답률은 두 값이 알려진 판단만 사용한다. HUD 활동 수와 별도다. |
| 대응 | 선택 비율은 시나리오별 판단 제출 수 기준. 판단 정오별 below_max_rate는 해당 판단 그룹에서 대응점수와 최고 배점이 확인되는 세션 중 최고점 미만 비율이다. ‘부적절’의 조작적 기준이며 실제 위험 행동 발생을 의미하지 않는다. |
| SIDE | 검수 정답률·오류율은 정오를 아는 검수만, 선택 비율은 전체 검수, 가상 출금 비율은 전체 요청 기준. 알 수 없는 결과는 UNKNOWN. 정산 수는 조회 시점의 고유 정산 행. |
| 피드백 | 생성률=피드백 행이 있는 완료 평가/전체 완료 평가. share는 전체 완료 평가 기준, share_of_generated는 생성된 피드백 기준. |
"""

def publish(t, root, mode, source, selection, run_time):
    dirs = {name:root/name/mode for name in ("csv","charts","reports")}
    for folder in dirs.values():
        folder.mkdir(parents=True,exist_ok=True)
    for key,table in t.items():
        table.to_csv(dirs["csv"]/(key+".csv"),index=False,encoding="utf-8-sig",na_rep="NA")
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
    else:
        s,score,dec = (t[name].iloc[0] for name in ("sessions","scores","decisions"))
        case = t["case_inventory"].query("level==7")
        def number(value,fmt=".2f"):
            return "계산 불가" if pd.isna(value) else format(value,fmt)
        fb = t["feedback_coverage"].iloc[0]
        task = t["side_tasks"].query("task_type=='ALL'").iloc[0]
        lines += [f"- 사례 {case.total_cases.sum():.0f}개, 활성 {case.active_cases.sum():.0f}개. 저장소 JOB·SIDE 시드와의 세부 차이는 seed_comparison.csv에 있다.",
                  f"- 생성 세션 {s.sessions}개, 완료 {s.completed}, 명시적 중도 종료 {s.abandoned}, 기록상 진행 중 {s.in_progress}, 장시간 미완료 {s.long_open}.",
                  f"- 평가 {int(score.n)}건, 저장 총점 평균 {number(score['mean'])}, 중앙값 {number(score['median'])}. 현재 규칙 기준 판단·조사·대응 평균은 각각 {number(score.judgment_mean)}, {number(score.investigation_mean)}, {number(score.response_mean)}점이다.",
                  f"- 유효 판단 {int(dec.n)}건 중 정답률 {number(dec.accuracy,'.1%')}. 정상→정상 {dec.tn}, 정상→사기 {dec.fp}, 사기→정상 {dec.fn}, 사기→사기 {dec.tp}건이다.",
                  f"- 행동 {t['behavior'].events.sum()}건, 핵심 조사 {t['case_checks'].opportunities.sum()}개 기회 중 {t['case_checks'].missed.sum()}개 누락.",
                  f"- SIDE 검수 {task.reviews}건, 정오 확인 {task.known}건, 정답률 {number(task.accuracy,'.1%')}. 가상 출금 요청 {t['withdrawals']['count'].sum()}건.",
                  f"- 완료 평가 {int(fb.evaluated_completed)}건 중 피드백 생성 {int(fb.generated)}건, 미생성 {int(fb.not_generated)}건.",
                  "", "## 지표 정의",METHODS,"## 제외 및 품질",""]
        lines.extend(f"- {r.indicator}　{r.count}건" for r in t["quality"].itertuples())
        lines += ["","분모 0 또는 미상은 CSV에서 NA, 그래프에서 데이터 없음 또는 계산 불가로 표시한다. 진행 중 상태에는 새로고침·메뉴 이탈이 남을 수 있다. 세부 점수와 항목 제목은 규칙/콘텐츠가 바뀌면 과거와 달라질 수 있다. 출처 열과 개인 학습 이력이 없어 실제 학습자 집단 또는 교육 효과를 추론할 수 없다. 업무 정오와 사례 유형은 다른 지표이며 가상 출금은 실제 송금이 아니다."]
    path = dirs["reports"]/"analysis.md"
    path.write_text("\n".join(lines)+"\n",encoding="utf-8")
    return path
