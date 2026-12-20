import { test, expect } from "@playwright/test";
import { clickCanvas, enterRoom, serveFixture } from "./browserGame.js";

const live = process.env.SCAMGUARD_LIVE === "1";
const control = (page, name) => page.getByRole("button", { name, exact: true });
const dialog = (page, name) => page.getByRole("dialog", { name, exact: true });
const sceneActive = (page, name) => page.waitForFunction(key =>
  window.testGame.scene.isActive(key) && !window.testGame.scene.isActive("Overlay") &&
  !window.testGame.scene.getScene(key).modalOpening, name);

if (!live) test("게임 방법과 게임 종료에서 X, ESC, 취소 및 확인", async ({ page }, info) => {
  await page.goto("/");
  await page.waitForFunction(() => {
    const canvas = document.querySelector(".game-container canvas");
    window.testGame = window.Phaser?.Display.Canvas.CanvasPool.pool.find(e => e.canvas === canvas)?.parent;
    return window.testGame?.scene.isActive("Main");
  });
  for (const action of ["게임방법 닫기", "Escape"]) {
    await clickCanvas(page, 410, 770);
    const help = dialog(page, "게임 방법");
    await expect(help).toContainText("WASD");
    await expect(help).toContainText("조사 점수");
    await page.screenshot({ path: info.outputPath("help.png") });
    if (action === "Escape") await page.keyboard.press(action);
    else await control(page, action).click();
    await sceneActive(page, "Main");
  }
  for (const action of ["취소", "닫기", "Escape", "확인"]) {
    await clickCanvas(page, 1510, 770);
    await expect(dialog(page, "게임을 종료하시겠습니까?")).toBeVisible();
    await page.screenshot({ path: info.outputPath("exit.png") });
    if (action === "Escape") await page.keyboard.press(action);
    else await control(page, action).click();
    await sceneActive(page, action === "확인" ? "End" : "Main");
  }
  await page.screenshot({ path: info.outputPath("end.png") });
});

for (const scenario of ["JOB", "SIDE"]) test(scenario + " · 일시정지, 메모 보존 및 명시적 중도 종료", async ({ page }, info) => {
  if (!live) await serveFixture(page, scenario);
  const session = await enterRoom(page, scenario);
  const path = "/api/sessions/" + session.sessionId;
  if (!live) {
    await page.route("**" + path + "/memo", r => r.fulfill({ json: { sessionId: session.sessionId, memoText: "" } }));
    await page.route("**" + path + "/abandon", r => r.fulfill({ json: { sessionId: session.sessionId, status: "ABANDONED" } }));
  }
  const events = [], abandons = [];
  page.on("request", r => {
    if (r.url().endsWith("/api/events")) events.push(r.postData());
    if (r.url().endsWith("/abandon")) abandons.push([r.method(), r.postData()]);
  });
  await clickCanvas(page, 878, 960);
  const note = page.getByRole("textbox");
  await note.fill("메모 ");
  await note.press("End");
  await note.pressSequentially("wasde");
  await note.press("Control+a");
  await note.press("Control+c");
  await note.press("End");
  await note.press("Control+v");
  await expect(note).toHaveValue("메모 wasde메모 wasde");
  await control(page, "조사창 닫기").click();
  await sceneActive(page, "Room");
  await page.keyboard.press("Escape");
  const pause = dialog(page, "일시정지");
  await expect(pause).toBeVisible();
  const position = () => page.evaluate(() => {
    const p = window.testGame.scene.getScene("Room").player;
    return [p.x, p.y];
  });
  const before = await position();
  await page.keyboard.down("d");
  await page.keyboard.press("e");
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.keyboard.up("d");
  expect(await position()).toEqual(before);
  expect(events).toEqual([]);
  await page.screenshot({ path: info.outputPath("pause.png") });
  await control(page, "계속하기").click();
  await sceneActive(page, "Room");
  await page.keyboard.press("e");
  await expect(dialog(page, "휴대전화 조사")).toBeVisible();
  await page.keyboard.press("Escape");
  await sceneActive(page, "Room");
  // Simulate the two Phaser notifications a single window switch can produce.
  await page.evaluate(() => { window.testGame.events.emit("blur"); window.testGame.events.emit("hidden"); });
  await expect(pause).toHaveCount(1);
  await page.keyboard.press("Escape");
  await sceneActive(page, "Room");
  await page.keyboard.press("Escape");
  await control(page, "메인 메뉴로 돌아가기").click();
  await expect(page.getByRole("status")).toContainText("저장하지 않은 메모");
  await page.screenshot({ path: info.outputPath("abandon-confirm.png") });
  await page.keyboard.press("Escape");
  await expect(pause).toBeVisible();
  await control(page, "메인 메뉴로 돌아가기").click();
  await control(page, "취소").click();
  await expect(pause).toBeVisible();
  expect(abandons).toEqual([]);
  await control(page, "메인 메뉴로 돌아가기").click();
  const response = page.waitForResponse(r => r.url().endsWith(path + "/abandon"));
  await control(page, "확인").click();
  const res = await response;
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ sessionId: session.sessionId, status: "ABANDONED" });
  await sceneActive(page, "Main");
  expect(await page.evaluate(() => window.testGame.registry.has("runData"))).toBe(false);
  expect(abandons).toEqual([["POST", null]]);
  console.log(scenario, live ? "실제" : "모의", session.sessionId, "200 ABANDONED");
});

if (!live) test("중도 종료 응답 유실과 재시도 409에서 조사 복귀를 차단한다", async ({ page }) => {
  await serveFixture(page, "JOB");
  await enterRoom(page, "JOB");
  let requests = 0, release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route("**/abandon", async r => {
    if (++requests === 1) { await hold; await r.abort(); }
    else await r.fulfill({ status: 409, json: {} });
  });
  await page.keyboard.press("Escape");
  await control(page, "메인 메뉴로 돌아가기").click();
  await control(page, "확인").click();
  await expect(control(page, "종료 확인 중")).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(requests).toBe(1);
  release();
  await expect(page.getByRole("status")).toContainText("종료 여부를 확인할 수 없습니다");
  await page.keyboard.press("Escape");
  await control(page, "다시 요청").click();
  await expect(page.getByRole("status")).toContainText("이미 종료된 세션");
  await control(page, "메인 메뉴로 돌아가기").click();
  await sceneActive(page, "Main");
  expect(requests).toBe(2);
});
