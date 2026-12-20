import test from "node:test";
import assert from "node:assert/strict";
import { getScenarios, isPlayable, startSession } from "../src/game/api.js";
import { createServerRunData } from "../src/game/state.js";
const payload = { sessionId: "550e8400-e29b-41d4-a716-446655440000", scenarioId: "JOB", currentStepId: "STEP1", messages: [{id:"M1"}], jobPosting: {} };
test("list uses GET and respects active status and supported types", async () => {
  const rows = await getScenarios(async (url, opt) => {
    assert.equal(url, "/api/scenarios");
    assert.equal(opt.method, undefined);
    return new Response(JSON.stringify([{scenarioId:"JOB",isActive:true},{scenarioId:"SIDE",isActive:false},{scenarioId:"INV",isActive:true}]));
  });
  assert.equal(isPlayable(1, rows), true);
  assert.equal(isPlayable(2, rows), false);
  assert.equal(isPlayable(3, rows), false);
});
test("start sends backend ID and retains returned session fields", async () => {
  const data = await startSession(1, async (url,opt) => {
    assert.equal(url, "/api/sessions/start");
    assert.equal(opt.method,"POST");
    assert.deepEqual(JSON.parse(opt.body),{scenarioId:"JOB"});
    return new Response(JSON.stringify(payload),{status:201});
  });
  const run = createServerRunData(1,data);
  assert.equal(run.scenarioId,1);
  assert.equal(run.backendScenarioId,"JOB");
  assert.equal(run.sessionId,payload.sessionId);
  assert.deepEqual(run.unlockedMessageIds,["M1"]);
});
test("HTTP 409 and malformed response do not create a local game", async () => {
  await assert.rejects(startSession(1,async()=>new Response("{}",{status:409})), /실행 가능한/);
  await assert.rejects(startSession(1,async()=>new Response("{}",{status:201})), /응답이/);
});
test("SIDE response preserves its own posting and settlements", () => {
  const run = createServerRunData(2,{...payload,scenarioId:"SIDE",sideJobPosting:{title:"업무"},settlements:[{id:"S1"}],unlockedTaskIds:[]});
  assert.equal(run.scenarioId,2);
  assert.equal(run.sideJobPosting.title,"업무");
  assert.deepEqual(run.settlements,[{id:"S1"}]);
  assert.equal(run.jobPosting,undefined);
});
