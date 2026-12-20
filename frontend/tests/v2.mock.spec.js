import { test, expect } from "@playwright/test";
import { exampleResult, exampleFeedback, sessionId as resultSession } from "./resultFixture.js";
const button = (p, name) => p.getByRole("button", { name, exact: true });
const sid = "a60902aa-3809-4907-a389-846685d8ea24";
test("복원한 세션의 서버 메뉴 순서와 두 번째 기본 탭을 따르고 본문 선택만 기록한다", async ({ page }) => {
  const menus = [
    { id: "home", title: "홈" },
    { id: "process", title: "업무 절차" },
  ];
  const state = {
    difficulty: "EASY",
    guide: "안내",
    messages: [],
    website: { companyName: "모의 업체", menus, defaultMenuId: "process" },
    comparisonGroups: [],
    comparison: [
      { id: "M", source: "MESSAGE", text: "메시지" },
      { id: "P", source: "공식 자료", text: "자료" },
    ],
  };
  const events = [];
  await page.addInitScript(
    (id) =>
      sessionStorage.setItem(
        "scamguard.active.mock_user",
        JSON.stringify({ sessionId: id, scenarioId: "JOB" }),
      ),
    sid,
  );
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const reply = (json) => route.fulfill({ json });
    if (url.pathname.endsWith("/csrf")) return reply({ headerName: "X-CSRF-TOKEN", token: "mock" });
    if (url.pathname.endsWith("/me")) return reply({ loginId: "mock_user", nickname: "학습자" });
    if (url.pathname.endsWith("/state")) return reply(state);
    if (url.pathname.endsWith("/computer-pages")) {
      const menuId = url.searchParams.get("menu");
      return reply([
        {
          id: menuId,
          pageType: "GENERAL",
          title: menuId === "home" ? "홈 안내" : "절차 안내",
          sourceLabel: "공식 자료",
          menuId,
        },
      ]);
    }
    if (url.pathname.endsWith("/events")) {
      const request = route.request().postDataJSON();
      events.push([request.eventName, request.targetId]);
      return reply({
        eventId: request.eventId,
        sequenceNo: 1,
        interaction: { id: request.targetId, body: "열람한 홈 본문" },
      });
    }
    throw Error(url.pathname);
  });
  await page.goto("/");
  await button(page, "컴퓨터").click();
  await expect(page.locator(".site nav button")).toHaveText(["홈", "업무 절차"]);
  await expect(button(page, "업무 절차")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".publications")).toContainText("절차 안내");
  await button(page, "홈").click();
  await expect(page.locator(".publications")).toContainText("홈 안내");
  expect(events).toEqual([]);
  await expect(page.getByText("열람한 자료 비교", { exact: true })).toHaveCount(0);
  await page.locator(".publications button").click();
  await expect(page.locator(".document")).toContainText("열람한 홈 본문");
  expect(events).toEqual([["COMPUTER_PAGE_VIEWED", "home"]]);
});
test("가입 검증, CSRF 로그인, 서버 난이도, 응답 유실 재시도 및 중도 종료", async ({ page }) => {
  let logged = false,
    read = false,
    abandoned = 0;
  const events = [],
    starts = [];
  const account = { loginId: "name_9", nickname: "학습자" };
  const message = { id: "M1", channel: "CHAT", sentAt: "13:10", text: "제출 전 담당자를 확인하세요." };
  const data = () => ({
    sessionId: sid,
    scenarioId: "JOB",
    difficulty: "MEDIUM",
    introduction: "면접 안내가 도착했습니다.",
    messages: [{ ...message, read }],
    website: { companyName: "연습 업체", address: "연습 주소", menus: [{ id: "faq", title: "FAQ" }] },
    usedHints: [],
    remainingHints: 2,
  });
  await page.route("**/api/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.slice(4);
    if (req.method() === "POST") expect(req.headers()["x-test"]).toBe("mock");
    const reply = (json, status = 200) => route.fulfill({ status, json });
    if (path === "/auth/csrf") return reply({ headerName: "X-Test", token: "mock" });
    if (path === "/auth/me") return reply(account, logged ? 200 : 401);
    if (path === "/auth/register") return reply(account, 201);
    if (path === "/auth/login") {
      logged = true;
      return reply(account);
    }
    if (path === "/scenarios") return reply([{ scenarioId: "JOB", isActive: true }]);
    if (path === "/sessions/start") {
      starts.push(req.postDataJSON());
      return reply(data(), 201);
    }
    if (path.endsWith("/state")) return reply(data());
    if (path === "/events") {
      events.push(req.postData());
      read = true;
      if (events.length === 1) return route.abort("connectionreset");
      return reply({ sequenceNo: 1, eventId: req.postDataJSON().eventId, interaction: message });
    }
    if (path.endsWith("/abandon")) {
      abandoned++;
      return reply({ sessionId: sid, status: "ABANDONED" });
    }
    throw Error("예기치 않은 요청 " + path);
  });
  await page.goto("/");
  await expect(button(page, "게임 시작")).toHaveCount(0);
  await button(page, "회원가입").click();
  await page.getByLabel("아이디", { exact: true }).fill(account.loginId);
  await page.getByLabel("비밀번호", { exact: true }).fill("mock-pass123");
  await button(page, "비밀번호 표시").click();
  await expect(page.getByLabel("비밀번호", { exact: true })).toHaveAttribute("type", "text");
  await button(page, "비밀번호 숨기기").click();
  await expect(page.getByLabel("비밀번호", { exact: true })).toHaveAttribute("type", "password");
  await page.getByLabel("비밀번호 확인", { exact: true }).fill("wrong");
  await page.getByLabel("닉네임").fill(account.nickname);
  await button(page, "가입 완료").click();
  await expect(page.getByRole("alert")).toContainText("일치");
  await page.getByLabel("비밀번호 확인", { exact: true }).fill("mock-pass123");
  await button(page, "가입 완료").click();
  await page.getByLabel("아이디").fill(account.loginId);
  await page.getByLabel("비밀번호", { exact: true }).fill("mock-pass123");
  await button(page, "로그인하기").click();
  await button(page, "게임 시작").click();
  await button(page, "채용").click();
  await page.getByRole("button", { name: /보통/ }).click();
  await button(page, "게임 시작").click();
  await button(page, "조사 시작").click();
  expect(starts).toEqual([{ scenarioId: "JOB", difficulty: "MEDIUM" }]);
  await page.getByRole("button", { name: /새 메시지/ }).click();
  await button(page, "이전 조사 요청 다시 확인").click();
  await page.getByRole("button", { name: /읽음/ }).click();
  await expect(page.locator(".messageBody").getByText(message.text, { exact: true })).toBeVisible();
  expect(events.length).toBe(2);
  expect(events[0]).toBe(events[1]);
  await page.keyboard.press("Escape");
  await button(page, "계속하기").click();
  const otherTab = await page.context().newPage();
  await otherTab.bringToFront();
  await page.bringToFront();
  await otherTab.close();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".messageBody")).toContainText(message.text);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button(page, "일시정지").click();
  await button(page, "메인 메뉴로 돌아가기").click();
  await button(page, "중도 종료").click();
  await expect(button(page, "게임 시작")).toBeVisible();
  expect(abandoned).toBe(1);
});

