import test from "node:test";
import assert from "node:assert/strict";
import { createServerRunData } from "../src/game/state.js";
import { investigate, addDraft, serverInvestigationEnabled, phoneInquiryAnswer } from "../src/game/investigation.js";
import { getPhoneInquiries } from "../src/game/api.js";
import { roomHUDData } from "../src/game/roomHUD.js";

function session() {
  return createServerRunData(1, {
    sessionId: "53be40dd-220b-47ac-b87a-5e211dc81a76", scenarioId: "JOB",
    messages: [{ id: "M1", text: "첫 메시지" }], currentStepId: "first",
  });
}

function reply(body, fields = {}) {
  const { eventId, targetId } = JSON.parse(body);
  return Response.json({
    eventId, sequenceNo: 1, currentStepId: "next", interaction: { id: targetId, text: "세션 본문" },
    unlockedMessageIds: ["M1", "M2"], newlyUnlockedMessages: [{ id: "M2", text: "해금" }],
    ...fields,
  });
}

test("lost response retains exact event body, concurrent clicks share it, a new action gets a fresh UUID", async () => {
  const run = session(), bodies = [];
  const send = async (url, {body}) => {
    assert.equal(url, "/api/events");
    bodies.push(body);
    if (bodies.length === 1) throw new TypeError("response lost");
    return reply(body);
  };
  const first = investigate(run, "MESSAGE_VIEWED", "M1", send);
  assert.equal(first, investigate(run, "MESSAGE_VIEWED", "M1", send));
  await assert.rejects(first);
  assert.deepEqual(run.viewedMessageIds, []);
  run.startedAt -= 4000;
  await investigate(run, "MESSAGE_VIEWED", "M1", send);
  assert.equal(bodies[0], bodies[1]);
  assert.deepEqual(run.messages.map(m => m.id), ["M1", "M2"]);
  assert.deepEqual(run.viewedMessageIds, ["M1"]);
  assert.equal(run.currentStepId, "next");
  await investigate(run, "MESSAGE_VIEWED", "M1", send);
  assert.notEqual(JSON.parse(bodies[2]).eventId, JSON.parse(bodies[0]).eventId);
});

test("server investigation and decision entry are enabled, and collecting cannot mark a save", () => {
  assert.ok(serverInvestigationEnabled("smartphone"));
  assert.ok(serverInvestigationEnabled("telephone"));
  assert.equal(serverInvestigationEnabled("notebook"), true);
  assert.equal(serverInvestigationEnabled("door"), true);
  const run = session();
  addDraft(run, "첫 단서");
  addDraft(run, "둘째 단서");
  assert.deepEqual(run.notebook.evidence.map(row => row.text), ["첫 단서", "둘째 단서"]);
  assert.equal(run.notebook.everSaved, false);
});

test("question answer is cached only after the server accepts the selection", async () => {
  const run = session();
  await assert.rejects(investigate(run, "QUESTION_SELECTED", "Q", async () => new Response(null, { status: 409 })));
  assert.equal(run.answers.has("Q"), false);
  const answer = { id: "Q", prompt: "공식 경로는?", answer: "사례별 답변" };
  await investigate(run, "QUESTION_SELECTED", "Q", async (_, { body }) => reply(body, { interaction: answer }));
  assert.deepEqual(run.answers.get("Q"), answer);
});

test("page types use the existing event contract and restore without rolling back the HUD", async () => {
  const { pageEvents } = await import("../src/game/investigation.js");
  assert.deepEqual(pageEvents, { GENERAL: "COMPUTER_PAGE_VIEWED", DETAIL: "DETAIL_VIEWED", OFFICIAL: "OFFICIAL_INFO_VIEWED" });
  const run = session();
  run.lastSequenceNo = 4;
  await investigate(run, pageEvents.OFFICIAL, "P", async (_, { body }) =>
    reply(body, { interaction: { id: "P", pageType: "OFFICIAL", title: "공식 안내", body: "확인한 자료" }, sequenceNo: 2 }));
  assert.deepEqual(run.viewedPageIds, ["P"]);
  assert.equal(run.currentStepId, "first");
  assert.equal(run.lastSequenceNo, 4);
});

