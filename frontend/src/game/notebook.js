import { eventUuid, getMemo, putMemo } from "./api.js";

export const MEMO_LIMIT = 5000;
const prefix = "ScamGuard.memo/1\n";
export const evidenceLabels = {
  message: "메시지", question: "추가 질문", page: "컴퓨터 자료", phone: "전화 문의",
  product: "상품 비교", document: "문서 비교", review: "검수 결과", settlement: "정산 상세",
  withdrawal: "가상 출금", selection: "선택 문구", legacy: "기존 메모",
};

export function encodeNotebook({ evidence, note }) {
  return evidence.length || note ? prefix + JSON.stringify({ evidence, note }) : "";
}

export function decodeNotebook(text) {
  if (text.startsWith(prefix)) {
    try {
      const data = JSON.parse(text.slice(prefix.length));
      const ids = new Set();
      if (typeof data?.note === "string" && Array.isArray(data.evidence) && data.evidence.every(row => {
        if (!row || typeof row.id !== "string" || !row.id || ids.has(row.id) ||
            typeof row.kind !== "string" || !Object.hasOwn(evidenceLabels, row.kind) || typeof row.text !== "string" ||
            !["ref", "source", "title"].every(key => row[key] === undefined || typeof row[key] === "string")) return false;
        ids.add(row.id);
        return true;
      })) return { evidence: data.evidence, note: data.note };
    } catch { /* Keep the original text available for recovery. */ }
  }
  return { evidence: [], note: text };
}

export function notebook(run) {
  if (!run.notebook) {
    const legacy = run.memo || "";
    run.notebook = {
      evidence: [], note: legacy, noteEdited: Boolean(legacy), dirty: Boolean(legacy),
      loaded: false, everSaved: Boolean(run.memoSaved), readError: "", saveError: "",
      read: null, write: null, pending: null, writeEpoch: 0, sequence: 0,
      removed: new Set(), listeners: new Set(),
    };
  }
  return run.notebook;
}

function notify(n) { for (const listener of n.listeners) listener(); }
function changed(n) { n.dirty = true; n.saveError = ""; notify(n); }

export function addEvidence(run, entry) {
  const n = notebook(run);
  if (n.evidence.some(row => row.id === entry.id)) return false;
  n.evidence = [...n.evidence, entry];
  n.removed.delete(entry.id);
  changed(n);
  return true;
}

export function addExcerpt(run, text, { source, ref } = {}) {
  const n = notebook(run);
  if (n.evidence.some(row => row.kind === "selection" && row.source === source && row.ref === ref && row.text === text)) return false;
  return addEvidence(run, { id: eventUuid(), kind: "selection", source, ref, text });
}

export function removeEvidence(run, id) {
  const n = notebook(run);
  n.evidence = n.evidence.filter(row => row.id !== id);
  if (!n.loaded) n.removed.add(id);
  changed(n);
}

export function editNote(run, text) {
  const n = notebook(run);
  if (n.note === text) return;
  n.note = text;
  n.noteEdited = true;
  changed(n);
}

export function notebookStatus(n) {
  if (n.write) return "저장 중";
  if (n.saveError) return "저장 실패";
  if (n.dirty || n.pending) return "미저장";
  if (n.readError && !n.loaded) return "조회 실패";
  if (n.everSaved) return "저장 완료";
  return "작성된 내용 없음";
}

export function loadNotebook(run, fetcher) {
  const n = notebook(run);
  if (n.read) return n.read;
  const epoch = n.writeEpoch;
  n.readError = "";
  n.read = getMemo(run.sessionId, fetcher).then(text => {
    if (epoch !== n.writeEpoch || n.write) return;
    const stored = decodeNotebook(text);
    if (!n.loaded) {
      // Evidence can be collected and notes edited before the first successful GET.
      const merged = new Map(stored.evidence.filter(row => !n.removed.has(row.id)).map(row => [row.id, row]));
      for (const row of n.evidence) {
        if (row.kind === "selection" && stored.evidence.some(item => item.kind === row.kind &&
            item.ref === row.ref && item.source === row.source && item.text === row.text && merged.has(item.id))) continue;
        merged.set(row.id, row);
      }
      if (n.noteEdited && stored.note && stored.note !== n.note) {
        const prior = { id: eventUuid(), kind: "legacy", text: stored.note };
        merged.set(prior.id, prior);
      }
      n.evidence = [...merged.values()];
      if (!n.noteEdited) n.note = stored.note;
      n.removed.clear();
    } else if (!n.dirty && !n.pending) {
      n.evidence = stored.evidence;
      n.note = stored.note;
    }
    n.loaded = true;
    if (text) n.everSaved = true;
  }).catch(error => { n.readError = error.message; }).finally(() => {
    n.read = null;
    notify(n);
  });
  notify(n);
  return n.read;
}

export function saveNotebook(run, fetcher) {
  const n = notebook(run);
  if (n.write) return n.write;
  const target = encodeNotebook(n);
  if (!n.loaded || n.readError || n.read || target.length > MEMO_LIMIT) return Promise.reject(new Error("조회 상태와 저장 용량을 확인하세요."));
  n.writeEpoch++;
  n.saveError = "";
  async function send(payload) {
    n.pending = payload;
    const result = await putMemo(run.sessionId, payload, fetcher);
    if (result.sequenceNo >= n.sequence) {
      n.sequence = result.sequenceNo;
      n.everSaved = true;
      n.dirty = encodeNotebook(n) !== payload.memoText;
    }
    n.pending = null;
  }
  // Resolve an ambiguous earlier write first so it cannot arrive after a newer edit.
  const prior = n.pending;
  n.write = (async () => {
    if (prior) await send(prior);
    if (!prior || prior.memoText !== target) await send({ eventId: eventUuid(), memoText: target });
  })().catch(error => {
    if ([400, 404, 409].includes(error.status)) n.pending = null;
    n.saveError = error.message;
    throw error;
  }).finally(() => {
    n.writeEpoch++;
    n.write = null;
    notify(n);
  });
  notify(n);
  return n.write;
}
