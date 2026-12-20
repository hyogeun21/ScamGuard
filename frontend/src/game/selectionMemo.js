import { addExcerpt } from "./notebook.js";

export function addSelectionToMemo(run, text, confirm, context) {
  const value = text.trim();
  if (!run || !value || !confirm(value)) return false;
  if (run.sessionId) return addExcerpt(run, value, context);
  run.memo = run.memo ? `${run.memo}\n\n${value}` : value;
  return true;
}

export function installSelectionMemo(scene) {
  let pending = "";
  let context;
  let action;
  let status;
  const clear = () => {
    pending = "";
    action?.remove();
    status?.remove();
    action = status = null;
  };
  const update = () => {
    if (scene.closing || !["smartphone", "telephone", "computer"].includes(scene.type)) return clear();
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return clear();
    const range = selection.getRangeAt(0);
    const element = (node) => node.nodeType === 1 ? node : node.parentElement;
    const content = element(range.startContainer)?.closest("[data-memo-scope]") ?? scene.root.querySelector(".sg-content");
    if (!content || !scene.root.contains(content) || !content.contains(range.startContainer) || !content.contains(range.endContainer) ||
        element(range.startContainer)?.closest("button,input,textarea") ||
        element(range.endContainer)?.closest("button,input,textarea")) return clear();
    const text = selection.toString().trim();
    if (!text) return clear();
    pending = text;
    const origin = element(range.startContainer)?.closest("[data-memo-ref]");
    context = {
      source: content.dataset.memoSource || ({ smartphone: "스마트폰", telephone: "전화 문의", computer: "컴퓨터" })[scene.type],
      ref: origin?.contains(range.endContainer) && origin.dataset.memoRef || undefined,
    };
    if (action) return;
    const tools = scene.root.querySelector("[data-selection-tools]");
    if (tools) {
      action = document.createElement("button");
      action.type = "button";
      action.textContent = "선택한 문구 메모에 추가";
    } else {
      action = scene.imageButton("notebookAddSelection", "조사 메모에 추가", () => {}, 306, 73);
      action.setAttribute("aria-label", "선택한 내용을 조사 메모에 추가");
    }
    // Preserve the selected range when clicking the image button.
    action.addEventListener("pointerdown", (event) => event.preventDefault());
    action.addEventListener("click", () => {
      if (scene.closing) return;
      const snapshot = pending;
      const added = addSelectionToMemo(scene.run, snapshot, (value) =>
        window.confirm(`선택한 내용을 조사 메모에 추가할까요?\n\n${value}`), context);
      if (!added) return;
      clear();
      window.getSelection()?.removeAllRanges();
      status = document.createElement("div");
      status.className = "sg-selection-status";
      status.setAttribute("role", "status");
      status.textContent = "조사 메모에 추가했습니다.";
      (tools ?? scene.root).append(status);
      scene.content?.focus({ preventScroll: true });
    });
    action.classList.add("sg-selection-add");
    (tools ?? scene.root).append(action);
  };
  document.addEventListener("selectionchange", update);
  document.addEventListener("pointerup", update);
  const reset = () => clear();
  return {
    reset,
    dispose() {
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("pointerup", update);
      clear();
    },
  };
}