test("판단 충돌 후 저장 결과 복구, 피드백 응답 유실 후 재조회", async ({ page }) => {
  const account = { loginId: "mock_user", nickname: "학습자" };
  const session = {
    sessionId: resultSession,
    scenarioId: "JOB",
    difficulty: "HARD",
    messages: [],
    website: { companyName: "모의 업체", menus: [] },
    introduction: "받은 안내를 확인하세요.",
  };
  let draft,
    submissions = 0,
    feedbackRequests = 0,
    storedFeedback = null;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const reply = (json, status = 200) => route.fulfill({ json, status });
    if (path.endsWith("/auth/me")) return reply(account);
    if (path.endsWith("/auth/csrf")) return reply({ headerName: "X-CSRF-TOKEN", token: "mock" });
    if (path.endsWith("/scenarios")) return reply([{ scenarioId: "JOB", isActive: true }]);
    if (path.endsWith("/start")) return reply(session, 201);
    if (path.endsWith("/state")) return reply(session);
    if (path.endsWith("/decision")) {
      draft = route.request().postDataJSON();
      submissions++;
      return reply({}, 409);
    }
    if (path.endsWith("/result")) {
      const result = exampleResult("JOB", draft, storedFeedback);
      result.difficulty = "HARD";
      result.evaluation.hintCount = 0;
      result.evaluation.keyEvidence = [{ id: "E", fact: "제출 후 공개되는 해설" }];
      return reply(result);
    }
    if (path.endsWith("/feedback")) {
      feedbackRequests++;
      storedFeedback = exampleFeedback;
      return route.abort("connectionreset");
    }
    throw Error("예기치 않은 요청 " + path);
  });
  await page.goto("/");
  await button(page, "게임 시작").click();
  await button(page, "채용").click();
  await page.getByRole("button", { name: /어려움/ }).click();
  await button(page, "게임 시작").click();
  await button(page, "조사 시작").click();
  await expect(page.getByText("제출 후 공개되는 해설")).toHaveCount(0);
  await button(page, "최종 판단").click();
  await page.getByLabel("정상", { exact: true }).check();
  await page.getByRole("radio", { name: "공식 문의처를 통해 추가 확인", exact: true }).check();
  await page.getByLabel("판단 근거").fill("공식 채널을 확인했습니다.");
  await button(page, "판단 제출").click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button(page, "판단 제출").click();
  await button(page, "제출 확정").click();
  await expect(page.getByText("제출 후 공개되는 해설")).toBeVisible();
  await button(page, "교육 피드백 확인").click();
  await expect(page.getByText("규칙 기반 피드백")).toBeVisible();
  expect(submissions).toBe(1);
  expect(feedbackRequests).toBe(1);
  await expect(button(page, "조사 계속하기")).toHaveCount(0);
});

