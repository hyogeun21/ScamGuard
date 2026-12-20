import { validTask } from "./sideInvestigation.js";

export async function getWorkTasks(sessionId, fetcher) {
  const rows = await request(`/sessions/${encodeURIComponent(sessionId)}/work-tasks`, {}, fetcher);
  if (!Array.isArray(rows) || !rows.every(validTask)) throw new Error("업무 목록 형식이 올바르지 않습니다.");
  return rows;
}

export const SCENARIO_IDS = Object.freeze({
  1: "JOB", 2: "SIDE", 3: "INV", 4: "TRAVEL",
});

export const DEMO_MODE = import.meta.env?.VITE_SCAMGUARD_MODE === "demo";

const BASE = "/api";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function eventUuid() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export async function getMemo(sessionId, fetcher) {
  const data = await request(`/sessions/${encodeURIComponent(sessionId)}/memo`, { cache: "no-store" }, fetcher);
  if (data?.sessionId !== sessionId || typeof data.memoText !== "string") throw new Error("메모 조회 응답을 확인할 수 없습니다.");
  return data.memoText;
}

export async function putMemo(sessionId, payload, fetcher) {
  const data = await request(`/sessions/${encodeURIComponent(sessionId)}/memo`, { method: "PUT", body: JSON.stringify(payload) }, fetcher);
  if (data?.sessionId !== sessionId || data.eventId !== payload.eventId || data.memoText !== payload.memoText ||
      data.saved !== true || !Number.isSafeInteger(data.sequenceNo) || data.sequenceNo < 1) throw new Error("메모 저장 응답을 확인할 수 없습니다.");
  return data;
}

async function request(path, options = {}, fetcher = globalThis.fetch, expectedStatus) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetcher(`${BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
    });
    if (!res.ok) {
      let message = `서버 요청 실패 (HTTP ${res.status})`;
      if (path === "/sessions/start") {
        if (res.status === 409) message = "실행 가능한 사례가 없습니다. DB 데이터를 확인하세요.";
        if (res.status === 400) message = "선택할 수 없는 시나리오입니다.";
      } else if (res.status === 409) {
        message = "현재 세션에서 이 조사를 진행할 수 없습니다.";
      }
      const error = new Error(message);
      error.status = res.status;
      if (res.status === 409 && path.endsWith("/result")) {
        const body = await res.json().catch(() => null);
        error.detail = body?.detail ?? body?.message;
      }
      throw error;
    }
    if (expectedStatus && res.status !== expectedStatus) throw new Error("서버 응답 상태를 확인할 수 없습니다.");
    return await res.json();
  } catch (error) {
    if (controller.signal.aborted) throw new Error("서버 응답 시간이 초과되었습니다.");
    if (error instanceof TypeError) throw new Error("서버 연결을 확인하세요.");
    if (error instanceof SyntaxError) throw new Error("서버 응답 JSON이 올바르지 않습니다.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function postDecision(sessionId, payload, fetcher) {
  return request(`/sessions/${encodeURIComponent(sessionId)}/decision`, {
    method: "POST", body: JSON.stringify(payload),
  }, fetcher, 201);
}

export async function abandonSession(sessionId, fetcher) {
  const data = await request(`/sessions/${encodeURIComponent(sessionId)}/abandon`, { method: "POST" }, fetcher, 200);
  if (data?.sessionId !== sessionId || data.status !== "ABANDONED") {
    throw new Error("중도 종료 응답을 확인할 수 없습니다.");
  }
  return data;
}

export function getSessionResult(sessionId, fetcher) {
  return request(`/sessions/${encodeURIComponent(sessionId)}/result`, { cache: "no-store" }, fetcher, 200);
}

export function generateFeedback(sessionId, fetcher) {
  return request(`/sessions/${encodeURIComponent(sessionId)}/feedback`, { method: "POST" }, fetcher, 200);
}

export async function getScenarios(fetcher) {
  const data = await request("/scenarios", {}, fetcher);
  if (!Array.isArray(data) || !data.every(row =>
    row && typeof row.scenarioId === "string" && typeof row.isActive === "boolean"
  )) throw new Error("시나리오 목록 형식이 올바르지 않습니다.");
  return data;
}

export function isPlayable(id, rows) {
  return ["JOB", "SIDE"].includes(SCENARIO_IDS[id]) &&
    rows.some(row => row.scenarioId === SCENARIO_IDS[id] && row.isActive === true);
}

export async function startSession(id, fetcher) {
  const scenarioId = SCENARIO_IDS[id];
  if (!["JOB", "SIDE"].includes(scenarioId)) throw new Error("아직 서버 플레이를 지원하지 않는 유형입니다.");
  const data = await request("/sessions/start", {
    method: "POST",
    body: JSON.stringify({ scenarioId }),
  }, fetcher);
  if (!data || !UUID.test(data.sessionId ?? "") || data.scenarioId !== scenarioId ||
    typeof data.currentStepId !== "string" || !data.currentStepId || !Array.isArray(data.messages)) {
    throw new Error("세션 시작 응답이 올바르지 않습니다.");
  }
  return data;
}


export function postEvent(body, fetcher) {
  return request("/events", { method: "POST", body }, fetcher);
}

export async function getPhoneInquiries(sessionId, fetcher) {
  const contacts = await request(`/sessions/${encodeURIComponent(sessionId)}/phone-inquiries`, {}, fetcher);
  if (!Array.isArray(contacts) || !contacts.every(contact => contact &&
      typeof contact.contactActorId === "string" && typeof contact.displayName === "string" &&
      (contact.contactInfo === null || typeof contact.contactInfo === "string") &&
      Array.isArray(contact.inquiries) && contact.inquiries.every(inquiry => inquiry &&
        typeof inquiry.id === "string" && typeof inquiry.questionText === "string" &&
        typeof inquiry.used === "boolean"))) {
    throw new Error("전화 문의 목록 형식이 올바르지 않습니다.");
  }
  return contacts;
}

export async function getQuestions(sessionId, messageId, fetcher) {
  const query = new URLSearchParams({ messageId });
  const rows = await request(`/sessions/${encodeURIComponent(sessionId)}/questions?${query}`, {}, fetcher);
  if (!Array.isArray(rows) || !rows.every(row => row && typeof row.id === "string" &&
      typeof row.prompt === "string" && typeof row.used === "boolean")) {
    throw new Error("질문 목록 형식이 올바르지 않습니다.");
  }
  return rows;
}

export async function getComputerPages(sessionId, fetcher) {
  const rows = await request(`/sessions/${encodeURIComponent(sessionId)}/computer-pages`, {}, fetcher);
  if (!Array.isArray(rows) || !rows.every(row => row && typeof row.id === "string" &&
      typeof row.title === "string" && typeof row.sourceLabel === "string" &&
      ["GENERAL", "DETAIL", "OFFICIAL"].includes(row.pageType))) {
    throw new Error("컴퓨터 페이지 목록 형식이 올바르지 않습니다.");
  }
  return rows;
}
