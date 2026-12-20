import { button, node, closeButton } from "./investigationElements.js";
import { steps } from "./investigationUI.js";
import { editNote, encodeNotebook, evidenceLabels, loadNotebook, MEMO_LIMIT, notebook, notebookStatus, removeEvidence, saveNotebook } from "./notebook.js";
import "./notebook.css";

const marks = { message: "✉", question: "?", phone: "☎", page: "▣", product: "▦", document: "▤",
  review: "✓", settlement: "▥", withdrawal: "₩", selection: "❝", legacy: "▤" };

export function openNotebook(scene) {
  const { root, run } = scene;
  const n = notebook(run);
  root.className = "sg-window sg-investigation sg-notes";
  const panel = node("div", null, "sg-notes-panel");
  const heading = node("header", null, "sg-notes-heading");
  const title = node("h2", "조사 메모장");
  title.id = "sg-dialog-title";
  const state = node("span", null, "sg-notes-state");
  state.setAttribute("role", "status");
  heading.append(title, state);
  const columns = node("div", null, "sg-notes-columns");
  const left = node("section");
  const listTitle = node("h3", "수집한 근거");
  const count = node("small");
  listTitle.append(count);
  const list = node("div", null, "sg-notes-list");
  left.append(listTitle, list);
  const right = node("section");
  const label = node("label", "직접 작성한 메모");
  label.htmlFor = "sg-note-text";
  const input = node("textarea");
  input.id = label.htmlFor;
  input.placeholder = "수집한 근거를 참고해 확인한 점과 더 알아볼 내용을 정리하세요.";
  input.addEventListener("input", () => editNote(run, input.value));
  const length = node("small");
  right.append(label, input, length);
  columns.append(left, right);
  const footer = node("footer");
  const notice = node("span");
  notice.setAttribute("role", "status");
  const retry = button("다시 조회", () => loadNotebook(run), "sg-invest-back");
  const back = button("방으로", () => scene.close(), "sg-invest-back");
  const save = button("메모 저장", () => saveNotebook(run).catch(() => {}), "sg-invest-primary");
  footer.append(notice, retry, back, save);
  panel.append(heading, columns, footer);
  root.append(steps(), panel, closeButton(() => scene.close()));

  let rendered;
  function update() {
    const size = encodeNotebook(n).length;
    const status = notebookStatus(n);
    state.textContent = !n.loaded && n.read ? "조회 중" : n.readError && !n.loaded ? "조회 실패" : status;
    state.dataset.saved = String(status === "저장 완료");
    count.textContent = n.evidence.length + "개";
    if (input.value !== n.note) input.value = n.note;
    length.textContent = "직접 작성 " + n.note.length.toLocaleString() + "자  ·  전체 저장 용량 " + size.toLocaleString() + " / 5,000자";
    length.classList.toggle("sg-notes-error", size > MEMO_LIMIT);
    if (rendered !== n.evidence || !n.evidence.length) {
      rendered = n.evidence;
      list.replaceChildren();
      if (!rendered.length) list.append(node("p", !n.loaded ? (n.readError ? "저장된 근거를 조회하지 못했습니다." : "서버 메모를 확인하고 있습니다.") :
        "조사 화면에서 메모에 추가한 근거가 여기에 표시됩니다.", "sg-notes-empty"));
      for (const entry of rendered) {
        const card = node("article");
        const row = node("div", null, "sg-notes-cardhead");
        const mark = node("span", marks[entry.kind], "sg-notes-mark");
        mark.setAttribute("aria-hidden", "true");
        row.append(mark, node("strong", evidenceLabels[entry.kind]), node("small", entry.source || "출처 미제공"));
        const del = button("삭제", () => {
          const index = n.evidence.indexOf(entry);
          removeEvidence(run, entry.id);
          (list.querySelectorAll("button")[Math.min(index, n.evidence.length - 1)] || input).focus();
        }, "sg-notes-delete");
        del.setAttribute("aria-label", (entry.title || evidenceLabels[entry.kind]) + " 근거 삭제");
        row.append(del);
        card.append(row);
        if (entry.title) card.append(node("h4", entry.title));
        if (entry.text.length > 240 || entry.text.split("\n").length > 5) {
          const original = node("details");
          original.append(node("summary", "근거 원문 보기"), node("p", entry.text));
          card.append(original);
        } else card.append(node("p", entry.text));
        list.append(card);
      }
    }
    const error = n.readError || n.saveError;
    notice.textContent = error || (size > MEMO_LIMIT ? "전체 5,000자를 초과했습니다. 근거나 작성 내용을 줄여 주세요." :
      n.dirty || n.pending ? "새로고침하거나 게임을 종료하면 미저장 내용이 사라질 수 있습니다." : "");
    notice.classList.toggle("sg-notes-error", Boolean(error) || size > MEMO_LIMIT);
    retry.hidden = !n.readError;
    save.textContent = n.write ? "저장 중…" : n.saveError ? "다시 저장" : "메모 저장";
    save.disabled = !n.loaded || !!(n.read || n.readError || n.write) || size > MEMO_LIMIT || status === "저장 완료";
  }
  n.listeners.add(update);
  scene.events.once("shutdown", () => n.listeners.delete(update));
  loadNotebook(run);
  update();
  scene.dom.updateSize();
  back.focus({ preventScroll: true });
}
