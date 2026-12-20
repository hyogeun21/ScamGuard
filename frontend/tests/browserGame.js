import { expect } from "@playwright/test";

// Only the browser test intercepts /api. The application always uses its normal server path.
export async function serveFixture(page, scenarioId) {
  const message = { id: "M1", text: "제출 방법을 확인해 주세요.", channel: "SMS",
    ...(scenarioId === "JOB" ? { sentAt: "09:37" } : {}) };
  const unread = { id: "M2", text: "아직 열지 않은 안내입니다." };
  const question = { id: "Q1", prompt: "제출 방법은 무엇인가요?" };
  const source = { id: "P1", pageType: "OFFICIAL", title: "제출 안내", sourceLabel: "공식 안내" };
  let used = false;
  let phoneUsed = false;
  const actor = { contactActorId: "ACTOR", displayName: "테스트 문의처", contactInfo: scenarioId === "JOB" ? null : "게임 고객지원센터" };
  const inquiry = { id: "CALL", questionText: "접수 창구는 어디인가요?" };
  let sequenceNo = 0;
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/scenarios")) return route.fulfill({ json: [{ scenarioId, isActive: true }] });
    if (path.endsWith("/start")) return route.fulfill({ status: 201, json: {
      sessionId: "11111111-2222-4333-8444-555555555555", scenarioId,
      currentStepId: "initial", messages: [message],
    } });
    if (path.endsWith("/questions")) return route.fulfill({ json: [{ ...question, used }] });
    if (path.endsWith("/phone-inquiries")) return route.fulfill({ json: [{ ...actor, inquiries: [
      { ...inquiry, used: phoneUsed }, { id: "OLD", questionText: "이전에 사용한 문의", used: true },
      ...(phoneUsed ? [{ id: "NEXT", questionText: "추가로 해금된 문의", used: false }] : []),
    ] }] });
    if (path.endsWith("/computer-pages")) return route.fulfill({ json: [
      source, ...Array.from({ length: 12 }, (_, i) => ({ ...source, id: "extra-" + i, title: "추가 자료 " + (i + 1) })),
    ] });
    if (path !== "/api/events") throw new Error("Unexpected API path: " + path);
    const { eventId, eventName, targetId } = route.request().postDataJSON();
    const details = {
      MESSAGE_VIEWED: message,
      QUESTION_SELECTED: { ...question, answer: Array(18).fill("공식 안내를 읽어 주세요.").join("\n") },
      PHONE_CALL_STARTED: { ...actor, id: actor.contactActorId },
      PHONE_INQUIRY_SELECTED: { ...inquiry, contactActorId: actor.contactActorId, answer: "게임 내 공식 창구입니다." },
      OFFICIAL_INFO_VIEWED: { ...source, body: scenarioId === "JOB"
        ? "기업명: 테스트 기업\n제출 방법: 공식 안내 확인"
        : "제출할 문서와 절차를 확인하세요." },
    };
    const interaction = details[eventName];
    expect(targetId).toBe(interaction.id);
    if (eventName === "QUESTION_SELECTED") used = true;
    if (eventName === "PHONE_INQUIRY_SELECTED") {
      expect(phoneUsed).toBe(false);
      phoneUsed = true;
    }
    await route.fulfill({ json: {
      eventId, interaction, sequenceNo: ++sequenceNo, currentStepId: "next",
      unlockedMessageIds: ["M1", "M2"], newlyUnlockedMessages: [unread],
    } });
  });
}

export async function clickCanvas(page, x, y) {
  const bounds = await page.locator("canvas").first().boundingBox();
  await page.mouse.click(bounds.x + bounds.width * x / 1920, bounds.y + bounds.height * y / 1080);
}

export async function checkViewport(page, dialog, size) {
  await page.setViewportSize(size);
  // Phaser FIT updates the canvas and its separate DOM layer on a subsequent frame.
  await expect.poll(() => dialog.evaluate(root => {
    const rect = root.getBoundingClientRect();
    const canvas = document.querySelector(".game-container canvas").getBoundingClientRect();
    return Math.max(Math.abs(rect.left - canvas.left), Math.abs(rect.top - canvas.top),
      Math.abs(rect.right - canvas.right), Math.abs(rect.bottom - canvas.bottom),
      -rect.left, -rect.top, rect.right - innerWidth, rect.bottom - innerHeight);
  })).toBeLessThan(2);
}

export async function enterRoom(page, scenarioId) {
  await page.goto("/");
  // Inspect the canvas game's state only to wait for Phaser frames. All actions use player controls.
  await page.waitForFunction(() => {
    const canvas = document.querySelector(".game-container canvas");
    const game = window.Phaser?.Display.Canvas.CanvasPool.pool.find(entry => entry.canvas === canvas)?.parent;
    if (!game?.scene?.isActive("Main")) return false;
    window.testGame = game;
    return true;
  });
  const listing = page.waitForResponse(r => r.url().endsWith("/api/scenarios"));
  await clickCanvas(page, 960, 770);
  expect((await listing).status()).toBe(200);
  await page.waitForFunction(() => window.testGame.scene.getScene("Scenario").selectedId != null);
  await clickCanvas(page, scenarioId === "JOB" ? 516 : 1388, 535);
  const started = page.waitForResponse(r => r.url().endsWith("/api/sessions/start"));
  await clickCanvas(page, 1634, 1039);
  const startResponse = await started;
  expect(startResponse.status()).toBe(201);
  const session = await startResponse.json();
  expect(session.scenarioId).toBe(scenarioId);
  await page.waitForFunction(() => window.testGame.scene.getScene("Room").nearest?.id === "smartphone");
  return session;
}

export async function walkTo(page, key, objectId) {
  await page.waitForFunction(() => window.testGame.scene.isActive("Room") && !window.testGame.scene.isActive("Overlay"));
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(id => window.testGame.scene.getScene("Room").nearest?.id === id, objectId);
  } finally {
    await page.keyboard.up(key);
  }
}
