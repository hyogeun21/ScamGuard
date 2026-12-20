import { postEvent, eventUuid } from "./api.js";
import { addEvidence } from "./notebook.js";
import { rememberOnce } from "./state.js";
import { applySideResult, sideComputerEnabled, validSideInteraction } from "./sideInvestigation.js";

export function serverInvestigationEnabled(type) {
  return ["smartphone", "computer", "telephone", "notebook", "door"].includes(type);
}

export const pageEvents = Object.freeze({
  GENERAL: "COMPUTER_PAGE_VIEWED",
  DETAIL: "DETAIL_VIEWED",
  OFFICIAL: "OFFICIAL_INFO_VIEWED",
});

export function pendingQuestion(run, id) {
  return run.pendingEvents.has(JSON.stringify(["QUESTION_SELECTED", id]));
}

function applyEvent(run, name, targetId, response) {
  const detail = response.interaction;
  if (sideComputerEnabled(run)) applySideResult(run, name, detail, response.sequenceNo);
  const messages = new Map(run.messages.map(message => [message.id, message]));
  for (const message of response.newlyUnlockedMessages) messages.set(message.id, message);
  if (name === "MESSAGE_VIEWED") {
    messages.set(detail.id, detail);
    rememberOnce(run.viewedMessageIds, targetId);
  }
  if (Object.values(pageEvents).includes(name)) rememberOnce(run.viewedPageIds, targetId);
  if (name === "QUESTION_SELECTED") run.answers.set(targetId, detail);
  if (name === "PHONE_INQUIRY_SELECTED") {
    run.phoneAnswers.set(targetId, detail);
    rememberOnce(run.usedInquiryIds, targetId);
  }

  // A restored event may arrive after a newer action in another overlay.
  if (response.sequenceNo > run.lastSequenceNo) {
    run.lastSequenceNo = response.sequenceNo;
    run.currentStepId = response.currentStepId;
    run.unlockedMessageIds = response.unlockedMessageIds;
    for (const key of ["settlements", "withdrawalPolicy", "unlockedTaskIds"]) {
      if (Object.hasOwn(response, key)) run[key] = response[key];
    }
  }
  run.messages = run.unlockedMessageIds.map(id => messages.get(id)).filter(Boolean);
}

function validInteraction(name, detail, targetId, selectedResult) {
  if (!detail || detail.id !== targetId) return false;
  if (validSideInteraction(name, detail, selectedResult)) return true;
  if (name === "MESSAGE_VIEWED") return typeof detail.text === "string";
  if (name === "QUESTION_SELECTED") return typeof detail.prompt === "string" && typeof detail.answer === "string";
  if (name === "PHONE_CALL_STARTED") return detail.contactActorId === targetId && typeof detail.displayName === "string";
  if (name === "PHONE_INQUIRY_SELECTED") return typeof detail.contactActorId === "string" &&
    typeof detail.questionText === "string" && typeof detail.answer === "string";
  return typeof detail.title === "string" && typeof detail.body === "string" &&
    pageEvents[detail.pageType] === name;
}

export function investigate(run, name, targetId, fetcher, selectedResult) {
  const key = JSON.stringify([name, targetId]);
  let pending = run.pendingEvents.get(key);
  if (!pending) {
    const eventId = eventUuid();
    const body = JSON.stringify({
      eventId, sessionId: run.sessionId, eventName: name, targetId,
      elapsedMs: Math.max(0, Date.now() - run.startedAt),
      ...(name === "WORK_TASK_COMPLETED" ? { selectedResult } : {}),
    });
    pending = { eventId, body, selectedResult };
    run.pendingEvents.set(key, pending);
  }
  if (pending.request) return pending.request;

  pending.request = postEvent(pending.body, fetcher).then(response => {
    if (response?.eventId !== pending.eventId || !validInteraction(name, response.interaction, targetId, pending.selectedResult) ||
        !Number.isInteger(response.sequenceNo) || !Array.isArray(response.newlyUnlockedMessages) ||
        !Array.isArray(response.unlockedMessageIds) || typeof response.currentStepId !== "string") {
      throw new Error("조사 응답을 확인할 수 없습니다. 같은 요청으로 다시 시도하세요.");
    }
    applyEvent(run, name, targetId, response);
    run.pendingEvents.delete(key);
    return response.interaction;
  }).catch(error => {
    pending.request = null;
    // A definitive rejection ends the action. Ambiguous failures retain the exact wire payload.
    if ([400, 404, 409].includes(error.status)) run.pendingEvents.delete(key);
    throw error;
  });
  return pending.request;
}

export function addDraft(run, text) {
  if (run.sessionId) return addEvidence(run, { kind: "legacy", id: eventUuid(), text });
  run.memo = run.memo ? run.memo + "\n\n" + text : text;
  run.memoSaved = false;
}

export function submitWorkTask(run, task, selectedResult, fetcher) {
  if (!sideComputerEnabled(run)) return Promise.reject(new Error("SIDE 세션에서만 검수할 수 있습니다."));
  const cached = run.taskResults.get(task.id);
  if (cached) return Promise.resolve(cached);
  if (!["PRODUCT", "DOCUMENT"].includes(task.taskType) || !["NORMAL", "ERROR"].includes(selectedResult)) {
    return Promise.reject(new Error("업무 유형과 검수 선택을 확인하세요."));
  }
  if (task.completed && !run.pendingEvents.has(JSON.stringify(["WORK_TASK_COMPLETED", task.id]))) {
    return Promise.reject(new Error("이미 완료한 업무입니다."));
  }
  return investigate(run, "WORK_TASK_COMPLETED", task.id, fetcher, selectedResult);
}

export function phoneInquiryAnswer(run, inquiryId, fetcher) {
  const answer = run.phoneAnswers.get(inquiryId);
  return answer ? Promise.resolve(answer) : investigate(run, "PHONE_INQUIRY_SELECTED", inquiryId, fetcher);
}
