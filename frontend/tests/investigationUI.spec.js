import { test, expect } from "@playwright/test";
import { serveFixture, clickCanvas, checkViewport, enterRoom, walkTo } from "./browserGame.js";

const live = process.env.SCAMGUARD_LIVE === "1";


for (const scenarioId of ["JOB", "SIDE"]) {
  test(`${scenarioId} · 메시지와 질문 답변을 PC에서 비교하고 방으로 복귀한다`, async ({ page }, info) => {
    if (!live) await serveFixture(page, scenarioId);
    const actions = [];
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/events") actions.push(request.postDataJSON());
    });
    const session = await enterRoom(page, scenarioId);
    await page.evaluate(() => { window.testReturnFocus = document.activeElement; });
    await page.keyboard.press("e");
    const phone = page.getByRole("dialog", { name: "휴대전화 조사" });
    await expect(phone).toBeVisible();
    expect(actions).toHaveLength(0);

    const messageResponse = page.waitForResponse(r => r.url().endsWith("/api/events"));
    await phone.locator(".sg-invest-message").first().click();
    const messageEvent = await (await messageResponse).json();
    const message = messageEvent.interaction;
    const choice = phone.locator(".sg-invest-choice[data-focus-key]").first();
    await expect(choice).toBeEnabled();
    const summary = phone.locator(".sg-invest-phone-summary");
    await expect(summary).toContainText("메시지 상세");
    if (message.sentAt) await expect(summary).toContainText(message.sentAt);
    expect(await phone.getByRole("article").evaluate(el => el.scrollTop)).toBe(0);
    await page.screenshot({ path: info.outputPath("04-phone.png") });
    const answerResponse = page.waitForResponse(r => r.url().endsWith("/api/events"));
    await choice.click();
    const reply = (await (await answerResponse).json()).interaction;
    await expect(phone.locator(".sg-invest-reply")).toContainText(reply.answer);
    await expect(choice).toBeEnabled();
    await choice.click();
    await expect(choice).toBeEnabled();
    const sizes = scenarioId === "JOB"
      ? [{ width: 1920, height: 1080 }, { width: 844, height: 390 }, { width: 1440, height: 810 }]
      : [{ width: 1024, height: 768 }, { width: 390, height: 844 }, { width: 1280, height: 720 }];
    for (const size of sizes) {
      await checkViewport(page, phone, size);
      const reader = phone.getByRole("article");
      if (!live && size === sizes[0]) {
        await reader.evaluate(el => { el.scrollTop = 0; });
        await reader.hover();
        await page.mouse.wheel(0, 420);
        await expect.poll(() => reader.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      }
      const scroll = await reader.evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop;
      });
      if (!live) expect(scroll).toBeGreaterThan(0);
      const head = await summary.boundingBox(), body = await reader.boundingBox();
      const footer = await phone.locator("footer").boundingBox();
      const answerButton = phone.getByRole("button", { name: "질문·답변 메모에 추가" });
      const action = await answerButton.boundingBox();
      expect(head.y + head.height).toBeLessThanOrEqual(body.y + 1);
      expect(action.y).toBeGreaterThanOrEqual(body.y - 1);
      expect(action.y + action.height).toBeLessThanOrEqual(body.y + body.height + 1);
      expect(body.y + body.height).toBeLessThanOrEqual(footer.y + 1);
      await answerButton.click({ trial: true });
      await phone.getByRole("button", { name: "방으로", exact: true }).click({ trial: true });
    }
    await phone.locator(".sg-invest-reply .sg-invest-prose").evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    });
    await phone.locator("footer").getByRole("button", { name: "선택한 문구 메모에 추가" }).click({ trial: true });
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await phone.getByRole("button", { name: "질문·답변 메모에 추가" }).click();
    await expect(phone.getByRole("button", { name: "질문·답변 추가됨" })).toBeDisabled();
    await phone.getByRole("button", { name: "메시지 메모에 추가" }).click();
    await expect(phone.getByRole("button", { name: "메시지 추가됨" })).toBeDisabled();
    expect(actions.map(a => a.eventName)).toEqual(["MESSAGE_VIEWED", "QUESTION_SELECTED"]);
    await phone.getByRole("button", { name: "목록으로" }).click();
    await expect(phone.getByRole("article")).toContainText("수신함에서");
    await expect(phone.locator('[aria-current="true"].sg-invest-message')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(phone).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement === window.testReturnFocus)).toBe(true);

    // Move from below the phone towards the computer and use the normal E interaction.
    await page.keyboard.down("d");
    try {
      await page.waitForFunction(() => window.testGame.scene.getScene("Room").nearest?.id === "computer");
    } finally {
      await page.keyboard.up("d");
    }
    await page.keyboard.press("e");
    const pc = page.getByRole("dialog", { name: "컴퓨터 조사" });
    await expect(pc).toBeVisible();
    const evidence = pc.getByRole("complementary");
    if (scenarioId === "JOB") await expect(pc.getByRole("button", { name: "업무 사이트", exact: true })).toHaveCount(0);
    const received = evidence.locator(".sg-invest-received").first();
    await expect(received).toContainText(message.text);
    if (message.sentAt) await expect(received.locator("small")).toHaveText("수신 " + message.sentAt);
    else await expect(received.locator("small")).toHaveCount(0);
    const comparedReply = evidence.locator(".sg-invest-reply").first();
    await expect(comparedReply.getByRole("heading")).toHaveText("추가 질문 답변");
    await expect(comparedReply).toContainText(reply.prompt);
    await expect(comparedReply).toContainText(reply.answer);
    for (const unread of messageEvent.newlyUnlockedMessages.filter(m => m.id !== message.id)) {
      if (unread.text && unread.text !== message.text) await expect(evidence).not.toContainText(unread.text);
    }
    expect(actions).toHaveLength(2);
    const nav = pc.getByRole("navigation");
    for (const size of sizes) {
      await checkViewport(page, pc, size);
      await nav.getByRole("button").last().scrollIntoViewIfNeeded();
      const tip = await nav.getByRole("note").boundingBox();
      const list = await nav.locator(".sg-invest-list").boundingBox();
      const bounds = await nav.boundingBox();
      expect(list.y + list.height).toBeLessThanOrEqual(tip.y + 1);
      expect(tip.y + tip.height).toBeLessThanOrEqual(bounds.y + bounds.height);
    }
    const pageResponse = page.waitForResponse(r => r.url().endsWith("/api/events"));
    await pc.locator(".sg-invest-page").first().click();
    const document = (await (await pageResponse).json()).interaction;
    await expect(pc.getByRole("article")).toContainText(document.body);
    if (!live && scenarioId === "JOB") await expect(pc.locator("dl dt")).toHaveCount(2);
    await page.screenshot({ path: info.outputPath("05-computer.png") });
    await pc.locator("footer").getByRole("button", { name: "자료 메모에 추가" }).click();
    await expect(evidence).toContainText("수집한 근거 3개");
    await pc.getByRole("button", { name: "목록으로" }).click();
    await expect(pc.getByRole("article")).toContainText("왼쪽 목록");
    expect(await page.evaluate(() => window.testGame.registry.get("runData").notebook.evidence.map(row => row.kind))).toEqual(["question", "message", "page"]);
    await pc.getByRole("button", { name: "방으로", exact: true }).click();
    await expect(pc).toHaveCount(0);
    await page.waitForFunction(() => window.testGame.scene.getScene("Room").children.list.some(item => item.text === "2 / 5"));
    expect(actions).toHaveLength(3);
    expect(actions.every(a => a.sessionId === session.sessionId)).toBe(true);
    expect(errors).toEqual([]);
    console.log(`${scenarioId}: ${actions.map(a => a.eventName).join(" → ")}, HUD 2/5. ${info.outputDir}`);
  });
}


