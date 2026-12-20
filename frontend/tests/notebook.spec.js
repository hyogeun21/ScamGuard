import { test, expect } from "@playwright/test";
import { enterRoom, serveFixture, walkTo, clickCanvas, checkViewport } from "./browserGame.js";
import { decodeNotebook } from "../src/game/notebook.js";

const live = process.env.SCAMGUARD_LIVE === "1";

if (!live) test("메모 조회 실패와 응답 유실 후 재진입해 같은 저장을 복구한다", async ({ page }) => {
  await serveFixture(page, "JOB");
  const session = await enterRoom(page, "JOB");
  let reads = 0, stored = "기존 메모";
  const bodies = [];
  await page.route("**/sessions/*/memo", route => {
    if (route.request().method() === "GET") {
      if (++reads === 1) return route.fulfill({status:503});
      return route.fulfill({json:{sessionId:session.sessionId,memoText:stored}});
    }
    bodies.push(route.request().postData());
    const payload = route.request().postDataJSON();
    stored = payload.memoText;
    if (bodies.length === 1) return route.abort();
    return route.fulfill({json:{sessionId:session.sessionId,...payload,sequenceNo:1,saved:true}});
  });
  await clickCanvas(page,878,960);
  const book = page.getByRole("dialog",{name:"조사 메모장"});
  const save = book.getByRole("button",{name:"메모 저장"});
  await expect(book.locator(".sg-notes-state")).toHaveText("조회 실패");
  await expect(save).toBeDisabled();
  await book.getByRole("button",{name:"다시 조회"}).click();
  await expect(book.getByRole("textbox")).toHaveValue("기존 메모");
  await book.getByRole("textbox").fill("미저장 수정");
  await save.click();
  await expect(book.locator(".sg-notes-state")).toHaveText("저장 실패");
  await page.keyboard.press("Escape"); await expect(book).toHaveCount(0);
  await clickCanvas(page,878,960);
  await expect(book.getByRole("textbox")).toHaveValue("미저장 수정");
  await book.getByRole("button",{name:"다시 저장"}).click();
  await expect(book.locator(".sg-notes-state")).toHaveText("저장 완료");
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toBe(bodies[0]);
});

if (live) test("빈 메모 저장은 실제 NOTE_SAVED 성공 후 첫 HUD 활동으로 기록된다", async ({page}) => {
  await enterRoom(page, "JOB");
  const reading = page.waitForResponse(r => r.url().endsWith("/memo") && r.request().method() === "GET");
  await clickCanvas(page,878,960);
  expect((await reading).status()).toBe(200);
  const book = page.getByRole("dialog",{name:"조사 메모장"});
  const receipt = page.waitForResponse(r => r.url().endsWith("/memo") && r.request().method() === "PUT");
  await book.getByRole("button",{name:"메모 저장"}).click();
  expect(await (await receipt).json()).toMatchObject({saved:true,memoText:""});
  await expect(book.locator(".sg-notes-state")).toHaveText("저장 완료");
  await book.getByRole("button",{name:"방으로"}).click();
  await page.waitForFunction(() => window.testGame.scene.getScene("Room").children.list.some(x => x.text === "1 / 5"));
});

