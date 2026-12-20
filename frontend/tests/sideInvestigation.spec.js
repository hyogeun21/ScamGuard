import { test, expect } from "@playwright/test";
import { checkViewport, enterRoom, serveFixture, walkTo } from "./browserGame.js";

const live = process.env.SCAMGUARD_LIVE === "1";
const labels = { AVAILABLE: "출금 가능", MINIMUM_NOT_MET: "최소 출금 조건 미충족", DEPOSIT_REQUIRED: "선입금 요구" };

async function checkSidePanels(pc) {
  const panels = await pc.locator(".sg-invest-com-columns").evaluate(el => {
    const children = [...el.children].filter(child => !child.hidden && !child.matches("header"));
    const bottom = el.nextElementSibling.getBoundingClientRect().top;
    return children.map(child => {
      const rect = child.getBoundingClientRect();
      return { left: rect.left, right: rect.right, fits: rect.bottom <= bottom + 1 && child.scrollWidth <= child.clientWidth + 1 };
    }).sort((a, b) => a.left - b.left);
  });
  expect(panels).toHaveLength(4);
  for (const [i, panel] of panels.entries()) {
    expect(panel.fits).toBe(true);
    if (i) expect(panel.left).toBeGreaterThanOrEqual(panels[i - 1].right - 1);
  }
}

async function serveSide(page) {
  await serveFixture(page, "SIDE");
  await page.route("**/computer-pages", route => route.fulfill({ json: [
    { id: "POST", title: "데이터 검수 참여자 모집", sourceLabel: "부업 공고", pageType: "DETAIL" },
    { id: "HOME", title: "업체 소개", sourceLabel: "업체 홈페이지", pageType: "GENERAL" },
    { id: "P1", title: "제출 안내", sourceLabel: "공식 안내", pageType: "OFFICIAL" },
  ] }));
  const product = { id: "P", taskNumber: "검수-01", title: "상품 주문 검수", instructions: "등록 정보와 주문 내역을 대조하세요.",
    taskType: "PRODUCT", reward: 1800, comparison: { registeredPrice: 12000, registeredQuantity: 4, orderPrice: 12000, orderQuantity: 4 } };
  const doc = { ...product, id: "D", taskType: "DOCUMENT", taskNumber: "검수-02", title: "업무 안내문",
    instructions: "원본 문서와 제출 문서를 대조하세요.", comparison: {
      originalText: "접수는 금요일까지입니다.\n" + "접수 후 확인 문서를 보관하세요.\n".repeat(24),
      submittedText: "접수는 목요일까지입니다.\n" + "접수 후 확인 문서를 보관하세요.\n".repeat(24) } };
  const extras = Array.from({ length: 10 }, (_, i) => ({ ...doc, id: "E" + i, taskNumber: "검수-" + (i + 10), title: "추가 문서 " + (i + 1) }));
  let tasks = [], sequenceNo = 0, withdrawals = 0;
  const results = new Map(), receipts = new Map();
  await page.route("**/work-tasks", route => route.fulfill({ json: tasks.map(t => ({ ...t, completed: results.has(t.id) })) }));
  await page.route("**/api/events", async route => {
    const req = route.request().postDataJSON();
    if (receipts.has(req.eventId)) return route.fulfill({ json: receipts.get(req.eventId) });
    let detail;
    switch (req.eventName) {
      case "MESSAGE_VIEWED":
        tasks = [product];
        detail = { id: req.targetId, text: "업무 사이트에서 공개된 업무를 확인하세요." };
        break;
      case "WORK_TASK_COMPLETED": {
        const task = tasks.find(t => t.id === req.targetId);
        expect(results.has(task.id)).toBe(false);
        detail = { id: task.id, taskNumber: task.taskNumber, selectedResult: req.selectedResult, completed: true, correct: true };
        results.set(task.id, detail);
        tasks = [product, doc, ...extras];
        break;
      }
      case "SETTLEMENT_VIEWED":
        detail = { id: req.targetId, taskId: "P", paidAmount: 1800, settlementStatus: "PAID" };
        break;
      case "VIRTUAL_WITHDRAWAL_REQUESTED": {
        const resultStatus = ["AVAILABLE", "MINIMUM_NOT_MET", "DEPOSIT_REQUIRED"][withdrawals++];
        detail = { id: req.targetId, resultStatus, availableAmount: resultStatus === "AVAILABLE" ? 700 : 0, message: "서버의 가상 출금 안내" };
        break;
      }
      default: return route.fallback();
    }
    const settlements = tasks.map(t => ({ id: "s-" + t.id, taskId: t.id, settlementStatus: results.has(t.id) ? "PAID" : "PENDING", paidAmount: results.has(t.id) ? t.reward : 0 }));
    const json = { eventId: req.eventId, sequenceNo: ++sequenceNo, currentStepId: "step-" + sequenceNo,
      interaction: detail, newlyUnlockedMessages: [], unlockedMessageIds: ["M1"], unlockedTaskIds: tasks.map(t => t.id),
      settlements, withdrawalPolicy: { conditions: results.size ? "갱신된 출금 조건" : "최초 조건", requestResult: "비공개 결과 문구" } };
    receipts.set(req.eventId, json);
    if (req.eventName === "WORK_TASK_COMPLETED" && req.targetId === "P") return route.abort("failed");
    await route.fulfill({ json });
  });
}

