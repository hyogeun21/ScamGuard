import { getScenario } from "./content.js";
import { judgments, responses } from "./decision.js";
import { node, button } from "./investigationElements.js";
import { steps } from "./investigationUI.js";
import { roomHUDData } from "./roomHUD.js";
import { resultState, loadResult, newAttempt, scoreFields, sourceLabel, checkLabel, investigationGuide } from "./result.js";
import "./result.css";

function row(label, value) {
  const line = node("div", null, "sg-result-row");
  line.append(node("span", label), node("strong", value));
  return line;
}

function group(title, items) {
  const card = node("section", null, "sg-result-card");
  card.append(node("h4", title));
  if (items.length) {
    const ul = node("ul");
    items.forEach(text => ul.append(node("li", text)));
    card.append(ul);
  } else card.append(node("p", "제공된 항목 없음", "sg-invest-muted"));
  return card;
}

function coreChecks(run, title, checks, emptyText) {
  const card = node("section", null, "sg-result-card sg-result-checks");
  card.append(node("h4", title + " · " + checks.length + "개"));
  if (!checks.length) {
    card.append(node("p", emptyText, "sg-invest-muted"));
    return card;
  }
  const list = node("ul");
  for (const check of checks) {
    const item = node("li");
    const heading = node("div", null, "sg-check-heading");
    heading.append(node("strong", checkLabel(check.eventName)));
    if (check.score != null) heading.append(node("span", "배점 " + check.score + "점", "sg-check-weight"));
    item.append(heading);
    let detail;
    if (check.eventName === "MESSAGE_VIEWED") detail = run.messages.find(m => m.id === check.targetId)?.text;
    if (check.eventName === "QUESTION_SELECTED") detail = run.answers.get(check.targetId)?.prompt;
    if (check.eventName === "PHONE_INQUIRY_SELECTED") detail = run.phoneAnswers.get(check.targetId)?.questionText;
    if (detail) item.append(node("p", detail));
    item.append(node("small", "대상 ID · " + check.targetId));
    list.append(item);
  }
  card.append(list);
  return card;
}

