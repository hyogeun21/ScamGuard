import { test, expect } from "@playwright/test";
import { enterRoom, serveFixture, clickCanvas, checkViewport } from "./browserGame.js";
import { receipt, exampleResult, exampleFeedback, sessionId } from "./resultFixture.js";

if (process.env.SCAMGUARD_LIVE !== "1") {
  test("서버 결과 조회와 피드백 재시도, 응답 유실 및 새 세션 생성 실패", async ({page}, info) => {
    await serveFixture(page,"JOB");
    await enterRoom(page,"JOB");
    const draft={judgment:"NORMAL",responseAction:"VERIFY_OFFICIAL",reason:"공식 자료를 확인했다.\n".repeat(120)};
    const result=exampleResult("JOB",draft);
    result.evaluation.missedChecks=Array.from({length:32},(_,i)=>({eventName:"DETAIL_VIEWED",targetId:"P"+i,score:1}));
    const longFeedback={...exampleFeedback,improvements:Array(25).fill("제출 경로를 조사 기록에서 다시 확인하세요.")};
    let reads=0, posts=0, decisions=0, stored=null, release;
    const gate=new Promise(resolve=>{release=resolve;});
    await page.route("**/sessions/*/memo",r=>r.fulfill({json:{sessionId,memoText:""}}));
    await page.route("**/sessions/*/decision",r=>{decisions++; return r.fulfill({status:201,json:receipt});});
    await page.route("**/sessions/*/result",r=> ++reads===1 ? r.fulfill({status:500}) : r.fulfill({json:{...result,feedback:stored}}));
    await page.route("**/sessions/*/feedback",async r=>{
      if (++posts===1) { await gate; return r.fulfill({status:500}); }
      stored=longFeedback;
      return r.abort();
    });
    await clickCanvas(page,1108,960);
    await page.getByRole("radio",{name:"정상",exact:true}).check();
    await page.getByRole("radio",{name:"공식 문의처를 통해 추가 확인"}).check();
    await page.getByRole("textbox",{name:"판단 근거"}).fill(draft.reason);
    await page.getByRole("button",{name:"최종 판단 제출"}).click();
    await page.getByRole("button",{name:"최종 제출",exact:true}).click();
    const report=page.getByRole("dialog",{name:"최종 평가 결과"});
    await expect(report.getByRole("alert")).toContainText("평가 결과 조회 실패");
    await expect(report.locator(".sg-result-ring strong")).toHaveText("83점");
    await report.getByRole("button",{name:"다시 시도"}).click();
    await expect(report.getByText("피드백 준비 중",{exact:true})).toBeVisible();
    await page.screenshot({path:info.outputPath("result-pending.png")});
    await checkViewport(page,report,{width:844,height:390});
    expect(posts).toBe(1);
    release();
    await expect(report.getByRole("alert")).toContainText("피드백 생성 또는 조회 실패");
    await page.screenshot({path:info.outputPath("result-error.png")});
    await report.getByRole("button",{name:"다시 시도"}).click();
    await expect(report.getByText("규칙 기반 피드백",{exact:true})).toBeVisible();
    expect([decisions,posts,reads]).toEqual([1,2,5]);
    await report.locator(".sg-result-reason").scrollIntoViewIfNeeded();
    await report.getByRole("heading",{name:"사기 예방 수칙"}).scrollIntoViewIfNeeded();
    for (const column of await report.locator(".sg-result-scroll").all()) {
      expect(await column.evaluate(el=>el.scrollTop>0 && el.scrollWidth<=el.clientWidth+1)).toBe(true);
    }
    await page.route("**/sessions/start",r=>r.fulfill({status:500}));
    await report.getByRole("button",{name:"다시 도전하기"}).click();
    await expect(report.locator("footer")).toContainText("HTTP 500");
    await expect(report.locator(".sg-result-ring strong")).toHaveText("83점");
    await report.getByRole("button",{name:"메인 메뉴"}).click();
    await page.waitForFunction(()=>window.testGame.scene.isActive("Main"));
    console.log(JSON.stringify({mode:"mock",captures:info.outputDir}));
  });

  test("판단 409에서는 완료 결과와 기존 피드백을 재사용한다",async ({page})=>{
    await serveFixture(page,"JOB");
    await enterRoom(page,"JOB");
    const result=exampleResult("JOB",{judgment:"NORMAL",responseAction:"CONTINUE_OFFICIAL",reason:"이전에 제출한 근거"},
      {...exampleFeedback,feedbackSource:"AI"});
    let resultReads=0, posts=0;
    await page.route("**/sessions/*/memo",r=>r.fulfill({json:{sessionId,memoText:""}}));
    await page.route("**/sessions/*/decision",r=>r.fulfill({status:409}));
    await page.route("**/sessions/*/result",r=>{resultReads++; return r.fulfill({json:result});});
    await page.route("**/sessions/*/feedback",r=>{posts++; return r.abort();});
    await clickCanvas(page,1108,960);
    await page.getByRole("radio",{name:"사기",exact:true}).check();
    await page.getByRole("radio",{name:"진행 중단 및 신고"}).check();
    await page.getByRole("textbox",{name:"판단 근거"}).fill("다른 입력");
    await page.getByRole("button",{name:"최종 판단 제출"}).click();
    await page.getByRole("button",{name:"최종 제출",exact:true}).click();
    const report=page.getByRole("dialog",{name:"최종 평가 결과"});
    await expect(report.getByText("AI 맞춤 피드백")).toBeVisible();
    await expect(report.locator(".sg-result-reason")).toHaveText(result.decision.reason);
    expect([resultReads,posts]).toEqual([1,0]);
  });
}