for (const scenario of ["JOB", "SIDE"]) {
  test(scenario + " · 메모장 저장, 수정 및 재조회와 HUD 4/5", async ({ page }, info) => {
    test.setTimeout(90000);
    if (!live) {
      await serveFixture(page, scenario);
      let memoText = "", sequenceNo = 10;
      await page.route("**/sessions/*/memo", route => {
        const sessionId = new URL(route.request().url()).pathname.split("/").at(-2);
        if (route.request().method() === "GET") return route.fulfill({json:{sessionId,memoText}});
        const data = route.request().postDataJSON();
        memoText = data.memoText;
        return route.fulfill({json:{...data, sessionId, sequenceNo:++sequenceNo,saved:true}});
      });
    }
    const session = await enterRoom(page,scenario);
    const path = "/sessions/" + session.sessionId + "/memo";
    const puts = [], events = [];
    page.on("request", r => {
      if (r.url().endsWith(path) && r.method() === "PUT") puts.push(r.postDataJSON());
      if (r.url().endsWith("/api/events")) events.push(r.postDataJSON().eventName);
    });
    const memoResponse = method => page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === method);
    const back = page.getByRole("button",{name:"방으로",exact:true});
    const book = page.getByRole("dialog",{name:"조사 메모장"});
    const input = book.getByRole("textbox");
    const save = book.getByRole("button",{name:"메모 저장",exact:true});
    async function openBook(near = false) {
      const get = memoResponse("GET");
      if (near) await page.keyboard.press("e");
      else await clickCanvas(page,878,960);
      const response = await get;
      await expect(book).toBeVisible();
      if (!response.ok()) {
        await expect(book.getByRole("button",{name:"다시 조회"})).toBeVisible();
        await page.screenshot({path:info.outputPath("00-read-error.png")});
        console.log(JSON.stringify({scenario, memoGet:response.status(), screenshots:info.outputDir}));
      }
      expect(response.status()).toBe(200);
      return (await response.json()).memoText;
    }
    async function saveBook() {
      const receipt = memoResponse("PUT");
      await save.click();
      const response = await receipt;
      expect(response.status()).toBe(200);
      await expect(book.locator(".sg-notes-state")).toHaveText("저장 완료");
      return (await response.json()).memoText;
    }
    const roomCount = n => page.waitForFunction(value => window.testGame.scene.isActive("Room") &&
      window.testGame.scene.getScene("Room").children.list.some(x => x.text === value + " / 5"), n);
    expect(await openBook()).toBe("");
    await expect(save).toBeEnabled();
    await page.screenshot({path:info.outputPath("01-empty.png")});
    await back.click(); await roomCount(0);

    await page.keyboard.press("e");
    let phone = page.getByRole("dialog",{name:"휴대전화 조사"});
    await phone.locator(".sg-invest-message").first().click();
    await phone.getByRole("button",{name:"메시지 메모에 추가"}).click();
    await phone.locator(".sg-invest-choice[data-focus-key]").first().click();
    await phone.getByRole("button",{name:"질문·답변 메모에 추가"}).click();
    await back.click();
    await walkTo(page,"d","computer"); await page.keyboard.press("e");
    const pc = page.getByRole("dialog",{name:"컴퓨터 조사"});
    await pc.locator(".sg-invest-page").first().click();
    await pc.getByRole("button",{name:"자료 메모에 추가"}).click();
    await back.click(); await roomCount(2);
    await clickCanvas(page,648,960);
    phone = page.getByRole("dialog",{name:"전화 문의"});
    await phone.getByRole("button",{name:"통화 시작",exact:true}).click();
    await phone.locator('.sg-invest-choice[data-focus-key^="call-"]:enabled').first().click();
    await phone.getByRole("button",{name:"전화 답변 메모에 추가"}).click();
    await back.click(); await roomCount(3);
    await page.screenshot({path:info.outputPath("02-room-draft.png")});
    await walkTo(page,"d","notebook");
    await openBook(true);
    const cards = book.getByRole("article");
    await expect(cards).toHaveCount(4);
    await page.screenshot({path:info.outputPath("03-evidence.png")});
    const note = '확인한 자료를 다시 비교한다.\n"연락 경로" 📝';
    await input.fill(note); await input.press("End"); await input.press("e");
    await expect(input).toHaveValue(note+"e");
    await input.press("Backspace");
    for (const size of [{width:1920,height:1080},{width:844,height:390},{width:1440,height:810}]) {
      await checkViewport(page,book,size);
      await cards.last().scrollIntoViewIfNeeded();
      await save.click({trial:true});
      const footer = await book.locator("footer").boundingBox();
      const editor = await input.boundingBox();
      expect(editor.y + editor.height).toBeLessThanOrEqual(footer.y + 1);
    }
    await book.locator(".sg-notes-list").evaluate(el => { el.scrollTop=0; });
    await page.screenshot({path:info.outputPath("04-writing.png")});
    expect(puts).toHaveLength(0);
    const saved = await saveBook();
    expect(decodeNotebook(saved).note).toBe(note);
    expect(decodeNotebook(saved).evidence.map(x=>x.kind)).toEqual(["message","question","page","phone"]);
    await page.screenshot({path:info.outputPath("05-saved.png")});
    await page.keyboard.press("Escape"); await roomCount(4);
    expect(await page.evaluate(() => window.testGame.scene.getScene("Room").children.list.some(x => x.text?.includes?.("연락 경로")))).toBe(false);
    await page.screenshot({path:info.outputPath("06-room-saved.png")});
    expect(await openBook()).toBe(saved);
    await cards.first().getByRole("button").click();
    await input.fill(note+" 수정");
    expect(puts).toHaveLength(1);
    const amended = await saveBook();
    expect(puts[0].eventId).not.toBe(puts[1].eventId);
    await back.click(); await roomCount(4);
    expect(await openBook()).toBe(amended);
    await expect(input).toHaveValue(note+" 수정");
    await expect(cards).toHaveCount(3);
    expect(decodeNotebook(amended).evidence.map(x=>x.kind)).toEqual(["question","page","phone"]);
    await back.click(); await walkTo(page,"a","computer");
    expect(events).not.toContain("NOTE_SAVED");
    console.log(JSON.stringify({scenario, mode:live?"live":"mock", saves:puts.length,hud:"4/5",screenshots:info.outputDir}));
  });
}
