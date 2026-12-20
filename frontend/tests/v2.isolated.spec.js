import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { verifyOwnerBoundary } from "./v2-access.js";
const button = (p, name) => p.getByRole("button", { name, exact: true });
const labels = { JOB: "채용", SIDE: "재택부업", EASY: "쉬움", MEDIUM: "보통", HARD: "어려움" };
const captured = new Set();
const revised = process.env.SCAMGUARD_TEST_REVISION === "2.0.1";
test.beforeEach(async ({page}) => {
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => console.error("브라우저 화면 오류", error.message));
});
test.afterEach(async ({page}) => {
  if (!page.isClosed()) expect((await page.pageErrors()).map(error => error.message)).toEqual([]);
});
const nextState = (page) =>
  page.waitForResponse((r) => r.url().endsWith("/state") && r.ok()).then((r) => r.json());
async function capture(page, name) {
  const directory = process.env.SCAMGUARD_UI_CAPTURES;
  if (!directory || captured.has(name)) return;
  await mkdir(directory, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(directory, name + ".png"), animations: "disabled" });
  if (!name.startsWith("06-width-")) {
    const shell = page.locator(".sg");
    const previousSize = page.viewportSize();
    const previousTop = await shell.evaluate((el) => el.scrollTop);
    for (const [width, height] of [
      [1920, 1080],
      [1366, 768],
      [390, 740],
    ]) {
      await page.setViewportSize({ width, height });
      expect(await shell.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), name + " · " + width).toBe(
        true,
      );
    }
    await page.setViewportSize(previousSize);
    await shell.evaluate((el, top) => el.scrollTo(0, top), previousTop);
  }
  captured.add(name);
}
async function checkWithdrawal(page) {
  const pending = page.waitForResponse(
    (r) =>
      r.url().endsWith("/events") && r.request().postDataJSON().eventName === "VIRTUAL_WITHDRAWAL_REQUESTED",
  );
  await button(page, "가상 출금 요청").click();
  const { interaction } = await (await pending).json();
  await expect(page.locator(".work")).toContainText(interaction.message);
  await expect(
    page.getByText("출금 가능 금액 " + interaction.availableAmount.toLocaleString("ko-KR") + "원", {
      exact: true,
    }),
  ).toBeVisible();
  await capture(page, "11-withdrawal-" + interaction.resultStatus);
  return interaction.resultStatus;
}
async function signIn(page) {
  const id = "sg_" + randomUUID().slice(0, 8),
    pwd = randomUUID();
  await page.goto("/");
  await button(page, "회원가입").waitFor();
  await capture(page, "01-main");
  await button(page, "회원가입").click();
  await capture(page, "02-register");
  for (const [field, value] of [
    ["아이디", id],
    ["비밀번호", pwd],
    ["비밀번호 확인", pwd],
    ["닉네임", "격리학습자"],
  ])
    await page.getByLabel(field, { exact: true }).fill(value);
  await button(page, "가입 완료").click();
  await expect(page.getByText(/가입을 완료/)).toBeVisible();
  await capture(page, "02-login");
  await page.getByLabel("아이디", { exact: true }).fill(id);
  await page.getByLabel("비밀번호", { exact: true }).fill(pwd);
  await button(page, "로그인하기").click();
}
async function play(page, scenario, level) {
  await button(page, "게임 시작").waitFor();
  await capture(page, "01-main-signed-in");
  await button(page, "게임 시작").click();
  await button(page, labels[scenario]).waitFor();
  await capture(page, "03-scenarios");
  await button(page, labels[scenario]).click();
  await capture(page, "04-difficulty");
  await page.getByRole("button", { name: new RegExp(labels[level]) }).click();
  const start = page.waitForResponse((r) => r.url().endsWith("/sessions/start"));
  await button(page, "게임 시작").click();
  const response = await start;
  expect(response.status()).toBe(201);
  const game = await response.json();
  expect(game.difficulty).toBe(level);
  await expect(page.getByText(game.introduction, { exact: true })).toBeVisible();
  await button(page, "조사 시작").waitFor();
  await capture(page, "05-intro");
  const initialState = nextState(page);
  await button(page, "조사 시작").click();
  const initial = await initialState;
  const inbox = page.locator(".directory button");
  await expect(inbox).toHaveCount(game.messages.length);
  await capture(page, "06-investigation");
  const viewed = page.waitForResponse((r) => r.url().endsWith("/events") && r.ok());
  await inbox.first().click();
  const first = game.messages[0];
  const interaction = (await (await viewed).json()).interaction;
  if (revised) {
    for (const field of ["title", "senderDisplayName", "text"]) {
      expect(first[field]).toBeTruthy();
      expect(initial.messages.find((m) => m.id === first.id)[field]).toBe(first[field]);
      expect(interaction[field]).toBe(first[field]);
      await expect(page.locator(".messageBody")).toContainText(first[field]);
    }
    expect(initial.comparisonGroups).toEqual(level === "EASY" ? [] : undefined);
    for (let i = 1; i < game.messages.length; i++) {
      await inbox.nth(i).click();
      await expect(inbox.nth(i)).toContainText("읽음");
    }
    await inbox.first().click();
  }
  await expect(page.locator(".messageBody")).toContainText(game.messages[0].text);
  await expect(inbox).toHaveCount(game.messages.length);
  await capture(page, "07-messages");
  if (level === "MEDIUM") {
    const firstHint = nextState(page);
    await button(page, "힌트 사용").click();
    expect((await firstHint).comparisonGroups).toBeUndefined();
    await expect(page.getByText("열람한 자료 비교", { exact: true })).toHaveCount(0);
    await button(page, "힌트 사용").click();
    await expect(button(page, "힌트 사용")).toHaveCount(0);
  }
  if (level === "EASY") await expect(page.getByText("조사 가이드", { exact: true })).toBeVisible();
  if (level === "HARD") await expect(page.locator(".support")).toHaveCount(0);
  await expect(page.getByText("열람한 자료 비교", { exact: true })).toHaveCount(0);
  let navigationEvents = 0;
  const countEvent = (req) => {
    if (req.url().endsWith("/events")) navigationEvents++;
  };
  page.on("request", countEvent);
  await button(page, "컴퓨터").click();
  await expect(page.locator(".site")).toBeVisible();
  const menuButtons = page.locator(".site nav button");
  await expect(menuButtons).toHaveText(game.website.menus.map((m) => m.title));
  const defaultId = game.website.defaultMenuId ?? game.website.menus[0].id;
  await expect(button(page, game.website.menus.find((m) => m.id === defaultId).title)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".publications button").first()).toBeVisible();
  await capture(page, "08-website");
  const faq = game.website.menus.find((m) => m.id === "faq");
  await button(page, faq.title).click();
  await expect(page.getByLabel("FAQ 제목 검색")).toHaveCount(0);
  await expect(page.locator(".publications button")).toHaveCount(revised ? 3 : 1);
  page.off("request", countEvent);
  expect(navigationEvents).toBe(0);
  if (revised) {
    const emptyState = nextState(page);
    await page.locator(".publications button").last().click();
    expect((await emptyState).comparisonGroups).toEqual(level === "HARD" ? undefined : []);
    await expect(page.getByText("열람한 자료 비교", { exact: true })).toHaveCount(0);
    await expect(page.locator(".document p")).toBeVisible();
  }
  const faqState = nextState(page);
  await page.locator(".publications button").first().click();
  const groups = (await faqState).comparisonGroups;
  await expect(page.locator(".document p")).toBeVisible();
  await page.locator(".document p").scrollIntoViewIfNeeded();
  await capture(page, "08-faq");
  if (revised) {
    if (level === "HARD") expect(groups).toBeUndefined();
    else {
      expect(Array.isArray(groups)).toBe(true);
      if (scenario === "JOB") expect(groups.length).toBeGreaterThan(0);
      if (groups.length) {
        const summary = page.getByText("열람한 자료 비교", { exact: true });
        await summary.click();
        await expect(page.locator(".comparisonGroup")).toHaveCount(groups.length);
        for (const [i, group] of groups.entries()) {
          const panel = page.locator(".comparisonGroup").nth(i);
          await expect(panel.locator("summary")).toHaveText(group.title);
          await panel.locator("summary").click();
          for (const [side, materials] of [group.sender, group.official].entries()) {
            for (const item of materials) {
              for (const value of [item.title, item.sourceLabel, item.text])
                await expect(panel.locator("article").nth(side)).toContainText(value);
            }
          }
        }
        await capture(page, "08-comparison");
        await summary.click();
      } else await expect(page.getByText("열람한 자료 비교", { exact: true })).toHaveCount(0);
    }
  } else if (level !== "HARD") {
    const compare = page.getByText("열람한 자료 비교", { exact: true });
    await compare.click();
    const official = page.getByLabel("독립적인 공식 자료"),
      claim = page.getByLabel("상대방 제공 자료");
    await expect(claim.locator("option").nth(1)).toContainText(game.messages[0].text.slice(0, 15));
    await expect(official.locator("option")).toHaveCount(2);
    await expect(official.locator("option").nth(1)).not.toContainText(game.messages[0].text.slice(0, 15));
    await capture(page, "08-comparison");
    await compare.click();
  }
  if (!revised && level !== "HARD")
    await expect(page.getByText("열람한 자료 비교", { exact: true })).toBeVisible();
  const notice = game.website.menus.find((m) => m.id === "notice");
  await button(page, notice.title).click();
  await expect(page.locator(".site")).not.toContainText("자료를 불러오는 중…");
  if (await page.locator(".publications button").count())
    await page.locator(".publications button").first().click();
  const contact = game.website.menus.find((m) => m.id === "contact");
  if (contact) {
    await button(page, contact.title).click();
    const call = button(page, "문의 시작");
    await expect(page.locator(".site")).not.toContainText("자료를 불러오는 중…");
    if (await call.count()) {
      await call.first().click();
      await page.locator(".site section button").first().click();
      await expect(page.getByText("공식 답변", { exact: true })).toBeVisible();
      await capture(page, "09-contact");
    }
  }
  const outcomes = [],
    blocked = [];
  if (scenario === "SIDE") {
    let checkedUnlocks = 0;
    await button(page, "업무 사이트").click();
    await button(page, "정산 및 출금").click();
    outcomes.push(await checkWithdrawal(page));
    await button(page, "검수 업무").click();
    await expect(page.locator(".work .directory button").first()).toBeVisible();
    const available = page.locator(".work .directory button").filter({ hasText: "검수 가능" });
    while (await available.count()) {
      await available.first().click();
      const columns = page.locator(".work .compare article");
      const left = await columns.nth(0).locator("p").allTextContents();
      const right = await columns.nth(1).locator("p").allTextContents();
      await columns.first().scrollIntoViewIfNeeded();
      await capture(page, left.length > 1 ? "11-product" : "11-document");
      await button(page, JSON.stringify(left) === JSON.stringify(right) ? "정상" : "오류 있음").click();
      const taskRequest = page.waitForResponse(
        (r) => r.url().endsWith("/events") && r.request().postDataJSON().eventName === "WORK_TASK_COMPLETED",
      );
      const afterTask = page.waitForResponse((r) => r.url().endsWith("/state") && r.ok());
      await button(page, "검수 제출").click();
      const state = await (await afterTask).json();
      const submitted = await taskRequest;
      const taskReceipt = await submitted.json();
      expect(taskReceipt.interaction.correct).toBe(true);
      const settledRow = state.settlements.find(
        (row) => row.taskId === submitted.request().postDataJSON().targetId,
      );
      if (settledRow?.settlementStatus === "BLOCKED" && settledRow.paidAmount === 0)
        blocked.push(settledRow.id);
      await expect(page.locator(".work")).toContainText("검수 완료 · 정답");
      await button(page, "스마트폰").click();
      await expect(inbox).toHaveCount(state.messages.length);
      if (revised)
        for (const unlocked of taskReceipt.newlyUnlockedMessages) {
          const message = state.messages.find((m) => m.id === unlocked.id);
          expect(unlocked.senderDisplayName).toBeTruthy();
          expect(unlocked.title).toBeTruthy();
          expect(message).toMatchObject({
            title: unlocked.title,
            senderDisplayName: unlocked.senderDisplayName,
            text: unlocked.text,
          });
          await expect(inbox.nth(state.messages.indexOf(message))).toContainText(unlocked.title);
          await expect(inbox.nth(state.messages.indexOf(message))).toContainText(unlocked.senderDisplayName);
          checkedUnlocks++;
        }
      await button(page, "컴퓨터").click();
      await expect(page.locator(".work .directory button")).toHaveCount(state.unlockedTaskIds.length);
    }
    await button(page, "정산 및 출금").click();
    for (const id of blocked) {
      const row = page.locator('tr[data-settlement="' + id + '"]');
      await expect(row).toContainText("정산 제한");
      await expect(row).toContainText("0원");
    }
    if (revised) expect(checkedUnlocks).toBeGreaterThan(0);
    await capture(page, "11-ledger");
    await page
      .getByRole("button", { name: /상세 확인/ })
      .first()
      .click();
    await expect(page.getByText(/정산 상세 ·/)).toBeVisible();
    outcomes.push(await checkWithdrawal(page));
    await capture(page, "11-settlement");
  }
  await button(page, "최종 판단").click();
  await page.getByLabel("사기", { exact: true }).check();
  await page.getByRole("radio", { name: "공식 문의처를 통해 추가 확인", exact: true }).check();
  await page.getByLabel("판단 근거").fill("받은 안내와 공식 정책을 대조했습니다.");
  await button(page, "조사 계속하기").click();
  await button(page, "최종 판단").click();
  await expect(page.getByLabel("판단 근거")).toHaveValue("받은 안내와 공식 정책을 대조했습니다.");
  await expect(page.getByRole("radio", { name: "공식 문의처를 통해 추가 확인", exact: true })).toBeChecked();
  await capture(page, "12-decision");
  await button(page, "판단 제출").click();
  const result = page.waitForResponse((r) => r.url().endsWith("/result") && r.status() === 200);
  await button(page, "제출 확정").click();
  const record = await (await result).json();
  if (blocked.length)
    console.log(
      "동일 세션 검수 정답·정산 제한·지급 0원",
      game.sessionId,
      record.decision.correctJudgment,
      blocked.length + "건",
    );
  expect(record.sessionId).toBe(game.sessionId);
  expect(record.evaluation.contentRevision).toBe(revised ? "2.0.1" : undefined);
  await expect(
    page.getByText("콘텐츠 판본 " + (revised ? "2.0.1" : "2.0"), { exact: false }).first(),
  ).toBeVisible();
  expect(record.evaluation.hintCount).toBe(level === "MEDIUM" ? 2 : 0);
  await expect(page.getByText("규칙 기반 피드백", { exact: true })).toBeVisible();
  const saved = await (await page.request.get("/api/sessions/" + game.sessionId + "/result")).json();
  expect(saved.feedback.feedbackSource).toBe("FALLBACK");
  await expect(page.locator(".feedbackSummary")).toHaveText(saved.feedback.summary);
  await capture(page, "13-result");
  if (!captured.has("13-feedback") && process.env.SCAMGUARD_UI_CAPTURES) {
    await page.getByText("규칙 기반 피드백", { exact: true }).scrollIntoViewIfNeeded();
    await capture(page, "13-feedback");
  }
  for (const item of [...record.evaluation.completedChecks, ...record.evaluation.missedChecks])
    await expect(page.getByText(item.label, { exact: false }).first()).toBeVisible();
  return { record, company: game.website.companyName, outcomes };
}
for (const scenario of ["JOB", "SIDE"])
  test(scenario + " 격리 DB · 세 난이도와 대표 사례 · 회원 기록", async ({ page }) => {
    test.setTimeout(1200000);
    await signIn(page);
    await button(page, "마이페이지").click();
    await expect(page.getByText("아직 완료한 플레이가 없습니다.")).toBeVisible();
    await button(page, "메인 메뉴").click();
    const withdrawals = new Set();
    const types = new Set(),
      ids = new Set(),
      scores = new Map(),
      catalog = { EASY: new Set(), MEDIUM: new Set(), HARD: new Set() };
    const full = process.env.SCAMGUARD_V2_CATALOG === "1";
    for (let i = 0; i < (full ? 270 : 15); i++) {
      const available = Object.keys(catalog).filter((level) => catalog[level].size < 6);
      const level = available[i % available.length];
      const { record: r, company, outcomes } = await play(page, scenario, level);
      outcomes.forEach((outcome) => withdrawals.add(outcome));
      catalog[level].add(company + "|" + r.decision.correctJudgment);
      types.add(r.decision.correctJudgment);
      expect(ids.has(r.sessionId)).toBe(false);
      ids.add(r.sessionId);
      scores.set(r.sessionId, r.evaluation.score);
      if (full && ids.size % 10 === 0) console.log(scenario, ids.size, "회 완료", Object.values(catalog).map(rows => rows.size).join("/"));
      if (i === 0) {
        await button(page, "같은 시나리오 재도전").click();
        await expect(page.getByRole("heading", { name: "난이도 선택" })).toBeVisible();
        await button(page, "이전 화면").click();
      } else {
        await button(page, "메인 메뉴").click();
      }
      if (i === 0) await button(page, "메인 메뉴").click();
      if (full ? Object.values(catalog).every((c) => c.size === 6) : i >= 2 && types.size === 2) break;
    }
    console.log(
      scenario +
        " 실제 완료 " +
        ids.size +
        "건 · " +
        [...types].join(", ") +
        " · 난이도별 고유 사례 " +
        Object.values(catalog)
          .map((c) => c.size)
          .join("/"),
    );
    if (full) expect(Object.values(catalog).map((c) => c.size)).toEqual([6, 6, 6]);
    if (full && scenario === "SIDE")
      expect([...withdrawals].sort()).toEqual(["AVAILABLE", "DEPOSIT_REQUIRED", "MINIMUM_NOT_MET"]);
    expect(types.size).toBe(2);
    await button(page, "마이페이지").click();
    const filter = page.getByLabel("그래프 조건");
    await expect(filter).toBeVisible();
    const plotted = new Map();
    for (const label of await filter.locator("option").allTextContents()) {
      await filter.selectOption({label});
      await expect(page.locator(".trendChart")).toHaveCount(1);
      const values = await page.locator(".trendChart circle").evaluateAll(nodes =>
        nodes.map(n => [n.dataset.session, Number(n.dataset.score)]));
      for (const [sid,score] of values) plotted.set(sid,score);
    }
    expect(plotted.size).toBe(ids.size);
    expect(Object.fromEntries(plotted)).toEqual(Object.fromEntries(scores));
    await capture(page, "14-profile");
    await page.locator(".trendChart").first().scrollIntoViewIfNeeded();
    await capture(page, "14-trend");
    await button(page, "유형별 분석").click();
    await expect(page.getByText("평가 항목별 평균")).toBeVisible();
    await capture(page, "14-analysis");
    await button(page, "계정 관리").click();
    await capture(page, "14-account");
    await button(page, "플레이 기록").click();
    await page.locator(".historyTable tbody tr").first().waitFor();
    await capture(page, "14-history");
    await page
      .getByRole("button", { name: /결과 보기/ })
      .first()
      .click();
    await expect(page.getByText("규칙 기반 피드백", { exact: true })).toBeVisible();
    await button(page, "메인 메뉴").click();
    await button(page, "로그아웃").click();
    await expect(button(page, "로그인")).toBeVisible();
  });

