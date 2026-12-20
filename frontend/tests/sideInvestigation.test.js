import test from "node:test";
import assert from "node:assert/strict";
import { getWorkTasks } from "../src/game/api.js";
import { addDraft, investigate, submitWorkTask } from "../src/game/investigation.js";
import { createServerRunData } from "../src/game/state.js";
import { pendingReview, sideComputerEnabled } from "../src/game/sideInvestigation.js";
import { roomHUDData } from "../src/game/roomHUD.js";

const session = (scenarioId = "SIDE") => createServerRunData(2, {
  sessionId: crypto.randomUUID(), scenarioId, currentStepId: "first", messages: [],
});
const product = { id: "P", taskNumber: "P-1", title: "상품", taskType: "PRODUCT",
  instructions: "수량 비교", comparison: { registeredPrice: 100, registeredQuantity: 1, orderPrice: 100, orderQuantity: 2 },
  reward: 50, completed: false };
const doc = { ...product, id: "D", taskNumber: "D-1", taskType: "DOCUMENT",
  comparison: { originalText: "원문", submittedText: "제출문" }, completed: true };
function response(body, interaction, fields = {}) {
  return Response.json({ eventId: JSON.parse(body).eventId, sequenceNo: 1, interaction,
    unlockedMessageIds: [], newlyUnlockedMessages: [], currentStepId: "next", ...fields });
}

test("work directory validates both comparison types, empty/complete tasks and API route", async () => {
  for (const rows of [[], [product, doc]]) {
    assert.deepEqual(await getWorkTasks("a/b", async url => {
      assert.equal(url, "/api/sessions/a%2Fb/work-tasks");
      return Response.json(rows);
    }), rows);
  }
  for (const bad of [{}, [{ ...product, comparison: {} }], [{ ...doc, comparison: product.comparison }], [{ ...doc, reward: "50" }]]) {
    await assert.rejects(getWorkTasks("S", async () => Response.json(bad)), /목록 형식/);
  }
  assert.equal(sideComputerEnabled(session("JOB")), false);
  assert.equal(sideComputerEnabled({}), false);
  assert.equal(sideComputerEnabled(session()), true);
});

test("a lost review shares one request, locks the original decision, and can recover a completed task", async () => {
  const run = session(), other = session(), bodies = [];
  const result = { id: "P", taskNumber: "P-1", correct: false, completed: true, selectedResult: "NORMAL" };
  const send = async (_, { body }) => {
    bodies.push(body);
    if (bodies.length === 1) throw new TypeError("lost response");
    return response(body, result, { unlockedTaskIds: ["P","D"], settlements: [], withdrawalPolicy: { conditions: "변경" } });
  };
  const first = submitWorkTask(run, product, "NORMAL", send);
  assert.equal(first, submitWorkTask(run, product, "ERROR", send));
  await assert.rejects(first);
  assert.equal(pendingReview(run, "P"), "NORMAL");
  run.startedAt -= 2000;
  assert.deepEqual(await submitWorkTask(run, { ...product, completed: true }, "ERROR", send), result);
  assert.equal(bodies[0], bodies[1]);
  assert.equal(JSON.parse(bodies[1]).selectedResult, "NORMAL");
  assert.deepEqual(await submitWorkTask(run, product, "NORMAL", send), result);
  assert.equal(bodies.length, 2);
  assert.equal(other.taskResults.size, 0);
  assert.deepEqual(run.unlockedTaskIds, ["P","D"]);
  assert.equal(run.withdrawalPolicy.conditions, "변경");
  assert.equal(roomHUDData(run, "SIDE").count, 0);
  addDraft(run, result.taskNumber + " · 검수 완료");
  assert.equal(roomHUDData(run, "SIDE").evidenceCount, 1);
  assert.match(run.notebook.evidence[0].text, /P-1/);
});

test("ERROR is submitted explicitly and unsupported, completed or unselected reviews are rejected", async () => {
  const run = session();
  await assert.rejects(submitWorkTask(run, product, null));
  await assert.rejects(submitWorkTask(run, doc, "ERROR"));
  await assert.rejects(submitWorkTask(run, { ...product, taskType: "OTHER" }, "ERROR"));
  await assert.rejects(submitWorkTask(session("JOB"), product, "ERROR"));
  await submitWorkTask(run, { ...doc, completed: false }, "ERROR", async (_, { body }) => {
    assert.equal(JSON.parse(body).selectedResult, "ERROR");
    return response(body, { id: "D", taskNumber: "D-1", correct: true, completed: true, selectedResult: "ERROR" });
  });
});

test("settlements and withdrawal use the server amounts and do not roll back on restored events", async () => {
  const run = session(), row = { id: "S", taskId: "P", settlementStatus: "PAID", paidAmount: 4200 };
  await investigate(run, "SETTLEMENT_VIEWED", "S", async (_, { body }) => response(body, row, { settlements: [row] }));
  assert.deepEqual(run.settlementDetails.get("S").detail, row);
  for (const [sequenceNo, resultStatus] of [[2,"MINIMUM_NOT_MET"],[5,"AVAILABLE"],[3,"DEPOSIT_REQUIRED"]]) {
    const detail = { id: "SIDE_WITHDRAWAL", resultStatus, availableAmount: sequenceNo, message: "서버 안내" };
    await investigate(run, "VIRTUAL_WITHDRAWAL_REQUESTED", detail.id, async (_, { body }) => {
      assert.equal("selectedResult" in JSON.parse(body), false);
      return response(body, detail, { sequenceNo, settlements: [row], withdrawalPolicy: { conditions: String(sequenceNo) } });
    });
  }
  assert.equal(run.lastWithdrawal.detail.availableAmount, 5);
  assert.equal(run.withdrawalPolicy.conditions, "5");
  assert.deepEqual(run.settlements, [row]);
  assert.equal(session().lastWithdrawal, null);
});
