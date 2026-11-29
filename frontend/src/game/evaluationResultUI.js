import { SCORE_ITEMS, scoreLevel } from "./evaluationDetails";
import { createRunData } from "./state";
import { downloadActionLog } from "./actionLog";
function el(tag, cls, text) { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; return n; }
function panel(root, cls, label) { const p = el("section", `sg-eval-card ${cls}`); p.setAttribute("aria-label", label); root.append(p); return p; }
export function renderEvaluationResult(s) {
 const r = s.run.evaluation, answer = r.correctVerdict;
 s.root.replaceChildren(); s.root.classList.add("sg-evaluation-result");
 s.root.style.backgroundImage = 'url("/assets/evaluation-result-panel.png")';
 s.dom.setPosition(960, 600);
 const title = el("h2", "sg-smart-sr", r.isDemo ? "테스트 평가 결과" : "AI 평가 결과"); title.id = "sg-dialog-title"; s.root.append(title);
 const score = panel(s.root, "sg-eval-total", "AI 종합점수");
 const ring = el("div", "sg-eval-ring"); ring.style.setProperty("--score", `${r.score}%`); ring.append(el("strong", "", String(r.score)), el("small", "", "/ 100점"));
 const rating = el("div", "sg-eval-rating"); rating.append(el("span", "", "AI 종합 점수"), el("h3", "", scoreLevel(r.score)), el("p", "", r.isDemo ? "테스트 평가 · 실제 AI 채점 아님" : "항목별 평가 결과를 확인하세요.")); score.append(ring, rating);
 const verdict = panel(s.root, "sg-eval-verdict", "최종 판정 결과"); verdict.append(el("h3", "", "최종 판정 결과"));
 const badge = el("strong", "sg-eval-verdict-badge", answer ? (answer === s.run.lastSubmission?.verdict ? "정답입니다" : "틀렸습니다") : "정답 정보 없음"); if (answer && answer !== s.run.lastSubmission?.verdict) badge.classList.add("is-wrong");
 // 빈 클래스 토큰을 추가하지 않습니다.
 verdict.append(badge);
 for (const [name, value] of [["내 판단", s.run.lastSubmission?.verdict], ["실제 정답", answer]]) { const row = el("div", "sg-eval-verdict-row"); row.append(el("span", "", name), el("strong", "", value === "scam" ? "사기" : value === "normal" ? "정상" : "미제공")); verdict.append(row); }
 const custom = panel(s.root, "sg-eval-custom", "AI 맞춤 피드백"); const heading = el("div", "sg-eval-custom-heading"); heading.append(el("span", "sg-eval-robot")); const words = el("div", ""); words.append(el("span", "sg-eval-purple", "AI 맞춤 피드백"), el("h3", "", r.summary || r.strengths[0] || "평가 내용을 확인하세요.")); heading.append(words); custom.append(heading, el("p", "sg-eval-custom-detail", r.feedbackDetail || [...r.strengths, ...r.improvements].join("\n")));
 const breakdown = panel(s.root, "sg-eval-breakdown", "항목별 점수"); const bh = el("div", "sg-eval-breakdown-heading"); bh.append(el("h3", "", "항목별 점수"), el("strong", "", `${r.score} / 100`)); breakdown.append(bh, el("p", "sg-eval-note", r.breakdown ? "AI가 행동 로그와 판단 근거를 분석했어요." : "서버가 항목별 점수를 제공하지 않았습니다."));
 for (const item of SCORE_ITEMS) { const row = el("div", "sg-eval-score-row"), text = el("div", ""), value = r.breakdown?.[item.id]; text.append(el("strong", "", item.label), el("p", "", value?.feedback || "항목별 평가 미제공")); row.append(text, el("strong", "sg-eval-score-pill", `${value?.score ?? "—"} / ${item.max}`)); breakdown.append(row); }
 const detail = panel(s.root, "sg-eval-detail", "AI 상세 피드백"); detail.append(el("h3", "", "AI 상세 피드백"), el("p", "sg-eval-note", "이번 선택에서 배울 점을 다음 행동으로 연결해보세요."));
 for (const [label, list] of [["잘한 점", r.strengths], ["보완해야 하는 점", r.improvements], ["기억해야 하는 원칙", r.preventionTips]]) { const box = el("section", "sg-eval-feedback"); box.append(el("h4", "", label), el("p", "", list.length ? list.join("\n") : "별도 피드백이 없습니다.")); detail.append(box); }
 const actions = el("div", "sg-eval-actions");
 for (const [label, fn] of [["다시하기", () => { s.registry.set("runData", createRunData(s.run.scenarioId)); s.leave("Room"); }], ["메인메뉴로", () => s.leave("Main")]]) { const b = el("button", "", label); b.type = "button"; b.addEventListener("click", fn); actions.append(b); } detail.append(actions);
 const save = el("button", "sg-eval-save", "행동 로그 JSON 저장"); save.type = "button"; save.addEventListener("click", () => downloadActionLog(s.run)); breakdown.append(save);
 s.content = detail; s.footer = actions; s.title = title; s.dom.updateSize();
}
