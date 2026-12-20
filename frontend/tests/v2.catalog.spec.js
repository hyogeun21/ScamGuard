import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const config = process.env.SCAMGUARD_CASE_FIXTURES;
const cases = config ? JSON.parse(readFileSync(config, "utf8")) : [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const loginId = process.env.SCAMGUARD_FIXTURE_LOGIN;
let session;
test.beforeAll(async ({ request }) => {
  const csrf = await (await request.get("/api/auth/csrf")).json();

  const auth = await request.post("/api/auth/login", {
    headers: { [csrf.headerName]: csrf.token },
    data: {
      loginId,
      password: process.env.SCAMGUARD_FIXTURE_PASSWORD,
    },
  });
  expect(auth.ok()).toBeTruthy();
  session = await request.storageState();
});
for (const [index, fixture] of cases.entries()) {
  test(fixture.name, async ({ page }) => {
    const { sid, sc, judgment } = fixture;
    await page.context().addCookies(session.cookies);
    await page.addInitScript(
      ({ sid, sc, loginId }) => {
        sessionStorage.setItem(
          "scamguard.active." + loginId,
          JSON.stringify({ sessionId: sid, scenarioId: sc }),
        );
      },
      { sid, sc, loginId },
    );
    const [width, height] = [
      [1920, 1080],
      [1366, 768],
      [390, 740],
    ][index % 3];
    await page.setViewportSize({ width, height });
    const [identity, state] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith("/api/auth/me")),
      page.waitForResponse(r => r.url().endsWith("/sessions/"+sid+"/state")),
      page.goto("/"),
    ]);
    expect(identity.status()).toBe(200);
    expect(state.status()).toBe(200);
    await expect(page.locator(".deskHead")).toContainText(fixture.company, {timeout:15000});
    const capture = async (name) => {
      if (process.env.SCAMGUARD_UI_CAPTURES && [1, 7, 17, 18, 25, 35].includes(index))
        await page.screenshot({
          path: join(process.env.SCAMGUARD_UI_CAPTURES, fixture.name + "-" + name + ".png"),
        });
    };
    const inbox = page.locator(".directory button");
    await inbox.first().click();
    await expect(inbox.first()).toContainText("읽음");
    if (sc === "INV") {
      await expect(page.locator(".chatTimeline li")).toHaveCount(1);
      await capture("group-chat");
      const rooms = page.getByRole("navigation", { name: "대화방" }).getByRole("button");
      await rooms.nth(1).click();
      await expect(inbox.first()).toContainText("새 메시지");
    }
    if (fixture.attachment) {
      await inbox.filter({ hasText: fixture.messageTitle }).first().click();
      await button(page, fixture.attachment).click();
      await expect(page.locator(".messageBody dl")).toBeVisible();
    }
    await capture("messages");
    if (fixture.attachment) {
      await page.locator(".attachment .materialDetail").scrollIntoViewIfNeeded();
      await capture("attachment");
    }
    await button(page, "컴퓨터").click();
    if (sc === "INV") {
      await button(page, "독립 금융업 등록조회").click();
      await expect(page.getByLabel("업체 검색")).toHaveCount(0);
      await button(page, fixture.company + " · 금융업 등록 정보").click();
      await expect(page.locator(".browser article").first()).toContainText("등록");
      await capture("registry");
    } else if (sc === "TRAVEL") {
      await button(page, "독립 숙소 조회").click();
      await expect(page.getByLabel("숙소명 검색")).toHaveCount(0);
      await button(page, fixture.company).click();
      await expect(page.locator(".materialFacts")).toContainText(fixture.company);
      await capture("lodging");
    }
    const sections = {
      VIRTUAL_WITHDRAWAL_REQUESTED: "가상 출금",
      INVESTMENT_POLICY_VIEWED: "출금 정책",
      BOOKING_DETAIL_VIEWED: "예약 현황",
      PAYMENT_DETAIL_VIEWED: "결제 내역",
      BOOKING_POLICY_VIEWED: "예약 및 환불 정책",
    };
    const title = fixture.tool;
    if (title) {
      const changes = [];
      const track = (r) => {
        if (r.url().endsWith("/events")) changes.push(r);
      };
      page.on("request", track);
      await button(page, sc === "INV" ? "투자 앱" : "예약 플랫폼").click();
      if (sc === "TRAVEL") await button(page, "예약 확인").click();
      await expect(button(page, title).first()).toBeVisible();
      page.off("request", track);
      expect(changes).toHaveLength(0);
    } else if (sc === "INV") await expect(button(page, "투자 앱")).toHaveCount(0);
    if (title) {
      const receipt = page.waitForResponse((r) => r.url().endsWith("/events") && r.ok());
      await button(page, title).first().click();
      const { interaction } = await (await receipt).json();
      expect(interaction.id).toBeTruthy();
      if (interaction.balanceHistory?.length) {
        const chart = page.locator(".assetHistory");
        await expect(chart.locator("circle")).toHaveCount(interaction.balanceHistory.length);
        await chart.scrollIntoViewIfNeeded();
        await capture("balance-history");
      }
      if (interaction.resultMessage)
        await expect(page.locator(".resultMessage")).toHaveText(interaction.resultMessage);
      await expect(page.getByRole("heading", { name: title, exact: true }).first()).toBeVisible();
    }
    if (title) await capture(sc === "INV" ? "assets" : "verification");
    if (fixture.transaction) {
      await button(page, "거래 내역").click();
      const records = page.locator(".materialChoices button");
      await expect(records.filter({ hasText: fixture.transaction }).first()).toBeVisible();
      for (const row of await records.all()) {
        const label = await row.innerText();
        await row.click();
        await expect(page.locator(".materialDetail h3")).toHaveText(label);
      }
      await capture("transactions");
    }
    for (const t of fixture.tools.filter((t) =>
      [
        "VIRTUAL_WITHDRAWAL_REQUESTED",
        "INVESTMENT_POLICY_VIEWED",
        "BOOKING_DETAIL_VIEWED",
        "PAYMENT_DETAIL_VIEWED",
        "BOOKING_POLICY_VIEWED",
      ].includes(t.eventName),
    )) {
      await button(page, sections[t.eventName]).click();
      await button(page, t.title).first().click();
      await expect(page.getByRole("heading", { name: t.title, exact: true }).last()).toBeVisible();
      await page.locator(".materialDetail").scrollIntoViewIfNeeded();
      await capture(t.eventName.toLowerCase());
    }
    await expect(page.locator(".sg")).not.toContainText(
      /(?:TRAVEL|INV)_(?:BOOKING|ATTACHMENT|PAYMENT|MSG|POLICY|APP)_\d+/,
    );
    expect(await page.locator(".sg").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const submit = button(page, "최종 판단");
    await submit.scrollIntoViewIfNeeded();
    await submit.focus();
    await expect(submit).toBeFocused();
    if ([0, 7, 17, 18, 25, 35].includes(index))
      await page.screenshot({ path: join(process.env.SCAMGUARD_UI_CAPTURES, fixture.name + ".png") });
    await submit.press("Enter");
    await page.getByLabel(judgment === "NORMAL" ? "정상" : "사기", { exact: true }).check();
    if (sc === "INV" || sc === "TRAVEL")
      await page.getByRole("radio", { name: "공식 경로로 추가 확인", exact: true }).check();
    else await page.locator(".responseChoices input").first().check();
    await page.getByLabel("판단 근거").fill("수신 자료와 조회 내용을 확인했습니다.");
    await button(page, "판단 제출").click();
    const result = page.waitForResponse((r) => r.url().endsWith("/result") && r.ok());
    await button(page, "제출 확정").click();
    const data = await (await result).json();
    expect(data.sessionId).toBe(sid);
    expect(data.evaluation.contentRevision).toBe("2.0.1");
    expect(data.decision.decisionCorrect).toBe(true);
    await expect(page.locator(".scoreHero strong")).toHaveText(data.evaluation.score+" / 100");
    for (const [label, field] of [["판단 정확성","judgmentScore"],["조사 과정","investigationScore"],["대응 방법","responseScore"]]) {
      await expect(page.getByRole("progressbar",{name:label})).toHaveAttribute("value",String(data.evaluation[field]));
    }
    await expect(page.getByText("규칙 기반 피드백",{exact:true})).toBeVisible();
  });
}

for (const [sc, title] of Object.entries({
  JOB: "채용",
  SIDE: "재택부업",
  INV: "투자 리딩방",
  TRAVEL: "숙소 예약",
})) {
  test("서버 활성 상태로 시작 · " + sc, async ({ page }) => {
    await page.context().addCookies(session.cookies);
    await page.goto("/");
    await button(page, "게임 시작").click();
    if (sc === "JOB" && process.env.SCAMGUARD_UI_CAPTURES) {
      await expect(page.locator(".scenarioCard:enabled")).toHaveCount(4);
      await page.screenshot({path:join(process.env.SCAMGUARD_UI_CAPTURES,"03-scenarios-active.png")});
    }
    await button(page, title).click();
    await page.getByRole("button", { name: /보통/ }).click();
    const start = page.waitForResponse((r) => r.url().endsWith("/sessions/start"));
    await button(page, "게임 시작").click();
    const response = await start;
    expect(response.status()).toBe(201);
    const game = await response.json();
    expect(game.scenarioId).toBe(sc);
    expect(game.difficulty).toBe("MEDIUM");
    await button(page, "조사 시작").click();
    await expect(button(page, "최종 판단")).toBeVisible();
  });
}
