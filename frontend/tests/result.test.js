import test from "node:test";
import assert from "node:assert/strict";
import { createServerRunData } from "../src/game/state.js";
import { checkLabel, investigationGuide, loadResult, newAttempt, sourceLabel, validateResult } from "../src/game/result.js";
import { sessionId, receipt, exampleResult, exampleFeedback } from "./resultFixture.js";

const draft = {judgment:"NORMAL",responseAction:"VERIFY_OFFICIAL",reason:"내 판단 원문"};
const result = exampleResult("JOB",draft);
function completed() {
  const run = createServerRunData(1,{sessionId,scenarioId:"JOB",messages:[]});
  Object.assign(run.decision,{phase:"completed",receipt});
  return run;
}
const json = (data,status=200) => Response.json(data,{status});

test("server result validates session, score fields, judgment, check arrays and submitted text", () => {
  const run = completed();
  assert.equal(validateResult(run,result),result);
  for (const invalid of [{sessionId:"else"},{status:"IN_PROGRESS"},{completedAt:42},{decision:{...result.decision,reason:null}},
    {evaluation:{...result.evaluation,score:102}},{evaluation:{...result.evaluation,completedChecks:[{}]}},
    {evaluation:{...result.evaluation,evaluationId:"other"}}]) {
    assert.throws(()=>validateResult(run,{...result,...invalid}));
  }
  assert.equal(checkLabel("QUESTION_SELECTED"),"메시지에 추가 질문하기");
  assert.equal(checkLabel("OTHER_EVENT"),"OTHER_EVENT");
});

test("핵심 조사 안내는 활동 수, 서버 점수와 두 목록을 구분한다", () => {
  const guide=(activity,investigationScore,done,missed)=>investigationGuide(activity,{
    investigationScore,completedChecks:Array(done),missedChecks:Array(missed),
  });
  assert.match(guide(5,40,3,0),/핵심 조사 항목을 모두 확인/);
  assert.match(guide(5,10,1,2),/확인하지 못한 핵심 조사 항목이 2개/);
  assert.match(guide(5,0,0,3),/다섯 활동을 모두.*조사 점수가 0점/);
  assert.match(guide(3,40,3,0),/5개 중 3개.*핵심 조사 항목을 모두 확인/);
  assert.match(guide(1,0,0,0),/서버 결과에 핵심 조사 항목이 없습니다/);
  assert.doesNotMatch(guide(5,0,1,1),/핵심 조사를 수행하지 않아/);
});

test("개별 배점이 생략되어도 서버의 조사 과정 점수와 항목을 보존한다", () => {
  const run=completed();
  const e={...result.evaluation, completedChecks:[{eventName:"MESSAGE_VIEWED",targetId:"M1"}]};
  assert.equal(validateResult(run,{...result,evaluation:e}).evaluation,e);
  for (const weight of [0, 10, null]) {
    e.completedChecks[0].score=weight;
    assert.equal(validateResult(run,{...result,evaluation:e}).evaluation.completedChecks[0].score,weight);
  }
  e.completedChecks[0].score="10";
  assert.throws(()=>validateResult(run,{...result,evaluation:e}));
});

test("pending result and feedback are shared and a preserved receipt never changes",async () => {
  const run = completed(), requests=[];
  const fetcher = (url,opts) => {
    requests.push([url,opts.method ?? "GET",opts.body]);
    return json(url.endsWith("/result") ? result : {...exampleFeedback,sessionId});
  };
  const pending = loadResult(run,{fetcher});
  assert.equal(loadResult(run,{fetcher}),pending);
  await pending; await loadResult(run,{fetcher});
  assert.deepEqual(requests,[[`/api/sessions/${sessionId}/result`,"GET",undefined],[`/api/sessions/${sessionId}/feedback`,"POST",undefined]]);
  assert.equal(run.report.feedback.feedbackId,exampleFeedback.feedbackId);
  assert.equal(run.decision.receipt,receipt);
});

test("recovered result reuses stored FALLBACK or AI without POST",async () => {
  for (const [source,label] of [["AI","AI 맞춤 피드백"],["FALLBACK","규칙 기반 피드백"]]) {
    const run = completed();
    run.decision.result = {...result,feedback:{...exampleFeedback,feedbackSource:source}};
    await loadResult(run,{fetcher:()=>assert.fail("unexpected request")});
    assert.equal(sourceLabel(run.report.feedback.feedbackSource),label);
  }
});

test("result failures keep receipt and only explicit retry reads again",async () => {
  for (const failure of [400,404,409,500,"network","format"]) {
    const run = completed();
    await loadResult(run,{fetcher:() => {
      if (failure === "network") throw new TypeError("network");
      return json({},failure === "format" ? 200 : failure);
    }});
    assert.equal(run.report.phase,"result-error");
    assert.equal(run.decision.receipt.score,83);
    await loadResult(run,{fetcher:()=>assert.fail("automatic retry")});
    await loadResult(run,{retry:true,fetcher:()=>json({...result,feedback:exampleFeedback})});
    assert.equal(run.report.phase,"ready");
  }
});

test("feedback failures retain detailed results and query storage before any subsequent generation",async () => {
  for (const failure of [400,404,409,500,"format","lost"]) {
    const run=completed(), requests=[];
    const fetcher=(url,opts)=>{
      requests.push(opts.method ?? "GET");
      if (url.endsWith("/result")) return json({...result,feedback:failure==="lost" && requests.length>2 ? exampleFeedback : null});
      if (failure==="lost") throw new TypeError("lost");
      return failure==="format" ? json({...exampleFeedback,sessionId,strengths:"bad"}) : json({},failure);
    };
    await loadResult(run,{fetcher});
    assert.deepEqual(requests,["GET","POST","GET"]);
    assert.equal(run.report.phase,failure==="lost" ? "ready" : "feedback-error");
    assert.equal(run.report.data.evaluation.score,83);
    if (failure!=="lost") {
      await loadResult(run,{retry:true,fetcher:()=>json({...result,feedback:exampleFeedback})});
      assert.equal(run.report.phase,"ready");
    }
  }
});

test("invalid embedded feedback is not regenerated; subsequent new game has isolated state",async () => {
  const run=completed();
  await loadResult(run,{fetcher:(url)=>{assert.ok(url.endsWith("/result"));return json({...result,feedback:{...exampleFeedback,summary:null}});}});
  assert.equal(run.report.phase,"feedback-error");
  const start={sessionId,scenarioId:"JOB",currentStepId:"initial",messages:[]};
  await assert.rejects(newAttempt(run,()=>json(start,201)));
  const next=await newAttempt(run,()=>json({...start,sessionId:"22222222-2222-4333-8444-555555555555"},201));
  assert.notEqual(next.sessionId,run.sessionId);
  assert.equal(next.report,undefined);
  assert.equal(next.decision.receipt,null);
  assert.equal(next.notebook,undefined);
  assert.equal(run.report.data.evaluation.score,83);
});