for (const scenarioId of ["JOB", "SIDE"]) {
  test(`${scenarioId} · 스마트폰 전화 문의와 조사 메모, HUD 3/5`, async ({ page }, info) => {
    if (!live) await serveFixture(page, scenarioId);
    const events = [];
    page.on("request", req => {
      if (new URL(req.url()).pathname === "/api/events") events.push(req.postDataJSON());
    });
    const session = await enterRoom(page, scenarioId);
    const dirPath = `/api/sessions/${session.sessionId}/phone-inquiries`;
    await page.keyboard.press("e");
    const messages = page.getByRole("dialog", { name: "휴대전화 조사" });
    await messages.locator(".sg-invest-message").first().click();
    await expect(messages.locator("footer").getByRole("button", { name: "메시지 메모에 추가" })).toBeEnabled();
    await messages.getByRole("button", { name: "방으로", exact: true }).click();
    await walkTo(page, "d", "computer");
    await page.keyboard.press("e");
    const pc = page.getByRole("dialog", { name: "컴퓨터 조사" });
    await pc.locator(".sg-invest-page").first().click();
    await expect(pc.getByRole("button", { name: "자료 메모에 추가" })).toBeEnabled();
    await pc.getByRole("button", { name: "방으로", exact: true }).click();
    await page.waitForFunction(() => window.testGame.scene.getScene("Room").children.list.some(item => item.text === "2 / 5"));

    const directory = page.waitForResponse(r => r.url().endsWith(dirPath));
    await clickCanvas(page, 648, 960);
    const response = await directory;
    expect(response.status()).toBe(200);
    const contacts = await response.json();
    const first = contacts.find(c => c.inquiries.some(q => !q.used));
    expect(first, "실제 문의 가능한 대상").toBeTruthy();
    const q = first.inquiries.find(row => !row.used);
    const phone = page.getByRole("dialog", { name: "전화 문의" });
    await phone.locator(".sg-invest-contact").filter({ hasText: first.displayName }).first().click();
    await expect(phone.locator(".sg-invest-phone-summary")).toContainText(first.contactInfo ?? "연락처 미제공");
    expect(events).toHaveLength(2);

    const update = () => page.waitForResponse(r => r.url().endsWith(dirPath) && r.status() === 200);
    await Promise.all([update(), phone.getByRole("button", { name: "통화 시작" }).click()]);
    await expect(phone.locator(".sg-invest-meta")).toContainText("게임 내 통화 중");
    expect(events[2]).toMatchObject({ eventName: "PHONE_CALL_STARTED", targetId: first.contactActorId });
    expect(await page.evaluate(() => window.testGame.registry.get("runData").usedInquiryIds.length)).toBe(0);
    const ask = phone.getByRole("button", { name: q.questionText, exact: true });
    if (!live) await expect(phone.getByRole("button", { name: /사용됨 · 답변 기록 없음/ })).toBeDisabled();
    const answerResponse = page.waitForResponse(r => r.url().endsWith("/api/events") && r.status() === 200);
    await Promise.all([update(), ask.click()]);
    const reply = (await (await answerResponse).json()).interaction;
    expect(events[3]).toMatchObject({ eventName: "PHONE_INQUIRY_SELECTED", targetId: q.id });
    if (!live) await expect(phone.getByRole("button", { name: "추가로 해금된 문의" })).toBeEnabled();
    const review = phone.getByRole("button", { name: q.questionText + " 답변 다시 보기" });
    await review.click();
    const evidence = phone.locator("details[open]");
    await expect(evidence).toContainText(reply.answer);
    const add = phone.getByRole("button", { name: "전화 답변 메모에 추가" });
    for (const size of [{ width: 1024, height: 768 }, { width: 1440, height: 810 }]) {
      await checkViewport(page, phone, size);
      await add.click({ trial: true });
      await phone.getByRole("button", { name: "통화 종료" }).click({ trial: true });
    }
    await page.screenshot({ path: info.outputPath("phone-inquiry.png") });
    await add.click();
    await expect(phone.getByRole("button", { name: "전화 답변 추가됨" })).toBeDisabled();
    await phone.getByRole("button", { name: "통화 종료" }).click();
    await review.click();
    await phone.getByRole("button", { name: "메시지", exact: true }).click();
    await expect(messages).toBeVisible();
    await Promise.all([update(), messages.getByRole("button", { name: "전화", exact: true }).click()]);
    await review.click();
    await expect(evidence).toContainText(reply.answer);
    expect(events).toHaveLength(4);
    // A deliberate new call after hang-up is allowed by the server.
    await Promise.all([update(), phone.getByRole("button", { name: "통화 시작" }).click()]);
    expect(events[4].eventId).not.toBe(events[2].eventId);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.testGame.scene.getScene("Room").children.list.some(item => item.text === "3 / 5"));
    expect(await page.evaluate(() => window.testGame.registry.get("runData").notebook.evidence[0])).toMatchObject({ title: reply.questionText, text: reply.answer });
    await page.screenshot({ path: info.outputPath("hud-after-call.png") });
    await walkTo(page, "a", "smartphone");
    await page.keyboard.press("e");
    await expect(messages).toBeVisible();
    await Promise.all([update(), messages.getByRole("button", { name: "전화", exact: true }).click()]);
    await review.click();
    await expect(evidence).toContainText(reply.answer);
    expect(events.filter(a => a.eventName === "PHONE_INQUIRY_SELECTED")).toHaveLength(1);
    expect(events.every(a => a.sessionId === session.sessionId)).toBe(true);
    console.log(`${scenarioId}: 통화 시작·재통화 2회 / 문의 제출 1회 / HUD 3/5. ${info.outputDir}`);
  });
}