async function openLongInbox(page) {
  const messages = Array.from({length:18}, (_,index) => ({
    id:"test-"+index, senderDisplayName:"긴발신자".repeat(8), title:"긴메시지제목".repeat(10),
    text:"모의 본문", sentAt:"10:05", read:false,
  }));
  const state = {scenarioId:"SIDE",difficulty:"HARD",messages,website:{companyName:"화면 검증",menus:[]}};
  await page.addInitScript(id => sessionStorage.setItem("scamguard.active.layout",
    JSON.stringify({sessionId:id,scenarioId:"SIDE"})),sid);
  const writes=[];
  await page.route("**/api/**",route => {
    const path=new URL(route.request().url()).pathname;
    if(route.request().method() !== "GET") writes.push(path);
    const json=path.endsWith("/me") ? {loginId:"layout",nickname:"화면검증"} :
      path.endsWith("/csrf") ? {headerName:"X-Test",token:"mock"} : state;
    return route.fulfill({json});
  });
  await page.goto("/");
  return {messages, writes};
}
test("긴 스마트폰 카드와 조사 도구는 화면 크기·확대·포커스 이동에도 접근할 수 있다", async ({page, context}) => {
  const {messages, writes} = await openLongInbox(page);
  const cards=page.locator(".directory button");
  await expect(cards).toHaveCount(messages.length);
  for(const [width,height,scale] of [[1920,1080,1],[1366,768,1],[390,740,1],[1366,768,1.5]]) {
    await page.setViewportSize({width,height});
    await page.locator(".sg").evaluate((el, factor) => el.style.zoom = factor, scale);
    const fits=await cards.evaluateAll(nodes => nodes.every((node,i) => {
      const card=node.getBoundingClientRect();
      const title=node.querySelector("strong").getBoundingClientRect();
      const sender=node.querySelector("small").getBoundingClientRect();
      return card.bottom >= title.bottom && card.right+1 >= title.right &&
        sender.top >= card.top && sender.right <= card.right+1 &&
        (!i || nodes[i-1].getBoundingClientRect().bottom <= card.top);
    }));
    expect(fits, width+"px at "+scale).toBe(true);
    expect(await page.locator(".sg").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    const decision=button(page,"최종 판단");
    if (width<761 || scale!==1) await decision.scrollIntoViewIfNeeded();
    await expect(decision).toBeInViewport();
    await button(page,"스마트폰").focus();
    await page.keyboard.press("Tab");
    await expect(button(page,"컴퓨터")).toBeFocused();
  }
  const other=await context.newPage();
  await other.bringToFront();
  await page.bringToFront();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toContainText("일시정지");
  expect(writes).toEqual([]);
});

test("예약 조회 전과 대기 응답을 구분하고 내부 예약 ID와 금액을 노출하지 않는다", async ({page}) => {
  const tool={eventName:"BOOKING_VERIFICATION_REQUESTED",targetId:"TRAVEL_BOOKING_CHECK",title:"가상 예약 확인"};
  const state={difficulty:"HARD",scenarioId:"TRAVEL",messages:[],website:{menus:[]},
    bookingPlatform:{platformName:"모의 예약 서비스"},tools:[tool],openedToolDetails:{}};
  let requests=0;
  await page.addInitScript(id=>sessionStorage.setItem("scamguard.active.pending",
    JSON.stringify({sessionId:id,scenarioId:"TRAVEL"})),sid);
  await page.route("**/api/**",async route=>{
    const path=new URL(route.request().url()).pathname;
    const reply=json=>route.fulfill({json});
    if(path.endsWith("/csrf")) return reply({headerName:"X-Test",token:"mock"});
    if(path.endsWith("/me")) return reply({loginId:"pending",nickname:"예약검증"});
    if(path.endsWith("/state")) return reply(state);
    if(path.endsWith("/events")) {
      const request=route.request().postDataJSON();
      expect(request.eventName).toBe(tool.eventName);
      const interaction={id:tool.targetId,resultStatus:"PENDING",resultMessage:"공식 확인을 기다리고 있습니다.",bookingId:null};
      state.openedToolDetails[tool.targetId]=interaction;
      requests++;
      return reply({eventId:request.eventId,sequenceNo:1,interaction});
    }
    throw Error(path);
  });
  await page.goto("/");
  await button(page,"예약 플랫폼").click();
  await expect(page.getByText("현재 공개된 자료가 없습니다.")).toBeVisible();
  await button(page,"예약 확인").click();
  await expect(page.locator(".resultMessage")).toHaveCount(0);
  expect(requests).toBe(0);
  await button(page,tool.title).click();
  const detail=page.locator(".materialDetail");
  await expect(detail).toContainText("대기 중");
  await expect(detail).toContainText("공식 확인을 기다리고 있습니다.");
  await expect(detail).not.toContainText(/예약 기록 없음|0원|TRAVEL_|PENDING/);
  expect(requests).toBe(1);
});

test("Chrome 기본 페이지 확대 150%에서 메시지와 최종 판단에 접근할 수 있다", async ({playwright,baseURL}, info) => {
  const context=await playwright.chromium.launchPersistentContext(info.outputPath("zoom-profile"), {
    channel:"chrome", baseURL, viewport:null, args:["--window-size=1366,768"],
  });
  try {
    const page=await context.newPage();
    const {messages,writes}=await openLongInbox(page);
    const metrics=()=>page.evaluate(()=>({ratio:devicePixelRatio,width:innerWidth}));
    const normal=await metrics();
    const settings=await context.newPage();
    await settings.goto("chrome://settings/appearance");
    await settings.evaluate(()=>new Promise(done=>chrome.settingsPrivate.setDefaultZoom(1.5,done)));
    await settings.close();
    await page.reload();
    await expect(page.locator(".directory button")).toHaveCount(messages.length);
    const zoomed=await metrics();
    expect(zoomed.ratio / normal.ratio).toBeCloseTo(1.5,1);
    expect(zoomed.width).toBeLessThan(normal.width * 0.7);
    expect(await page.locator(".sg").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await expect(button(page,"컴퓨터")).toBeInViewport();
    const last=page.locator(".directory button").last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    const decision=button(page,"최종 판단");
    await decision.scrollIntoViewIfNeeded();
    await expect(decision).toBeInViewport();
    await page.screenshot({path:info.outputPath("150-percent.png")});
    expect(writes).toEqual([]);
  } finally {await context.close();}
});
