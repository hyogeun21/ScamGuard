import { expect, test } from "@playwright/test";
import { checkViewport, clickCanvas, enterRoom, serveFixture, walkTo } from "./browserGame.js";
import { receipt as scores, exampleFeedback, exampleResult } from "./resultFixture.js";
import { checkLabel, scoreFields } from "../src/game/result.js";
import { judgments, responses as responseLabels } from "../src/game/decision.js";

const live = process.env.SCAMGUARD_LIVE === "1";
const mode = live ? "live" : "mock";

const cases = [{scenario:"JOB"}, {scenario:"SIDE"}];
if (!live) cases.push({scenario:"JOB", zeroChecks:true});
for (const {scenario, zeroChecks} of cases) test(scenario + (zeroChecks ? " · 활동 5/5와 조사 0점" : "") +
  " · 출입문, 조사 기록, 최종 판단 제출", async ({page}, info) => {
  test.setTimeout(100000);
  if (!live) await serveFixture(page, scenario);
  const session = await enterRoom(page, scenario);
  const decisionRequests = [], memoWrites = [], feedbackPosts = [];
  function fixture(feedback) {
    const data = exampleResult(scenario, decisionRequests.at(-1), feedback);
    if (zeroChecks) Object.assign(data.evaluation, {score:55,investigationScore:0,completedChecks:[],
      missedChecks:[{eventName:"QUESTION_SELECTED",targetId:"Q1",score:15},
        {eventName:"DETAIL_VIEWED",targetId:"P2",score:25}]});
    return data;
  }
  page.on("request", req => {
    if (req.url().endsWith("/decision")) decisionRequests.push(req.postDataJSON());
    if (req.url().endsWith("/memo") && req.method() === "PUT") memoWrites.push(req.postDataJSON());
    if (req.url().endsWith("/feedback")) feedbackPosts.push(req.postData());
  });
  if (!live) {
    let memoText = "";
    await page.route("**/sessions/*/memo", route => {
      if (route.request().method() === "GET") return route.fulfill({json:{sessionId:session.sessionId,memoText}});
      const payload = route.request().postDataJSON();
      memoText = payload.memoText;
      return route.fulfill({json:{sessionId:session.sessionId,...payload,saved:true,sequenceNo:12}});
    });
    let storedFeedback = scenario === "SIDE" ? exampleFeedback : null;
    const result = () => fixture(storedFeedback);
    await page.route("**/sessions/*/decision", route => route.fulfill({status:201,json:{...scores,...result().evaluation,
      correctJudgment:result().decision.correctJudgment,decisionCorrect:result().decision.decisionCorrect}}));
    await page.route("**/sessions/*/result",route=>route.fulfill({json:result()}));
    await page.route("**/sessions/*/feedback",route=>{
      storedFeedback = exampleFeedback;
      return route.fulfill({json:{sessionId:session.sessionId,...storedFeedback}});
    });
  }
  const capture = async name => page.screenshot({path:info.outputPath(name + ".png")});
  const back = page.getByRole("button",{name:"방으로",exact:true});
  async function backToRoom() {
    await back.click();
    await page.waitForFunction(() => window.testGame.scene.isActive("Room") && !window.testGame.scene.isActive("Overlay") &&
      !window.testGame.scene.getScene("Room").modalOpening);
  }
  await page.keyboard.press("e");
  await page.locator(".sg-invest-message").first().click();
  await page.getByRole("button",{name:"메시지 메모에 추가"}).click();
  if (live && scenario === "SIDE") {
    const messages = page.locator(".sg-invest-message");
    for (let index = 1; index < await messages.count(); index++) {
      await messages.nth(index).click();
      await expect(page.getByRole("button",{name:"메시지 메모에 추가"})).toBeEnabled();
    }
  }
  await backToRoom();
  await walkTo(page,"d","computer"); await page.keyboard.press("e");
  await page.locator(".sg-invest-page").first().click();
  if (live && scenario === "SIDE") {
    await page.getByRole("button",{name:"업무 사이트",exact:true}).click();
    await page.getByRole("button",{name:"정상",exact:true}).click();
    const review = page.waitForResponse(r=>r.url().endsWith("/api/events") && r.request().postDataJSON().eventName==="WORK_TASK_COMPLETED");
    await page.getByRole("button",{name:"검수 제출",exact:true}).click();
    expect((await review).status()).toBe(200);
  }
  await backToRoom();
  await clickCanvas(page,648,960);
  await page.getByRole("button",{name:"통화 시작",exact:true}).click();
  await page.locator('.sg-invest-choice[data-focus-key^="call-"]:enabled').first().click();
  await expect(page.getByRole("button",{name:"전화 답변 메모에 추가"})).toBeEnabled();
  await backToRoom();
  const read = page.waitForResponse(r => r.url().endsWith("/memo") && r.request().method() === "GET");
  await clickCanvas(page,878,960);
  const memoReadable = (await read).ok();
  if (!live) expect(memoReadable).toBe(true);
  const note = "공식 창구에 문의한 기록을 다시 확인한다.";
  await page.getByRole("textbox").fill(note);
  await backToRoom();

  // First enter through the HUD, then the physical door, then the bottom shortcut.
  await clickCanvas(page,1585,960);
  const dialog = page.getByRole("dialog",{name:"최종 판단",exact:true});
  const record = dialog.getByRole("region",{name:"조사 기록"});
  await expect(record.getByText(note)).toBeVisible();
  await expect(record.getByText("미저장",{exact:true})).toBeVisible();
  await expect(record.locator("article")).toHaveCount(1);
  await expect(dialog.locator('[aria-current="step"]')).toHaveText("3 최종 판단");
  await expect(dialog.getByRole("radio",{checked:true})).toHaveCount(0);
  const reason = dialog.getByRole("textbox",{name:"판단 근거"});
  await expect(reason).toHaveValue("");
  await capture("01-form");
  await record.screenshot({path:info.outputPath("02-record.png")});
  await dialog.getByRole("button",{name:"최종 판단 제출"}).click();
  await expect(dialog.getByRole("alert")).toContainText("정상 또는 사기");
  await dialog.getByRole("radio",{name:"사기",exact:true}).check();
  await dialog.getByRole("radio",{name:"정상",exact:true}).check();
  const responses = dialog.getByRole("group",{name:"대응 방법"});
  await expect(responses.getByRole("radio")).toHaveCount(scenario === "JOB" ? 4 : 5);
  await responses.getByRole("radio").first().check();
  await responses.getByRole("radio",{name:"공식 문의처를 통해 추가 확인"}).check();
  await expect(dialog.getByRole("radio",{checked:true})).toHaveCount(2);
  const explanation = "공식 문의처의 답변과 공개 자료를 비교했다.\n추가 확인이 필요하다.";
  await reason.fill("   ");
  await dialog.getByRole("button",{name:"최종 판단 제출"}).click();
  await expect(dialog.getByRole("alert")).toContainText("직접 작성");
  await reason.fill(explanation);
  await expect(reason).toHaveAttribute("maxlength","2000");
  await reason.press("End"); await reason.press("w"); await reason.press("Backspace");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(memoWrites).toHaveLength(0);
  if (memoReadable) {
    await clickCanvas(page,878,960);
    await page.getByRole("button",{name:"메모 저장"}).click();
    await expect(page.locator(".sg-notes-state")).toHaveText("저장 완료");
    await backToRoom();
    await page.waitForFunction(()=> {
      const labels=window.testGame.scene.getScene("Room").children.list.map(x=>x.text);
      return labels.includes("활동 현황") && labels.includes("4 / 5") &&
        labels.some(s=>typeof s==="string" && s.includes("놓친 핵심 단서"));
    });
    await capture("activity-hud");
  }
  await walkTo(page,"d","door"); await page.keyboard.press("e");
  await expect(reason).toHaveValue(explanation);
  await page.getByRole("button",{name:"방으로 돌아가기"}).click();
  await expect(dialog).toHaveCount(0);
  await page.waitForFunction(() => window.testGame.scene.isActive("Room") && !window.testGame.scene.getScene("Room").modalOpening);
  await clickCanvas(page,1108,960);
  for (const size of [{width:844,height:390},{width:1920,height:1080}]) {
    await checkViewport(page,dialog,size);
    await reason.scrollIntoViewIfNeeded();
    await dialog.getByRole("button",{name:"최종 판단 제출"}).click({trial:true});
  }
  const submit = dialog.getByRole("button",{name:"최종 판단 제출"});
  await submit.click();
  const confirm = page.getByRole("dialog",{name:"최종 판단을 제출할까요?"});
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("공식 문의처를 통해 추가 확인");
  await capture("03-confirm");
  await confirm.getByRole("button",{name:"돌아가기"}).click();
  await submit.click();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(reason).toHaveValue(explanation);
  expect(decisionRequests).toHaveLength(0);
  await submit.click();
  const ack = page.waitForResponse(r => r.url().endsWith("/decision"));
  await confirm.getByRole("button",{name:"최종 제출"}).click();
  const response = await ack;
  expect(response.status()).toBe(201);
  const receipt = await response.json();
  expect(decisionRequests).toEqual([{judgment:"NORMAL",responseAction:"VERIFY_OFFICIAL",reason:explanation}]);
  const complete = page.getByRole("dialog",{name:"최종 평가 결과"});
  await expect(complete).toContainText(receipt.score + "점");
  const metrics = complete.locator(".sg-result-comparison");
  await expect(metrics.locator(".sg-result-row").first()).toContainText((memoReadable ? "5" : "4") + " / 5개");
  await page.keyboard.press("Escape");
  await expect(complete).toBeVisible();
  await expect(complete.getByText("규칙 기반 피드백",{exact:true})).toBeVisible();
  const stored = live ? await (await page.request.get("/api/sessions/" + session.sessionId + "/result")).json()
    : fixture(exampleFeedback);
  expect(stored).toMatchObject({sessionId:session.sessionId, scenarioId:scenario, status:"COMPLETED",
    evaluation:{evaluationId:receipt.evaluationId,score:receipt.score},decision:decisionRequests[0]});
  const {evaluation:e,feedback:f,decision:d} = stored;
  const current = await page.evaluate(()=>window.testGame.registry.get("runData").decision.result);
  expect(current.evaluation).toEqual(e);
  expect(current.feedback.feedbackId).toBe(f.feedbackId);
  expect(f.feedbackSource).toBe("FALLBACK");
  expect(feedbackPosts).toEqual(!live && scenario==="SIDE" ? [] : [null]);
  await expect(complete.locator(".sg-result-ring strong")).toHaveText(e.score+"점");
  await expect(complete.locator(".sg-result-badge")).toHaveText(d.decisionCorrect ? "정답":"오답");
  await expect(complete.locator(".sg-result-tile").nth(1)).toContainText(judgments[d.correctJudgment]);
  await expect(complete).toContainText(responseLabels[scenario][d.responseAction]);
  const left=complete.getByRole("region",{name:"항목별 점수와 조사 기록"});
  const right=complete.getByRole("region",{name:"교육용 피드백"});
  for (const [key,,max] of scoreFields) await expect(left).toContainText(e[key]+" / "+max+"점");
  for (const [i,checks] of [e.completedChecks,e.missedChecks].entries()) {
    const card=left.locator(".sg-result-checks").nth(i);
    await expect(card.getByRole("heading")).toHaveText((i ? "놓친" : "완료한")+" 핵심 조사 항목 · "+checks.length+"개");
    await expect(card.locator("li strong")).toHaveText(checks.map(c=>checkLabel(c.eventName)));
    await expect(card.locator("li small")).toHaveText(checks.map(c=>"대상 ID · "+c.targetId));
    await expect(card.locator(".sg-check-weight")).toHaveText(checks.filter(c=>c.score!=null).map(c=>"배점 "+c.score+"점"));
  }
  if (zeroChecks) {
    await expect(metrics).toContainText("0 / 40점");
    await expect(left.locator(".sg-result-guide")).toContainText("조사 점수가 0점입니다");
    await expect(left).toContainText("완료로 기록된 핵심 조사 항목이 없습니다.");
  }
  await expect(left.locator(".sg-result-reason")).toHaveText(d.reason);
  await expect(complete.locator(".sg-result-summary p")).toHaveText(f.summary);
  await expect(right.locator("li")).toHaveText([...f.strengths,...f.improvements,f.recommendation,...f.preventionTips]);
  await capture("result-overview");
  await left.screenshot({path:info.outputPath("result-scores.png")});
  await right.screenshot({path:info.outputPath("result-feedback.png")});
  await left.getByRole("heading",{name:/완료한 핵심 조사 항목/}).evaluate(el=>el.parentElement.scrollIntoView({block:"start"}));
  await left.screenshot({path:info.outputPath("result-checks.png")});
  await right.getByRole("heading",{name:"사기 예방 수칙"}).evaluate(el=>el.parentElement.scrollIntoView({block:"end"}));
  await right.screenshot({path:info.outputPath("result-prevention.png")});
  for (const size of [{width:844,height:390},{width:1440,height:810},{width:1920,height:1080}]) {
    await checkViewport(page,complete,size);
    await right.locator("section").last().scrollIntoViewIfNeeded();
    await left.locator(".sg-result-reason").scrollIntoViewIfNeeded();
    await complete.getByRole("button",{name:"다시 도전하기"}).click({trial:true});
    expect(await left.evaluate(el=>el.getBoundingClientRect().bottom <= el.closest("main").querySelector("footer").getBoundingClientRect().top+1)).toBe(true);
  }
  if (!live) await page.route("**/sessions/start",route=>route.fulfill({status:201,json:{
    ...session,sessionId:"22222222-2222-4333-8444-555555555555"}}));
  const next = page.waitForResponse(r=>r.url().endsWith("/sessions/start"));
  await complete.getByRole("button",{name:"다시 도전하기"}).click();
  const restarted = await (await next).json();
  expect(restarted.sessionId).not.toBe(session.sessionId);
  await page.waitForFunction(id=>window.testGame.scene.isActive("Room") && !window.testGame.scene.isActive("Overlay") &&
    window.testGame.scene.getScene("Room").run.sessionId===id,restarted.sessionId);
  const fresh = await page.evaluate(()=>{
    const r=window.testGame.registry.get("runData");
    return [r.viewedMessageIds.length,r.viewedPageIds.length,r.answers.size,r.usedInquiryIds.length,r.taskResults?.size??0,
      r.notebook?.note??"",r.notebook?.evidence.length??0,r.decision.reason,r.decision.receipt,r.report??null];
  });
  expect(fresh).toEqual([0,0,0,0,0,"",0,"",null,null]);
  await capture("result-restart");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog",{name:"일시정지"})).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.waitForFunction(()=>window.testGame.scene.isActive("Room") && !window.testGame.scene.isActive("Overlay"));
  console.log(JSON.stringify({scenario,mode,decision:response.status(),score:e.score,source:f.feedbackSource,restart:true,captures:info.outputDir}));
});

