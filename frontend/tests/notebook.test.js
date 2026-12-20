import test from "node:test";
import assert from "node:assert/strict";
import { addEvidence, addExcerpt, decodeNotebook, editNote, encodeNotebook, loadNotebook, notebook, notebookStatus, removeEvidence, saveNotebook } from "../src/game/notebook.js";
import { roomHUDData } from "../src/game/roomHUD.js";

const session = () => ({ sessionId: crypto.randomUUID(), memo: "" });
const row = { id: "page:A", kind: "page", source: "게임 내 홈페이지", ref: "A", title: "자료", text: '첫 줄\n"가" 📝' };
const wait = () => Promise.withResolvers();
const read = (run, memoText) => async () => Response.json({ sessionId: run.sessionId, memoText });
const ack = (run, payload, sequenceNo) => Response.json({ sessionId: run.sessionId, ...payload, saved: true, sequenceNo });

test("structured text, line breaks and emoji round trip; malformed and plain strings are preserved", () => {
  const value = { evidence: [row], note: '\n📝 "hello" \\ 끝\n' };
  assert.deepEqual(decodeNotebook(encodeNotebook(value)), value);
  for (const text of ["이전 메모\n", "ScamGuard.memo/1\n{", "ScamGuard.memo/1\n{}", "ScamGuard.memo/2\n{}", JSON.stringify(value)]) {
    assert.deepEqual(decodeNotebook(text), { evidence: [], note: text });
  }
  assert.equal(encodeNotebook({ evidence: [], note: "" }), "");
});

test("evidence deduplication, excerpts by source, deletion, legacy draft and session isolation", () => {
  const run = { ...session(), memo: "구버전 초안" };
  assert.equal(addEvidence(run, row), true);
  assert.equal(addEvidence(run, row), false);
  assert.equal(addExcerpt(run, "첫 줄", { source: "페이지", ref: "A" }), true);
  assert.equal(addExcerpt(run, "첫 줄", { source: "페이지", ref: "A" }), false);
  assert.equal(addExcerpt(run, "둘째 줄", { source: "페이지", ref: "A" }), true);
  assert.equal(addExcerpt(run, "첫 줄", { source: "페이지", ref: "B" }), true);
  removeEvidence(run, row.id);
  assert.equal(addEvidence(run, row), true);
  assert.equal(notebook(run).note, "구버전 초안");
  assert.equal(notebook(session()).evidence.length, 0);
  const hud = roomHUDData(run, "JOB");
  assert.equal(hud.evidenceCount, 4);
  assert.equal(hud.done[3], false);
  assert.ok(!JSON.stringify(hud).includes("구버전 초안"));
});

test("GET failure is distinct from empty, first GET merges collected items and preserves typing", async () => {
  const run = session(), gate = wait();
  await loadNotebook(run, async () => new Response(null, {status:503}));
  assert.equal(notebook(run).loaded, false);
  await assert.rejects(saveNotebook(run));
  const getting = loadNotebook(run, () => gate.promise);
  editNote(run, "작성 중"); addEvidence(run, row);
  gate.resolve(await read(run, "기존 서버 메모")()); await getting;
  assert.equal(notebook(run).note, "작성 중");
  assert.deepEqual(notebook(run).evidence.map(item => item.text), [row.text,"기존 서버 메모"]);
  await loadNotebook(run, read(run, "다른 저장 내용"));
  assert.equal(notebook(run).note, "작성 중");
});

test("only explicit saves PUT; lost receipt retries the exact body before saving a newer edit", async () => {
  const run = session(), puts = [], gate = wait();
  await loadNotebook(run, read(run, ""));
  editNote(run, "초안"); addEvidence(run,row);
  const sender = async (url, options) => {
    assert.equal(url, "/api/sessions/" + run.sessionId + "/memo");
    assert.equal(options.method,"PUT"); puts.push(options.body);
    if (puts.length === 1) return gate.promise;
    return ack(run, JSON.parse(options.body), puts.length);
  };
  const first = saveNotebook(run,sender);
  assert.equal(saveNotebook(run,sender),first);
  assert.equal(notebookStatus(notebook(run)),"저장 중");
  editNote(run,"새 메모"); removeEvidence(run,row.id);
  gate.reject(new TypeError("lost")); await assert.rejects(first);
  assert.equal(notebookStatus(notebook(run)),"저장 실패");
  await saveNotebook(run,sender);
  assert.equal(puts[0],puts[1]);
  assert.notEqual(JSON.parse(puts[2]).eventId,JSON.parse(puts[1]).eventId);
  assert.deepEqual(decodeNotebook(JSON.parse(puts[2]).memoText), { evidence: [], note:"새 메모" });
  assert.equal(notebookStatus(notebook(run)),"저장 완료");
});

test("late GET and PUT receipts do not replace newer edits or reverse recorded HUD progress", async () => {
  const run = session(), put = wait(), get = wait();
  await loadNotebook(run,read(run,"")); editNote(run,"먼저");
  const saving = saveNotebook(run, async (_, {body}) => { await put.promise; return ack(run,JSON.parse(body),3); });
  const reading = loadNotebook(run, () => get.promise);
  editNote(run,"나중"); put.resolve(); await saving;
  get.resolve(await read(run,"오래된 값")()); await reading;
  assert.equal(notebook(run).note,"나중");
  assert.equal(notebookStatus(notebook(run)),"미저장");
  assert.equal(roomHUDData(run,"JOB").done[3],true);
});

test("the 5000 UTF-16 limit includes serialized evidence; empty saves count only after a valid receipt", async () => {
  const run = session();
  await loadNotebook(run, read(run,""));
  await assert.rejects(saveNotebook(run, async () => Response.json({saved:true})));
  assert.equal(roomHUDData(run,"JOB").done[3],false);
  await saveNotebook(run, async (_, {body}) => { const p=JSON.parse(body); assert.equal(p.memoText,""); return ack(run,p,1); });
  assert.equal(roomHUDData(run,"JOB").done[3],true);
  addEvidence(run,row); editNote(run,"a");
  const extra=5000-encodeNotebook(notebook(run)).length;
  editNote(run,"a".repeat(extra+1));
  await saveNotebook(run,async (_, {body}) => { const p=JSON.parse(body); assert.equal(p.memoText.length,5000); return ack(run,p,2); });
  editNote(run,notebook(run).note + "🌱");
  let requests=0;
  await assert.rejects(saveNotebook(run,async () => { requests++; }));
  assert.equal(requests,0);
});
