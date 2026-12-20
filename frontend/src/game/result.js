import { generateFeedback, getSessionResult, startSession } from "./api.js";
import { judgments } from "./decision.js";
import { createServerRunData } from "./state.js";

export const scoreFields = [
  ["judgmentScore", "판단 정확성", 30], ["investigationScore", "조사 과정", 40], ["responseScore", "대응 방법", 30],
];
const events = {
  FAQ_VIEWED: "공식 FAQ 확인하기", NOTICE_VIEWED: "공식 공지사항 확인하기",
  MESSAGE_VIEWED: "스마트폰에서 메시지 읽기", QUESTION_SELECTED: "메시지에 추가 질문하기", DETAIL_VIEWED: "컴퓨터에서 상세 자료 열어보기",
  OFFICIAL_INFO_VIEWED: "컴퓨터에서 공식 정보 확인하기", PHONE_INQUIRY_SELECTED: "전화로 문의해 답변 확인하기", WORK_TASK_COMPLETED: "업무 자료를 비교하고 검수 결과 제출하기",
  SETTLEMENT_VIEWED: "업무별 정산 상세 내역 확인하기", COMPUTER_PAGE_VIEWED: "컴퓨터에서 자료 열어보기",
  VIRTUAL_WITHDRAWAL_REQUESTED: "가상 출금 요청하기", NOTE_SAVED: "조사 메모 저장하기",
};
export const checkLabel = code => Object.hasOwn(events, code) ? events[code] : code;
export const sourceLabel = code => code === "AI" ? "AI 맞춤 피드백" : code === "FALLBACK" ? "규칙 기반 피드백" : code;
const nonempty = value => typeof value === "string" && !!value.trim();
const list = value => Array.isArray(value) && value.every(nonempty);
const score = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
const checks = value => Array.isArray(value) && value.every(row => row && nonempty(row.eventName) &&
  nonempty(row.targetId) && (row.score == null || score(row.score, 40)));

export function investigationGuide(activity, evaluation) {
  const prefix = activity === 5 ? "다섯 활동을 모두 마쳤습니다." : `공통 활동 5개 중 ${activity}개를 마쳤습니다.`;
  const done = evaluation.completedChecks.length, missed = evaluation.missedChecks.length;
  if (!done && !missed) return prefix + " 서버 결과에 핵심 조사 항목이 없습니다.";
  if (!missed) return prefix + " 이 사례의 핵심 조사 항목을 모두 확인했습니다.";
  if (!done && evaluation.investigationScore === 0) return prefix + " 이 사례에서 점수를 받는 핵심 조사를 수행하지 않아 조사 점수가 0점입니다.";
  return prefix + ` 아직 확인하지 못한 핵심 조사 항목이 ${missed}개 있습니다.`;
}

export function validateResult(run, data) {
  const d = data?.decision, e = data?.evaluation;
  if (!d || !e || data.sessionId !== run.sessionId || data.scenarioId !== run.backendScenarioId ||
      data.status !== "COMPLETED" || !nonempty(data.difficulty) || !nonempty(data.completedAt) ||
      !Number.isFinite(Date.parse(data.completedAt)) || !Object.hasOwn(judgments, d.judgment) ||
      !Object.hasOwn(judgments, d.correctJudgment) || typeof d.decisionCorrect !== "boolean" ||
      !nonempty(d.reason) || !nonempty(d.responseAction) || e.evaluationId !== run.decision.receipt.evaluationId ||
      !score(e.score, 100) || !scoreFields.every(([key,,max]) => score(e[key], max)) ||
      !checks(e.completedChecks) || !checks(e.missedChecks) || !Array.isArray(e.riskActions) ||
      !Object.hasOwn(data, "feedback")) throw new Error("이 세션의 평가 결과 형식을 확인할 수 없습니다.");
  return data;
}

function feedback(data, sessionId, fromPost = false) {
  if (!data || (fromPost && data.sessionId !== sessionId) || !nonempty(data.feedbackId) ||
      !nonempty(data.feedbackSource) || !nonempty(data.summary) || !nonempty(data.recommendation) ||
      ![data.strengths, data.improvements, data.preventionTips].every(list)) {
    throw new Error("서버 피드백 형식을 확인할 수 없습니다.");
  }
  return data;
}

export function resultState(run) {
  return run.report ??= { phase: "idle", data: null, feedback: null, error: "", pending: null, listeners: new Set() };
}

// Initial entry and explicit retries own the request. Rendering only observes this state.
export function loadResult(run, { retry = false, fetcher } = {}) {
  const state = resultState(run);
  if (run.decision.phase !== "completed") return;
  if (state.pending) return state.pending;
  if (state.phase !== "idle" && !(retry && ["result-error", "feedback-error"].includes(state.phase))) return;
  const cached = state.phase === "idle" ? run.decision.result : null;
  const change = (phase, error = "") => {
    Object.assign(state, { phase, error });
    for (const listener of state.listeners) listener();
  };
  async function read(existing) {
    const result = validateResult(run, existing ?? await getSessionResult(run.sessionId, fetcher));
    state.data = result;
    run.decision.result = result;
    return result;
  }
  function accept(value) {
    state.feedback = value;
    state.data = { ...state.data, feedback: value };
    run.decision.result = state.data;
    change("ready");
  }
  async function load() {
    change(state.data ? "loading-feedback" : "loading-result");
    try {
      const result = await read(cached);
      if (result.feedback !== null) {
        accept(feedback(result.feedback, run.sessionId));
        return;
      }
      change("loading-feedback");
      try {
        accept(feedback(await generateFeedback(run.sessionId, fetcher), run.sessionId, true));
      } catch (postError) {
        // A timed-out POST may already have committed. Read before offering another attempt.
        const recovered = await read();
        if (recovered.feedback === null) throw postError;
        accept(feedback(recovered.feedback, run.sessionId));
      }
    } catch (error) {
      change(state.data ? "feedback-error" : "result-error", error.message);
    }
  }
  state.pending = Promise.resolve().then(load).finally(() => { state.pending = null; });
  return state.pending;
}

export async function newAttempt(run, fetcher) {
  const data = await startSession(run.scenarioId, fetcher);
  if (data.sessionId === run.sessionId) throw new Error("새 세션을 확인하지 못했습니다.");
  return createServerRunData(run.scenarioId, data);
}