test("phone directory accepts empty lists, nullable or descriptive contacts and inquiry usage", async () => {
  const directory = [{ contactActorId: "A", displayName: "문의처", contactInfo: null,
    inquiries: [{ id: "I", questionText: "문의", used: true }] },
    { contactActorId: "B", displayName: "지원팀", contactInfo: "게임 내 상담 창구", inquiries: [] }];
  for (const rows of [[], directory]) {
    assert.deepEqual(await getPhoneInquiries("one/two", async url => {
      assert.equal(url, "/api/sessions/one%2Ftwo/phone-inquiries");
      return Response.json(rows);
    }), rows);
  }
  for (const data of [{}, [{ ...directory[0], contactInfo: 123 }], [{ ...directory[0], inquiries: [{ used: "yes" }] }]]) {
    await assert.rejects(getPhoneInquiries("session", async () => Response.json(data)), /목록 형식/);
  }
});

test("an explicit redial is a fresh action; a connection alone does not complete telephone investigation", async () => {
  const run = session(), ids = [];
  const send = async (_, { body }) => {
    ids.push(JSON.parse(body).eventId);
    return reply(body, { interaction: { id: "A", contactActorId: "A", displayName: "공식 문의처" } });
  };
  await investigate(run, "PHONE_CALL_STARTED", "A", send);
  await investigate(run, "PHONE_CALL_STARTED", "A", send);
  assert.notEqual(ids[0], ids[1]);
  assert.equal(roomHUDData(run, "JOB").done[2], false);
});

test("rejected telephone events leave no answer, HUD progress or ambiguous retry", async () => {
  for (const status of [400, 404, 409]) {
    const run = session();
    await assert.rejects(phoneInquiryAnswer(run, "I", async () => new Response(null, { status })),
      error => error.status === status);
    assert.equal(run.pendingEvents.size, 0);
    assert.equal(run.phoneAnswers.size, 0);
    assert.equal(roomHUDData(run, "JOB").done[2], false);
  }
});

test("lost phone answer retries exact payload once, merges unlocks, and caches confirmed evidence per session", async () => {
  const run = session(), other = session(), bodies = [];
  run.viewedMessageIds.push("M1");
  run.viewedPageIds.push("P");
  const detail = { id: "I", contactActorId: "A", questionText: "진행 절차는?", answer: "공식 접수" };
  const send = async (_, { body }) => {
    bodies.push(body);
    if (bodies.length === 1) throw new TypeError("lost");
    return reply(body, { interaction: detail, unlockedTaskIds: ["T"], settlements: [], withdrawalPolicy: {} });
  };
  const first = phoneInquiryAnswer(run, "I", send);
  assert.equal(first, phoneInquiryAnswer(run, "I", send));
  await assert.rejects(first);
  assert.equal(roomHUDData(run, "JOB").count, 2);
  run.startedAt -= 500;
  assert.deepEqual(await phoneInquiryAnswer(run, "I", send), detail);
  assert.deepEqual(await phoneInquiryAnswer(run, "I", send), detail);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], bodies[1]);
  assert.deepEqual(run.unlockedTaskIds, ["T"]);
  assert.deepEqual(run.unlockedMessageIds, ["M1", "M2"]);
  assert.equal(run.lastSequenceNo, 1);
  assert.equal(roomHUDData(run, "JOB").count, 3);
  assert.deepEqual(run.usedInquiryIds, ["I"]);
  assert.equal(other.phoneAnswers.size, 0);
  assert.deepEqual(other.usedInquiryIds, []);
  addDraft(run, detail.questionText + "\n" + detail.answer);
  assert.equal(roomHUDData(run, "JOB").evidenceCount, 1);
  assert.match(run.notebook.evidence[0].text, /공식 접수/);
  assert.equal(run.notebook.everSaved, false);
});