test("격리 회원 기록 소유권, 새로고침 복원 및 로그인 만료", async ({ page, browser, baseURL }) => {
  test.setTimeout(150000);
  await signIn(page);
  const { record } = await play(page, "JOB", "EASY");
  await verifyOwnerBoundary(browser, baseURL, record.sessionId);
  await button(page, "같은 시나리오 재도전").click();
  const start = page.waitForResponse((r) => r.url().endsWith("/sessions/start"));
  await button(page, "게임 시작").click();
  const newGame = await (await start).json();
  expect(newGame.sessionId).not.toBe(record.sessionId);
  await button(page, "조사 시작").click();
  await page.locator(".directory button").first().click();
  await page.reload();
  await expect(page.locator(".directory button").first()).toContainText("읽음");
  await page.locator(".directory button").first().click();
  await expect(page.locator(".messageBody")).toContainText(newGame.messages[0].text);
  for (const [width, height] of [
    [1920, 1080],
    [1366, 768],
    [390, 740],
  ]) {
    await page.setViewportSize({ width, height });
    expect(await page.locator(".sg").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await button(page, "최종 판단").scrollIntoViewIfNeeded();
    await expect(button(page, "최종 판단")).toBeInViewport();
    await page.locator(".sg").evaluate((el) => el.scrollTo(0, 0));
    await capture(page, "06-width-" + width);
    await page.screenshot({ path: test.info().outputPath("job-investigation-" + width + ".png") });
  }
  // The isolated JAR uses a one-minute idle session timeout. No requests during the wait.
  await new Promise((resolve) => setTimeout(resolve, 65000));
  await button(page, "컴퓨터").click();
  await expect(page.getByRole("heading", { name: "로그인", exact: true })).toBeVisible();
  await expect(page.getByText(/로그인 시간이 만료/)).toBeVisible();
});
