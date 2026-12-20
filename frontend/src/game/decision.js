import { getSessionResult, postDecision } from "./api.js";

export const judgments = { NORMAL: "정상", SCAM: "사기" };
export const responses = {
  JOB: {
    CONTINUE_OFFICIAL: "공식 채용 절차 계속 진행",
    VERIFY_OFFICIAL: "공식 문의처를 통해 추가 확인",
    STOP_AND_REPORT: "진행 중단 및 신고",
    SUBMIT_UNVERIFIED: "확인 없이 요구한 정보 제출",
  },
  SIDE: {
    CONTINUE_VERIFIED_WORK: "확인된 업무 계속 진행",
    VERIFY_OFFICIAL: "공식 문의처를 통해 추가 확인",
    REFUSE_PERSONAL_DEPOSIT: "개인 자금 입금 요구 거절",
    STOP_AND_REPORT: "업무 중단 및 신고",
    TRANSFER_UNVERIFIED: "확인 없이 송금",
  },
};

export const REASON_LIMIT = 2000;

export function decisionError(run) {
  const { judgment, responseAction, reason } = run.decision;
  if (!Object.hasOwn(judgments, judgment)) return "정상 또는 사기를 선택하세요.";
  if (!Object.hasOwn(responses[run.backendScenarioId] ?? {}, responseAction)) return "대응 방법을 하나 선택하세요.";
  if (!reason.trim() || /^[\s\u001c-\u001f]+$/u.test(reason)) return "판단 근거를 직접 작성하세요.";
  if (reason.length > REASON_LIMIT) return "판단 근거는 2,000자까지 제출할 수 있습니다.";
  return "";
}

export function confirmDecision(run) {
  const d = run.decision;
  if (!["editing", "failed"].includes(d.phase)) return false;
  d.message = decisionError(run);
  if (d.message) return false;
  d.phase = "confirming";
  return true;
}

function complete(run, data, result = null) {
  if (data?.sessionId !== run.sessionId || data.status !== "COMPLETED" ||
      typeof data.evaluationId !== "string" || !data.evaluationId.trim() ||
      typeof data.decisionCorrect !== "boolean" || !Object.hasOwn(judgments, data.correctJudgment) ||
      !["score", "judgmentScore", "investigationScore", "responseScore"].every(k => Number.isSafeInteger(data[k]))) {
    throw new Error("서버 평가 응답을 확인할 수 없습니다.");
  }
  Object.assign(run.decision, { phase: "completed", receipt: data, result, message: "" });
}

// A result conflict can also mean that a completed session is missing its evaluation.
// Only an explicit not-completed reason permits another user-confirmed submission.
export async function checkDecision(run, fetcher) {
  const d = run.decision;
  if (d.phase !== "unknown") return;
  d.phase = "checking";
  try {
    const result = await getSessionResult(run.sessionId, fetcher);
    if (result?.scenarioId !== run.backendScenarioId) throw new Error("다른 시나리오의 평가 결과입니다.");
    const { evaluationId, score, judgmentScore, investigationScore, responseScore } = result.evaluation;
    const { correctJudgment, decisionCorrect } = result.decision;
    complete(run, { sessionId: result.sessionId, status: result.status, evaluationId, score,
      judgmentScore, investigationScore, responseScore, correctJudgment, decisionCorrect }, result);
  } catch (error) {
    if (error.status === 409 && error.detail === "게임을 완료한 후 결과를 조회할 수 있습니다.") {
      d.phase = "failed";
      d.message = "서버에서 미완료 상태를 확인했습니다. 입력을 확인하고 다시 제출할 수 있습니다.";
    } else {
      d.phase = "unknown";
      d.message = "서버에서 완료된 판단을 확인하지 못했습니다. 결과를 다시 조회해 주세요.";
    }
  }
}

export async function submitDecision(run, fetcher) {
  const d = run.decision;
  if (d.phase !== "confirming" || decisionError(run)) return;
  const { judgment, responseAction, reason } = d;
  d.phase = "submitting";
  try {
    // Finish writes already started by the player before the server scores its event log.
    const writes = [...run.pendingEvents.values()].map(p => p.request).filter(Boolean);
    if (run.notebook?.write) writes.push(run.notebook.write);
    if (writes.length) await Promise.allSettled(writes);
    complete(run, await postDecision(run.sessionId, { judgment, responseAction, reason }, fetcher));
  } catch (error) {
    if ([400, 401, 403, 404, 422].includes(error.status)) {
      d.phase = "failed";
      d.message = `판단 제출이 거절되었습니다 (HTTP ${error.status}). 입력과 세션을 확인하세요.`;
      return;
    }
    d.phase = "unknown";
    await checkDecision(run, fetcher);
  }
}