test("SIDE · 업무 검수, 후속 해금, 정산과 가상 출금", async ({ page }, info) => {
  test.setTimeout(120000);
  if (!live) await serveSide(page);
  const actions = [], errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => { if (new URL(r.url()).pathname === "/api/events") actions.push(r.postData()); });
  const session = await enterRoom(page, "SIDE");
  const pc = page.getByRole("dialog", { name: "컴퓨터 조사" });
  const phone = page.getByRole("dialog", { name: "휴대전화 조사" });
  const site = pc.getByRole("button", { name: "업무 사이트", exact: true });
  const bank = pc.getByRole("button", { name: "정산 내역 및 업무 조건", exact: true });
  const back = page.getByRole("button", { name: "방으로", exact: true });
  const events = () => page.waitForResponse(r => r.url().endsWith("/api/events") && r.status() === 200);
  const directory = () => page.waitForResponse(r => r.url().endsWith("/work-tasks") && r.status() === 200);
  async function openSite() {
    const get = directory();
    await site.click();
    return (await get).json();
  }
  async function readMessage(id) {
    const res = events();
    await (id ? phone.locator(`[data-focus-key="m-${id}"]`) : phone.locator(".sg-invest-message").first()).click();
    const event = await (await res).json();
    await expect(phone.getByRole("button", { name: "메시지 메모에 추가" })).toBeEnabled();
    return event;
  }
  async function openNearbyComputer() {
    // Wait for Phaser to finish closing the prior overlay and return keyboard input to the room.
    await page.waitForFunction(() => {
      const scenes = window.testGame.scene;
      const room = scenes.getScene("Room");
      return scenes.isActive("Room") && !scenes.isActive("Overlay") &&
        room.input.keyboard.manager.enabled && room.nearest?.id === "computer";
    });
    await page.keyboard.press("e");
    await expect(pc).toBeVisible();
  }
  async function enterPC() { await walkTo(page, "d", "computer"); await openNearbyComputer(); }
  await page.keyboard.press("e");
  const initial = await readMessage();
  await back.click();
  await enterPC();
  let beforeDirectory = actions.length;
  let rows = await openSite();
  async function readUnlockedThenOpenSite(messages) {
    await back.click();
    await walkTo(page, "a", "smartphone");
    await page.keyboard.press("e");
    for (const message of messages) await readMessage(message.id);
    await back.click();
    await enterPC();
    beforeDirectory = actions.length;
    return openSite();
  }
  if (live && !rows.length) rows = await readUnlockedThenOpenSite(initial.newlyUnlockedMessages);
  const nav = pc.getByRole("navigation");
  await expect(nav.getByRole("button", { name: /^부업 공고/ })).toBeEnabled();
  await expect(nav.getByRole("button", { name: /^업체 홈페이지/ })).toBeEnabled();
  if (!live) await expect(nav.getByRole("button", { name: /제출 안내/ })).toBeEnabled();
  const first = rows.find(t => !t.completed);
  expect(first).toBeTruthy();
  const article = pc.getByRole("article");
  const submit = pc.getByRole("button", { name: "검수 제출", exact: true });
  const assertCompare = async task => {
    const c = task.comparison;
    await expect(article.getByRole("heading", { name: task.title, exact: true })).toBeVisible();
    if (task.taskType === "DOCUMENT") {
      await expect(article).toContainText(c.originalText);
      await expect(article).toContainText(c.submittedText);
    } else {
      await expect(article).toContainText(c.registeredPrice.toLocaleString("ko-KR") + "원");
      const cards = article.locator(".sg-side-comparison");
      await expect(cards.nth(1).locator("dd").last()).toHaveText(c.orderQuantity + "개");
      const lines = await cards.evaluateAll(nodes => nodes.map(el =>
        [...el.querySelectorAll("dt")].map(row => Math.round(row.getBoundingClientRect().top))));
      expect(lines[0]).toEqual(lines[1]);
    }
  };
  await assertCompare(first);
  await pc.getByRole("button", { name: "업무 안내", exact: true }).click();
  await expect(article).toContainText(first.instructions);
  await pc.getByRole("button", { name: "업무 검수", exact: true }).click();
  await expect(submit).toBeDisabled();
  await expect(pc).not.toContainText("비공개 결과 문구");
  await page.screenshot({ path: info.outputPath(first.taskType.toLowerCase() + ".png") });
  await pc.getByRole("button", { name: "비교 자료 메모에 추가" }).click();
  await pc.getByRole("button", { name: "정상", exact: true }).click();
  expect(actions.length).toBe(beforeDirectory);
  let res = events(), get = directory();
  await submit.click();
  if (!live) {
    await expect(pc.getByRole("status")).toContainText("서버 연결");
    // Re-enter after a lost response. Directory now says completed, but the original receipt is recoverable.
    await back.click();
    await openNearbyComputer();
    await openSite();
    // The directory wait for the actual post-submit refresh starts after re-entry.
    get = directory();
    await pc.getByRole("button", { name: "같은 검수 다시 확인" }).click();
  }
  const review = await (await res).json();
  rows = await (await get).json();
  await expect(article).toContainText("검수 결과");
  expect(review.interaction.selectedResult).toBe("NORMAL");
  await pc.getByRole("button", { name: "검수 결과 메모에 추가" }).click();
  if (!live) {
    const bodies = actions.filter(s => JSON.parse(s).eventName === "WORK_TASK_COMPLETED");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toBe(bodies[1]);
  }

  if (!rows.some(t => !t.completed) && live) {
    // Some cases unlock the next task after the player reads the new server message.
    rows = await readUnlockedThenOpenSite(review.newlyUnlockedMessages);
  }
  await pc.locator(".sg-side-task").filter({ hasText: first.taskNumber }).first().click();
  await expect(submit).toBeDisabled();
  await page.screenshot({ path: info.outputPath("completed.png") });
  const next = rows.find(t => !t.completed);
  expect(next).toBeTruthy();
  const beforeReopen = actions.length;
  await pc.locator(".sg-side-task").filter({ hasText: next.taskNumber }).first().click();
  await assertCompare(next);
  for (const size of [{width:1920,height:1080},{width:844,height:390},{width:1440,height:810}]) {
    await checkViewport(page, pc, size);
    await checkSidePanels(pc);
    await pc.locator(".sg-side-task").last().scrollIntoViewIfNeeded();
    if (!live) {
      expect(await pc.locator(".sg-side-directory").evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      const doc = article.getByRole("region", { name: "원본 문서" });
      expect(await doc.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop; })).toBeGreaterThan(0);
      await doc.evaluate(el => { el.scrollTop = 0; });
    }
    await pc.getByRole("button",{ name:"컴퓨터 자료로" }).click({trial:true});
    await pc.getByRole("button",{ name:"오류", exact:true }).click({trial:true});
  }
  await pc.locator(".sg-side-task").filter({hasText:next.taskNumber}).first().scrollIntoViewIfNeeded();
  if (next.taskType !== first.taskType) await page.screenshot({ path: info.outputPath(next.taskType.toLowerCase() + ".png") });
  await pc.getByRole("button", { name: "비교 자료 메모에 추가" }).click();
  await pc.getByRole("button", { name: "오류", exact: true }).click();
  expect(actions.length).toBe(beforeReopen);
  res = events(); get = directory();
  await submit.click();
  expect((await (await res).json()).interaction.selectedResult).toBe("ERROR");
  await get;

  const beforeBank = actions.length;
  await bank.click();
  const view = pc.getByRole("button", { name: first.taskNumber + " 정산 상세 확인", exact: true });
  await expect(view).toBeEnabled();
  const transfer = pc.getByRole("region", { name: "정산 및 출금 정보" });
  await expect(transfer).toContainText("미확인");
  await pc.getByRole("button", { name: "업무 조건", exact: true }).click();
  await expect(article.getByRole("heading", { name: "업무 조건" })).toBeVisible();
  await pc.getByRole("button", { name: "정산 내역", exact: true }).click();
  expect(actions.length).toBe(beforeBank);
  if (!live) {
    const ledger = pc.locator(".sg-side-ledger");
    for (const size of [{ width: 1920, height: 1080 }, { width: 1024, height: 768 }, { width: 844, height: 390 }, { width: 1440, height: 810 }]) {
      await checkViewport(page, pc, size);
      await checkSidePanels(pc);
      await ledger.getByRole("button").last().click({ trial: true });
      expect(await ledger.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      await pc.getByRole("button", { name: "가상 출금 요청", exact: true }).click({ trial: true });
      await back.click({ trial: true });
    }
  }
  res = events(); await view.click();
  const settlement = (await (await res).json()).interaction;
  expect(settlement.taskId).toBe(first.id);
  await pc.getByRole("button", { name: "정산 내역 메모에 추가" }).click();
  await view.click();
  expect(actions.length).toBe(beforeBank + 1);
  if (!live) await expect(transfer).toContainText("갱신된 출금 조건");
  await expect(pc).not.toContainText("비공개 결과 문구");
  await article.evaluate(el => { el.scrollTop = 0; });
  await page.screenshot({ path: info.outputPath("settlements.png") });
  const terms = transfer.getByRole("heading", { name: "출금 조건", exact: true }).locator("..");
  await terms.scrollIntoViewIfNeeded();
  await expect(terms.locator("p")).not.toBeEmpty();
  if (!live) {
    await terms.locator("p").evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    page.once("dialog", dialog => dialog.accept());
    await pc.getByRole("button", { name: "선택한 문구 메모에 추가" }).click();
    expect(await page.evaluate(() => window.testGame.registry.get("runData").notebook.evidence.find(row => row.kind === "selection").text)).toBe("갱신된 출금 조건");
    expect(actions.length).toBe(beforeBank + 1);
  }
  await pc.getByRole("button", { name: "업무 조건", exact: true }).click();
  await page.screenshot({ path: info.outputPath("conditions.png") });
  await pc.getByRole("button", { name: "정산 내역", exact: true }).click();
  await article.evaluate(el => { el.scrollTop = 0; });
  const outcomes = [];
  for (let i = 0; i < (live ? 1 : 3); i++) {
    res = events();
    await pc.getByRole("button", { name: "가상 출금 요청", exact: true }).click();
    const result = (await (await res).json()).interaction;
    outcomes.push(result.resultStatus);
    await expect(pc.getByRole("complementary")).toContainText(labels[result.resultStatus]);
    await expect(transfer).toContainText(result.availableAmount.toLocaleString("ko-KR") + "원");
    await expect(pc.getByRole("complementary")).toContainText(result.message);
    await page.screenshot({ path: info.outputPath("withdrawal-" + result.resultStatus + ".png") });
    await pc.getByRole("button", { name: "출금 결과 메모에 추가" }).click();
  }
  await pc.getByRole("button", { name: "컴퓨터 자료로" }).click();
  if (!live) {
    const kinds = await page.evaluate(() => window.testGame.registry.get("runData").notebook.evidence.map(row => row.kind));
    expect(kinds).toEqual(expect.arrayContaining(["product", "document", "review", "settlement", "withdrawal", "selection"]));
  }
  await expect(pc.getByRole("complementary")).toContainText("스마트폰 안내와 비교");
  await back.click();
  await page.waitForFunction(() => window.testGame.scene.getScene("Room").children.list.some(x => x.text === "1 / 5"));
  const recorded = actions.length;
  for (const section of ["업무 사이트", "정산 내역 및 업무 조건"]) {
    await openNearbyComputer();
    await pc.getByRole("button", { name: section, exact: true }).click();
    if (section === "업무 사이트") await expect(pc.locator(".sg-side-task").first()).toBeVisible();
    else await expect(pc.getByRole("complementary")).toContainText(labels[outcomes.at(-1)]);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.testGame.scene.isActive("Room") && !window.testGame.scene.getScene("Room").modalOpening);
  }
  expect(actions.length).toBe(recorded);
  await walkTo(page, "a", "smartphone");
  expect(actions.every(s => JSON.parse(s).sessionId === session.sessionId)).toBe(true);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({ mode: live ? "live" : "mock", first:first.taskType, next:next.taskType,
    unlocked: rows.length, settlement:settlement.settlementStatus, outcomes, screenshots:info.outputDir }));
});

