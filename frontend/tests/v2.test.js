import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyMessageReceipt,
  comparisonRows,
  materialOrigin,
  createClient,
  eventJournal,
  registrationError,
} from "../src/v2/client.js";
test("메시지 열람·후속 해금 응답의 공개 필드를 보존하고 재전송 시 중복하지 않는다", () => {
  const initial = [{ id: "A", text: "초기 본문", read: false }];
  const receipt = {
    interaction: { id: "A", title: "열람 제목", senderDisplayName: "담당자", text: "고정 본문" },
    newlyUnlockedMessages: [{ id: "B", title: "후속 제목", senderDisplayName: "지원팀", text: "후속 본문" }],
  };
  const updated = applyMessageReceipt(initial, "MESSAGE_VIEWED", receipt);
  assert.deepEqual(updated, [{ ...receipt.interaction, read: true }, receipt.newlyUnlockedMessages[0]]);
  assert.deepEqual(applyMessageReceipt(updated, "MESSAGE_VIEWED", receipt), updated);
  assert.equal(initial[0].read, false);
});
test("가입 길이는 코드 포인트 기준이며 확인값과 양끝 공백을 검사한다", () => {
  const form = {
    loginId: "name_9",
    password: "🔒".repeat(8),
    passwordConfirm: "🔒".repeat(8),
    nickname: "한글",
  };
  assert.equal(registrationError(form), "");
  for (const change of [
    { loginId: "한글id" },
    { nickname: " 이름" },
    { password: "        " },
    { passwordConfirm: "x" },
  ])
    assert.ok(registrationError({ ...form, ...change }));
});
test("인증 쿠키와 서버 지정 CSRF 헤더를 사용하고 회전된 토큰을 적용한다", async () => {
  let n = 0,
    expired = 0;
  const tokens = [];
  const client = createClient(
    async (path, init) => {
      assert.equal(init.credentials, "include");
      if (path.endsWith("/csrf")) return Response.json({ headerName: "X-Test", token: String(++n) });
      if (path.endsWith("/state")) return new Response(null, { status: 401 });
      tokens.push(init.headers.get("X-Test"));
      return Response.json({});
    },
    () => expired++,
  );
  await client.post("/auth/login", {});
  await client.rotate();
  await client.post("/events", {});
  assert.deepEqual(tokens, ["1", "2"]);
  await assert.rejects(client.read("/sessions/id/state"));
  assert.equal(expired, 1);
});
test("조사 응답 유실 시 선택·시간·UUID를 보존하고 다른 이벤트를 차단한다", async () => {
  const bodies = [];
  const journal = eventJournal("session", {
    read: async (_, init) => {
      bodies.push(init.body);
      if (bodies.length === 1) throw Error("lost");
      return { sequenceNo: 1, eventId: JSON.parse(init.body).eventId, interaction: { completed: true } };
    },
  });
  await assert.rejects(journal.send("WORK_TASK_COMPLETED", "T", { selectedResult: "NORMAL" }));
  await assert.rejects(journal.send("WORK_TASK_COMPLETED", "T", { selectedResult: "ERROR" }));
  await journal.send("WORK_TASK_COMPLETED", "T", { selectedResult: "NORMAL" });
  assert.equal(bodies[0], bodies[1]);
  assert.equal(journal.pending, undefined);
});
test("가이드 비교에는 서로 다른 도구에서 열람한 자료와 난이도 조건이 모두 필요하다", () => {
  const comparison = [{ source: "MESSAGE" }, { source: "공식 정책" }];
  for (const [difficulty, count, expected] of [
    ["EASY", 0, 2],
    ["MEDIUM", 1, 0],
    ["MEDIUM", 2, 2],
    ["HARD", 2, 0],
  ])
    assert.equal(comparisonRows({ difficulty, usedHints: Array.from({length:count}, (_,id) => ({id:"hint-"+id})), comparison }).length, expected);
  assert.deepEqual(comparisonRows({ difficulty: "EASY", comparison: comparison.slice(0, 1) }), []);
});

test("같은 힌트의 재전달은 두 번째 고유 힌트로 세지 않는다", () => {
  const state = {difficulty:"MEDIUM",usedHints:[{id:"H1"},{id:"H1"}],
    comparison:[{source:"MESSAGE"},{source:"공식 정책"}]};
  assert.deepEqual(comparisonRows(state), []);
});
test("새로고침 후 불확실한 이벤트를 동일 본문으로 복원하고 낮은 sequenceNo를 적용하지 않는다", async () => {
  let saved;
  const store = (entry) => {
    saved = entry;
  };
  const original = eventJournal(
    "S",
    {
      read: async () => {
        throw Error("lost");
      },
    },
    { sequence: 6 },
    store,
  );
  await assert.rejects(original.send("HINT_USED", "HINT_1"));
  const body = saved.body;
  let sequenceNo = 5;
  const recovered = eventJournal(
    "S",
    {
      read: async (_, options) => {
        assert.equal(options.body, body);
        return { eventId: JSON.parse(body).eventId, sequenceNo, interaction: { id: "HINT_1" } };
      },
    },
    saved,
    store,
  );
  await assert.rejects(recovered.send("HINT_USED", "HINT_1"), /순서/);
  sequenceNo = 7;
  await recovered.send("HINT_USED", "HINT_1");
  assert.equal(saved.sequence, 7);
  assert.equal(saved.body, undefined);
});

test("보호된 쓰기 요청의 403에서 만료와 접근 거부를 구별하고 자동 재제출하지 않는다", async () => {
  for (const status of [401, 200]) {
    let expired = 0,
      writes = 0;
    const client = createClient(
      async (path) => {
        if (path.endsWith("/csrf")) return Response.json({ headerName: "X-CSRF-TOKEN", token: "test" });
        if (path.endsWith("/me")) return new Response(null, { status });
        writes++;
        return new Response(null, { status: 403 });
      },
      () => expired++,
    );
    await assert.rejects(client.post("/events", {}));
    assert.equal(writes, 1);
    assert.equal(expired, status === 401 ? 1 : 0);
  }
});
test("상대방 제공 공고는 비교의 왼쪽에 두고 출처 불명 공고를 공식 자료로 분류하지 않는다", () => {
  assert.equal(materialOrigin("채용팀 명의 외부 공고"), "claim");
  assert.equal(materialOrigin("부업 모집 게시물", "상품 검수 모집 (담당자 전달 공고)"), "claim");
  assert.equal(materialOrigin("부업 공고"), "unspecified");
  assert.equal(materialOrigin("업체 공식 홈페이지"), "official");
  const state = {
    difficulty: "EASY",
    comparison: [
      { id: "m", source: "MESSAGE" },
      { id: "ad", source: "담당자 제공 게시물" },
    ],
  };
  assert.deepEqual(comparisonRows(state), []);
  state.comparison.push({ id: "faq", source: "업체 공식 FAQ" });
  assert.deepEqual(
    comparisonRows(state).map((r) => r.origin),
    ["claim", "claim", "official"],
  );
});

test("열린 탭에서 백엔드가 재시작되면 로그인 전에 현재 세션의 CSRF를 받는다", async () => {
  let generation = 1;
  let submissions = 0;
  const client = createClient(async (path, init) => {
    if (path === "/api/auth/csrf") return Response.json({headerName: "X-Test", token: String(generation)});
    assert.equal(path, "/api/auth/login");
    assert.equal(init.headers.get("X-Test"), String(generation));
    submissions++;
    return Response.json({});
  });
  await client.rotate();
  generation++;
  await client.post("/auth/login", {});
  assert.equal(submissions, 1);
});