if (!live) test("전화 목록 실패·빈 상태 및 응답 유실 후 재진입 복구", async ({ page }) => {
  await serveFixture(page, "JOB");
  let reads = 0;
  const bodies = [];
  const inquiry = { id: "CALL", questionText: "확인할 절차는?" };
  const actor = { contactActorId: "ACTOR", displayName: "문의처", contactInfo: null };
  await page.route("**/phone-inquiries", route => {
    reads++;
    if (reads === 1) return route.fulfill({ status: 503 });
    if (reads === 2) return route.fulfill({ json: [] });
    const inquiries = reads === 3 ? [] : [{ ...inquiry, used: bodies.length > 0 }];
    return route.fulfill({ json: [{ ...actor, inquiries }] });
  });
  await page.route("**/api/events", route => {
    const { eventName, eventId } = route.request().postDataJSON();
    if (eventName !== "PHONE_INQUIRY_SELECTED") return route.fallback();
    bodies.push(route.request().postData());
    if (bodies.length === 1) return route.abort("failed");
    return route.fulfill({ json: { eventId, sequenceNo: 2, currentStepId: "next",
      unlockedMessageIds: ["M1"], newlyUnlockedMessages: [],
      interaction: { ...inquiry, contactActorId: actor.contactActorId, answer: "확인된 답변" } } });
  });
  await enterRoom(page, "JOB");
  await clickCanvas(page, 648, 960);
  const phone = page.getByRole("dialog", { name: "전화 문의" });
  await phone.getByRole("button", { name: "다시 시도" }).click();
  await expect(phone).toContainText("해금된 연락 대상이 없습니다");
  await phone.getByRole("button", { name: "목록 새로고침" }).click();
  await expect(phone).toContainText("해금된 문의가 없습니다");
  await expect(phone.getByRole("button", { name: "통화 시작" })).toBeDisabled();
  await phone.getByRole("button", { name: "목록 새로고침" }).click();
  await phone.getByRole("button", { name: "통화 시작" }).click();
  await phone.getByRole("button", { name: inquiry.questionText, exact: true }).click();
  await expect(phone.getByRole("status")).toContainText("서버 연결");
  await page.keyboard.press("Escape");
  await expect(phone).toHaveCount(0);
  await clickCanvas(page, 648, 960);
  await phone.getByRole("button", { name: inquiry.questionText + " 다시 시도" }).click();
  await expect(phone.locator("details[open]")).toContainText("확인된 답변");
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toBe(bodies[1]);
});