if (!live) test("불확실한 판단은 결과만 다시 조회하고 중복 제출하지 않는다",async ({page},info) => {
  await serveFixture(page,"JOB");
  const {sessionId} = await enterRoom(page,"JOB");
  await page.route("**/sessions/*/memo",route=>route.fulfill({status:500}));
  let posts = 0, reads = 0;
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route("**/sessions/*/decision",async route=>{ posts++; await held; return route.abort(); });
  await page.route("**/sessions/*/result",route=> ++reads === 1 ? route.fulfill({status:503}) :
    route.fulfill({json:exampleResult("JOB",{judgment:"SCAM",responseAction:"STOP_AND_REPORT",reason:"검토한 요구 사항"},exampleFeedback)}));
  await clickCanvas(page,1108,960);
  await page.getByRole("radio",{name:"사기",exact:true}).check();
  await page.getByRole("radio",{name:"진행 중단 및 신고"}).check();
  await page.getByRole("textbox",{name:"판단 근거"}).fill("검토한 요구 사항");
  await page.getByRole("button",{name:"최종 판단 제출"}).click();
  await page.getByRole("button",{name:"최종 제출",exact:true}).click();
  const sending = page.getByRole("dialog",{name:"판단 제출 중"});
  await expect(sending).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sending).toBeVisible();
  release();
  const unknown = page.getByRole("dialog",{name:"완료 여부 확인 필요"});
  await expect(unknown).toBeVisible();
  await page.keyboard.press("Escape"); await expect(unknown).toBeVisible();
  await page.screenshot({path:info.outputPath("05-unknown.png")});
  await unknown.getByRole("button",{name:"결과 다시 조회"}).click();
  const result=page.getByRole("dialog",{name:"최종 평가 결과"});
  await expect(result.getByText("규칙 기반 피드백")).toBeVisible();
  await result.getByRole("button",{name:"다른 시나리오 선택"}).click();
  await page.waitForFunction(()=>window.testGame.scene.isActive("Scenario"));
  expect([posts,reads]).toEqual([1,2]);
  console.log(JSON.stringify({scenario:"JOB",mode,captures:info.outputDir}));
});