export function openResult(scene) {
  const { run, root } = scene;
  const state = resultState(run);
  const scenario = getScenario(run.scenarioId).title;
  const activity = roomHUDData(run, scenario).count;
  root.className = "sg-window sg-investigation sg-result";
  scene.decisionClose = () => false;
  const main = node("main", null, "sg-result-main");
  const header = node("header");
  const title = node("h2", "최종 평가 결과");
  title.id = "sg-dialog-title";
  title.tabIndex = -1;
  const meta = node("p");
  header.append(title, meta);
  const top = node("div", null, "sg-result-top");
  const total = node("section", null, "sg-result-tile sg-result-total");
  const ring = node("div", null, "sg-result-ring");
  const number = node("strong");
  ring.append(number, node("small", "/ 100점"));
  const legend = node("div");
  legend.append(node("h3", "종합 점수"));
  total.append(ring, legend);
  const verdict = node("section", null, "sg-result-tile");
  const summary = node("section", null, "sg-result-tile sg-result-summary");
  summary.tabIndex = 0;
  top.append(total, verdict, summary);
  const columns = node("div", null, "sg-result-columns");
  const left = node("section", null, "sg-result-scroll");
  const right = node("section", null, "sg-result-scroll");
  left.setAttribute("aria-label", "항목별 점수와 조사 기록");
  right.setAttribute("aria-label", "교육용 피드백");
  left.tabIndex = right.tabIndex = 0;
  columns.append(left, right);
  const footer = node("footer");
  const navigation = node("span");
  navigation.setAttribute("role", "status");
  let active = true, starting = false;
  const home = button("메인 메뉴", () => scene.leave("Main", true), "sg-invest-back");
  const choose = button("다른 시나리오 선택", () => scene.leave("Scenario", true), "sg-invest-back");
  const restart = button("다시 도전하기", async () => {
    if (starting) return;
    starting = true;
    home.disabled = choose.disabled = restart.disabled = true;
    navigation.textContent = "새 게임 세션을 여는 중…";
    try {
      const next = await newAttempt(run);
      if (!active) return;
      scene.registry.set("runData", next);
      scene.leave("Room");
    } catch (error) {
      if (!active) return;
      navigation.textContent = error.message;
      home.disabled = choose.disabled = restart.disabled = starting = false;
      restart.focus();
    }
  }, "sg-invest-primary");
  footer.append(navigation, home, choose, restart);
  main.append(header, top, columns, footer);
  root.replaceChildren(steps(3), main);

  function render() {
    const result = state.data, f = state.feedback;
    const e = result?.evaluation ?? run.decision.receipt;
    const d = result?.decision;
    const leftScroll = left.scrollTop, rightScroll = right.scrollTop;
    const difficulty = { EASY: "쉬움", MEDIUM: "보통", HARD: "어려움" };
    meta.textContent = [run.backendScenarioId + " · " + scenario, result && "난이도 " + (difficulty[result.difficulty] ?? result.difficulty),
      result && new Date(result.completedAt).toLocaleString("ko-KR") + " 완료"].filter(Boolean).join("   |   ");
    number.textContent = e.score + "점";
    ring.style.setProperty("--score", e.score + "%");
    verdict.replaceChildren(node("h3", "최종 판단 결과"));
    if (d) {
      const badge = node("span", d.decisionCorrect ? "정답" : "오답", "sg-result-badge");
      badge.dataset.correct = String(d.decisionCorrect);
      verdict.firstChild.append(badge);
      verdict.append(row("내 판단", judgments[d.judgment]), row("실제 정답", judgments[d.correctJudgment]),
        row("선택한 대응", responses[run.backendScenarioId]?.[d.responseAction] ?? d.responseAction));
    }
    summary.replaceChildren(node("h3", "종합 평가 요약"));
    if (f) summary.append(node("span", sourceLabel(f.feedbackSource), "sg-result-source"), node("p", f.summary));
    else summary.append(node("small", state.phase.endsWith("error") ? "조회 상태를 확인해 주세요." : "서버 응답을 기다리고 있습니다."));
    left.replaceChildren(node("h3", "항목별 점수"));
    const comparison = node("div", null, "sg-result-comparison");
    comparison.append(row("공통 활동 현황", activity + " / 5개"), row("조사 과정 평가", e.investigationScore + " / 40점"));
    left.append(comparison, node("p", "조사 점수는 사례별 핵심 단서를 확인한 정도에 따라 달라집니다. 활동을 모두 마쳐도 점수가 낮을 수 있습니다.", "sg-result-explanation"));
    if (result) left.append(node("p", investigationGuide(activity, e), "sg-result-guide"));
    for (const [key, label, max] of scoreFields) {
      if (key !== "investigationScore") left.append(row(label, e[key] + " / " + max + "점"));
    }
    if (result) {
      left.append(coreChecks(run, "완료한 핵심 조사 항목", e.completedChecks, "완료로 기록된 핵심 조사 항목이 없습니다."),
        coreChecks(run, "놓친 핵심 조사 항목", e.missedChecks, "누락으로 기록된 핵심 조사 항목이 없습니다."),
        node("h4", "제출한 판단 근거"), node("p", d.reason, "sg-result-reason"));
      left.append(node("small", e.riskActions.length ? "서버 위험 행동 기록 " + e.riskActions.length + "건" :
        "별도로 제공된 위험 행동 분석 항목이 없습니다.", "sg-result-risk"));
    }
    right.replaceChildren(node("h3", "교육용 피드백"));
    if (f) right.append(group("잘한 점", f.strengths), group("개선할 점", f.improvements),
      group("대응 권고", [f.recommendation]), group("사기 예방 수칙", f.preventionTips));
    else {
      const failed = state.phase.endsWith("error");
      const status = node("p", ({
        "feedback-error": "피드백 생성 또는 조회 실패", "result-error": "평가 결과 조회 실패",
        "loading-feedback": "피드백 준비 중",
      })[state.phase] ?? "평가 결과 조회 중", "sg-result-status");
      status.setAttribute("role", failed ? "alert" : "status");
      right.append(status);
      if (failed) right.append(node("p", state.error), button("다시 시도", () => {
        right.focus({preventScroll:true});
        loadResult(run, {retry:true});
      }, "sg-invest-back"));
    }
    left.scrollTop = leftScroll;
    right.scrollTop = rightScroll;
  }
  state.listeners.add(render);
  scene.events.once("shutdown", () => { active = false; state.listeners.delete(render); });
  render();
  scene.dom.updateSize();
  title.focus({preventScroll:true});
  loadResult(run);
}
