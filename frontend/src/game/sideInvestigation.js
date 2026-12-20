export const settlementLabels = Object.freeze({
  PENDING: "정산 대기", AVAILABLE: "정산 가능", PAID: "지급 완료", BLOCKED: "정산 제한",
});

export const withdrawalLabels = Object.freeze({
  AVAILABLE: "출금 가능", MINIMUM_NOT_MET: "최소 출금 조건 미충족", DEPOSIT_REQUIRED: "선입금 요구",
});

export function sideComputerEnabled(run) {
  return Boolean(run.sessionId) && run.backendScenarioId === "SIDE";
}

export function validTask(task) {
  if (!task || typeof task.id !== "string" || typeof task.taskNumber !== "string" ||
      typeof task.title !== "string" || typeof task.instructions !== "string" ||
      typeof task.completed !== "boolean" || !Number.isInteger(task.reward) || task.reward < 0 ||
      typeof task.taskType !== "string") return false;
  const c = task.comparison;
  if (task.taskType === "PRODUCT") return !!c && ["registeredPrice", "registeredQuantity", "orderPrice", "orderQuantity"]
    .every(key => Number.isInteger(c[key]));
  if (task.taskType === "DOCUMENT") return !!c && typeof c.originalText === "string" && typeof c.submittedText === "string";
  // A future type stays visible in the directory, with submission disabled.
  return true;
}

export function validSettlement(row) {
  return row && typeof row.id === "string" && typeof row.taskId === "string" &&
    Object.hasOwn(settlementLabels, row.settlementStatus) && Number.isInteger(row.paidAmount);
}

export function validSideInteraction(name, row, choice) {
  if (name === "WORK_TASK_COMPLETED") return row.completed === true && typeof row.correct === "boolean" &&
    typeof row.taskNumber === "string" && row.selectedResult === choice && ["NORMAL", "ERROR"].includes(choice);
  if (name === "SETTLEMENT_VIEWED") return validSettlement(row);
  if (name === "VIRTUAL_WITHDRAWAL_REQUESTED") return row.id === "SIDE_WITHDRAWAL" &&
    Object.hasOwn(withdrawalLabels, row.resultStatus) && Number.isSafeInteger(row.availableAmount) && typeof row.message === "string";
  return false;
}

export function applySideResult(run, name, detail, sequenceNo) {
  if (name === "WORK_TASK_COMPLETED") run.taskResults.set(detail.id, detail);
  if (name === "SETTLEMENT_VIEWED" && sequenceNo > (run.settlementDetails.get(detail.id)?.sequenceNo ?? 0)) {
    run.settlementDetails.set(detail.id, { detail, sequenceNo });
  }
  if (name === "VIRTUAL_WITHDRAWAL_REQUESTED" && sequenceNo > (run.lastWithdrawal?.sequenceNo ?? 0)) {
    run.lastWithdrawal = { detail, sequenceNo };
  }
}

export function pendingReview(run, id) {
  const pending = run.pendingEvents.get(JSON.stringify(["WORK_TASK_COMPLETED", id]));
  return pending && JSON.parse(pending.body).selectedResult;
}