if (live) test("SIDE · 업무 시작 전의 실제 가상 출금 응답", async ({ page }, info) => {
  await enterRoom(page, "SIDE");
  await walkTo(page, "d", "computer");
  await page.keyboard.press("e");
  const pc = page.getByRole("dialog", { name: "컴퓨터 조사" });
  await pc.getByRole("button", { name: "정산 내역 및 업무 조건", exact: true }).click();
  const panel = pc.getByRole("region", { name: "정산 및 출금 정보" });
  await expect(panel).toContainText("미확인");
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith("/api/events")),
    panel.getByRole("button", { name: "가상 출금 요청" }).click(),
  ]);
  expect(response.status()).toBe(200);
  const { interaction } = await response.json();
  expect(interaction.availableAmount).toBe(0);
  await expect(pc.getByRole("complementary")).toContainText(labels[interaction.resultStatus]);
  await expect(pc.getByRole("complementary")).toContainText(interaction.message);
  await expect(panel).toContainText("0원");
  await page.screenshot({ path: info.outputPath("withdrawal-" + interaction.resultStatus + ".png") });
  console.log(JSON.stringify({ stage: "before-work", result: interaction.resultStatus, screenshots: info.outputDir }));
});

if (!live) test("SIDE · 업무 목록 실패, 빈 목록과 미지원 업무에서 제출을 보호한다", async ({ page }) => {
  await serveFixture(page, "SIDE");
  let reads = 0, writes = 0;
  await page.route("**/work-tasks", route => {
    reads++;
    if (reads === 1) return route.fulfill({ status: 503 });
    return route.fulfill({ json: reads === 2 ? [] : [{ id: "U", taskNumber: "U-1", title: "추가 유형",
      taskType: "UNKNOWN", instructions: "공개 안내", reward: 10, comparison: {}, completed: false }] });
  });
  page.on("request", r => { if (r.url().endsWith("/api/events")) writes++; });
  await enterRoom(page, "SIDE");
  await walkTo(page, "d", "computer");
  await page.keyboard.press("e");
  const pc = page.getByRole("dialog", { name: "컴퓨터 조사" });
  await pc.getByRole("button", { name: "업무 사이트", exact: true }).click();
  await pc.getByRole("button", { name: "다시 시도" }).click();
  await expect(pc.getByRole("article")).toContainText("해금된 업무가 없습니다");
  await pc.getByRole("button", { name: "업무 목록 새로고침" }).click();
  await expect(pc.getByRole("article")).toContainText("지원하지 않는 업무 유형");
  await expect(pc.getByRole("button", { name: "검수 제출" })).toHaveCount(0);
  await pc.getByRole("button", { name: "정산 내역 및 업무 조건", exact: true }).click();
  await expect(pc.getByRole("article")).toContainText("정산 내역이 없습니다");
  expect(writes).toBe(0);
});
