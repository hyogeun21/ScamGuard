import { getScenario } from "./content.js";
import { checkDecision, confirmDecision, judgments, REASON_LIMIT, responses, submitDecision } from "./decision.js";
import { button, node, closeButton } from "./investigationElements.js";
import { steps } from "./investigationUI.js";
import { evidenceLabels, loadNotebook, notebook, notebookStatus } from "./notebook.js";
import { roomHUDData } from "./roomHUD.js";
import { openResult } from "./resultUI.js";
import "./decision.css";

const activities = ["스마트폰", "컴퓨터", "전화 문의", "메모장"];
const backStyle = "sg-invest-back", primary = "sg-invest-primary";

function choiceGroup(title, options, draft, key) {
  const group = node("fieldset");
  group.append(node("legend", title));
  for (const [code, caption] of Object.entries(options)) {
    const label = node("label", null, "sg-decision-choice");
    const input = node("input");
    input.type = "radio";
    input.name = key;
    input.value = code;
    input.checked = draft[key] === code;
    input.addEventListener("change", () => { draft[key] = code; });
    label.append(input, caption);
    group.append(label);
  }
  return group;
}

export function openDecision(scene) {
  const { run, root } = scene;
  const d = run.decision, book = notebook(run);
  const caseTitle = getScenario(run.scenarioId).title;
  const actions = responses[run.backendScenarioId] ?? {};
  root.className = "sg-window sg-investigation sg-decision";
  const stepsBar = steps(2);
  const panel = node("main", null, "sg-decision-panel");
  const header = node("header");
  const title = node("h2", "최종 판단");
  title.id = "sg-dialog-title";
  header.append(title, node("p", "조사 기록을 참고해 이 사례에 대한 판단과 대응 방법을 선택하세요."));
  header.append(closeButton(() => scene.close()));
  const columns = node("div", null, "sg-decision-columns");
  const record = node("section", null, "sg-decision-record");
  record.setAttribute("aria-label", "조사 기록");
  record.tabIndex = 0;
  const form = node("section", null, "sg-decision-form");
  const reasonLabel = node("label", "판단 근거");
  reasonLabel.htmlFor = "sg-decision-reason";
  const reason = node("textarea");
  reason.id = reasonLabel.htmlFor;
  reason.maxLength = REASON_LIMIT;
  reason.value = d.reason;
  reason.placeholder = "어떤 조사 내용이 판단에 영향을 주었나요?";
  const length = node("small", null, "sg-decision-length");
  const updateLength = () => { length.textContent = reason.value.length.toLocaleString() + " / 2,000자"; };
  reason.addEventListener("input", () => { d.reason = reason.value; updateLength(); });
  updateLength();
  const reasonRow = node("div", null, "sg-decision-row");
  reasonRow.append(reasonLabel, length);
  form.append(choiceGroup("사례 판단", judgments, d, "judgment"),
    choiceGroup("대응 방법", actions, d, "responseAction"), reasonRow, reason);
  const notice = node("span");
  notice.setAttribute("role", "alert");
  form.addEventListener("input", () => { d.message = ""; notice.textContent = ""; });
  columns.append(record, form);
  const footer = node("footer");
  const submit = button("최종 판단 제출", () => {
    if (confirmDecision(run)) showPhase();
    else {
      notice.textContent = d.message;
      const field = !d.judgment ? "judgment" : !d.responseAction ? "responseAction" : null;
      (field ? form.querySelector(`input[name="${field}"]`) : reason)?.focus();
    }
  }, primary);
  footer.append(notice, button("방으로 돌아가기", () => scene.close(), backStyle), submit);
  panel.append(header, columns, footer);
  root.append(stepsBar, panel);
  const hud = () => roomHUDData(run, caseTitle);
  function updateRecord() {
    const info = hud();
    const scroll = record.scrollTop;
    const heading = node("div", null, "sg-decision-row");
    heading.append(node("h3", "조사 기록"), node("span", run.backendScenarioId + " · " + caseTitle, "sg-invest-badge"));
    const progress = node("div", null, "sg-decision-progress");
    activities.forEach((name, i) => {
      const item = node("span", name + (info.done[i] ? " · 완료" : " · 미완료"));
      item.dataset.done = String(info.done[i]);
      progress.append(item);
    });
    record.replaceChildren(heading, node("p", info.title), node("h4", "활동 현황  " + info.count + " / 5"), progress,
      node("h4", "수집한 근거  " + book.evidence.length + "개"));
    for (const entry of book.evidence) {
      const card = node("article");
      card.append(node("small", [evidenceLabels[entry.kind], entry.source].filter(Boolean).join(" · ")));
      if (entry.title) card.append(node("strong", entry.title));
      card.append(node("p", entry.text));
      record.append(card);
    }
    if (!book.evidence.length) record.append(node("p", "현재 표시할 근거가 없습니다.", "sg-invest-muted"));
    const noteHeader = node("div", null, "sg-decision-row");
    noteHeader.append(node("h4", "직접 작성한 메모"), node("small", book.read ? "조회 중" : notebookStatus(book)));
    record.append(noteHeader, node("p", book.note || "현재 표시할 메모가 없습니다.", "sg-decision-note"));
    if (book.readError) record.append(node("p", "서버 메모 조회 실패 · 현재 세션에 있는 기록을 표시합니다.", "sg-decision-warning"));
    record.scrollTop = scroll;
  }

  let layer;
  let mounted = true;
  function cancelConfirm() {
    d.phase = "editing";
    showPhase();
    submit.focus();
  }
  async function perform(operation) {
    const pending = operation(run);
    showPhase();
    await pending;
    if (mounted) showPhase();
  }
  function showPhase() {
    layer?.remove();
    if (d.phase === "completed") {
      book.listeners.delete(updateRecord);
      openResult(scene);
      return;
    }
    panel.inert = !["editing", "failed"].includes(d.phase);
    notice.textContent = d.message;
    if (!panel.inert) return;
    layer = node("div", null, "sg-decision-layer");
    const box = node("section", null, "sg-decision-dialog");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "sg-decision-modal-title");
    box.tabIndex = -1;
    const heading = node("h2");
    heading.id = "sg-decision-modal-title";
    const controls = node("div", null, "sg-decision-controls");
    box.append(node("span", "최종 판단", "sg-invest-badge"), heading);
    if (d.phase === "confirming") {
      heading.textContent = "최종 판단을 제출할까요?";
      box.append(node("p", judgments[d.judgment] + "  ·  " + actions[d.responseAction], "sg-decision-selection"),
        node("p", "제출하면 이 세션의 판단을 수정하거나 조사를 계속할 수 없습니다."));
      const pending = activities.filter((_, i) => !hud().done[i]);
      if (pending.length) box.append(node("small", "미완료 조사 · " + pending.join(", ")));
      if (book.dirty || book.pending || book.readError || book.write) {
        box.append(node("small", "메모 상태 · " + notebookStatus(book) + (book.readError ? " (조회 실패)" : "")));
      }
      controls.append(button("돌아가기", cancelConfirm, backStyle),
        button("최종 제출", () => perform(submitDecision), primary));
    } else if (d.phase === "unknown") {
      heading.textContent = "완료 여부 확인 필요";
      box.append(node("p", d.message));
      controls.append(button("시나리오 선택으로", () => scene.leave("Scenario"), backStyle),
        button("결과 다시 조회", () => perform(checkDecision), primary));
    } else {
      heading.textContent = d.phase === "checking" ? "완료 여부 확인 중" : "판단 제출 중";
      box.setAttribute("aria-busy", "true");
    }
    box.append(controls);
    layer.append(box);
    root.append(layer);
    (controls.querySelector("button") || box).focus({ preventScroll: true });
  }
  scene.decisionClose = () => {
    if (d.phase === "confirming") { cancelConfirm(); return false; }
    return ["editing", "failed"].includes(d.phase);
  };
  book.listeners.add(updateRecord);
  scene.events.once("shutdown", () => { mounted = false; book.listeners.delete(updateRecord); });
  if (!book.loaded && d.phase !== "completed") loadNotebook(run);
  updateRecord();
  showPhase();
  scene.dom.updateSize();
  if (!panel.inert) record.focus({ preventScroll: true });
}
