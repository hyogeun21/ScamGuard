import test from "node:test";
import assert from "node:assert/strict";
import { createServerRunData } from "../src/game/state.js";
import { checkDecision, confirmDecision, decisionError, responses, submitDecision } from "../src/game/decision.js";
import { roomHUDData } from "../src/game/roomHUD.js";

function game(scenarioId = "JOB") {
  return createServerRunData(1, { sessionId: "session-1", messages: [], scenarioId });
}
function fill(run) {
  Object.assign(run.decision, { judgment: "NORMAL", responseAction: "VERIFY_OFFICIAL", reason: "내가 확인한 내용\n두 번째 줄" });
  assert.ok(confirmDecision(run));
}
const receipt = { sessionId: "session-1", status: "COMPLETED", evaluationId: "evaluation-1",
  decisionCorrect: false, correctJudgment: "SCAM", score: 47, judgmentScore: 0, investigationScore: 23, responseScore: 24 };
const result = { sessionId: receipt.sessionId, scenarioId: "JOB", status: receipt.status,
  decision: { judgment: "NORMAL", decisionCorrect: false, correctJudgment: "SCAM" }, evaluation: receipt, feedback: null };
const json = (data, status = 200) => Response.json(data, { status });

test("per-session draft and public action choices enforce single choice and the UTF-16 limit", () => {
  const run = game("SIDE"), d = run.decision;
  assert.equal(Object.keys(responses.JOB).length, 4);
  assert.equal(Object.keys(responses.SIDE).length, 5);
  assert.ok(!confirmDecision(run));
  Object.assign(d, { judgment: "SCAM", responseAction: "CONTINUE_OFFICIAL", reason: "글" });
  assert.match(decisionError(run), /대응/);
  d.responseAction = "CONTINUE_VERIFIED_WORK";
  for (const reason of [" ", "\n", "🚪".repeat(1000) + "한"]) {
    d.reason = reason;
    assert.ok(decisionError(run));
  }
  d.reason = "🚪".repeat(1000);
  assert.equal(decisionError(run), "");
  assert.equal(game("SIDE").decision.reason, "");
});

test("only confirmed submissions POST once and the server receipt alone completes the fifth HUD activity", async () => {
  const run = game();
  let count = 0, finish;
  const fetcher = async (url, options) => {
    count++;
    assert.equal(url, "/api/sessions/session-1/decision");
    assert.deepEqual(JSON.parse(options.body), { judgment: "NORMAL", responseAction: "VERIFY_OFFICIAL", reason: run.decision.reason });
    await new Promise(resolve => { finish = resolve; });
    return json(receipt, 201);
  };
  await submitDecision(run, fetcher);
  fill(run);
  run.viewedMessageIds.push("M"); run.viewedPageIds.push("P"); run.usedInquiryIds.push("Q");
  const progress = () => roomHUDData(run, "사례").count;
  assert.equal(progress(), 3);
  run.notebook.everSaved = true;
  const first = submitDecision(run, fetcher);
  await submitDecision(run, fetcher);
  assert.equal(progress(), 4);
  finish(); await first;
  assert.deepEqual(run.decision.receipt, receipt);
  assert.equal(progress(), 5);
  assert.ok(!confirmDecision(run));
  await submitDecision(run, fetcher);
  assert.equal(count, 1);
});

test("lost response, POST conflict, server error and malformed success each recover from the nested server result", async () => {
  for (const first of [() => {throw new TypeError();}, () => json({}, 409), () => json({}, 500),
    () => json({...receipt, sessionId:"another"},201), () => json(receipt,200)]) {
    const run = game(), requests = [];
    fill(run);
    await submitDecision(run, async (url, options) => {
      requests.push(options.method ?? "GET");
      return url.endsWith("/result") ? json(result) : first();
    });
    assert.deepEqual(requests, ["POST", "GET"]);
    assert.equal(run.decision.phase, "completed");
    assert.deepEqual(run.decision.result, result);
  }
});

test("unknown completion only permits result reads until the server explicitly confirms non-completion", async () => {
  const run = game(); fill(run);
  const d = run.decision;
  await submitDecision(run, () => json({}, 503));
  assert.equal(d.phase, "unknown");
  await submitDecision(run, () => assert.fail("duplicate POST"));
  for (const response of [json({},409), json({message:"완료된 게임의 평가 결과가 없습니다."},409),
    json({...result,sessionId:"other"}),json({...result,evaluation:{}})]) {
    await checkDecision(run, () => response);
    assert.equal(d.phase,"unknown");
    assert.ok(!confirmDecision(run));
  }
  await checkDecision(run, () => json({message:"게임을 완료한 후 결과를 조회할 수 있습니다."},409));
  assert.equal(d.phase,"failed");
  assert.ok(confirmDecision(run));
  await submitDecision(run, () => json({},400));
  assert.equal(d.phase,"failed");
  assert.match(d.message,/400/);
});
