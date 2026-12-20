import { eventUuid } from "../game/api.js";

export const scenarios = { JOB: "채용", SIDE: "재택부업", INV: "투자 리딩방", TRAVEL: "숙소 예약" };
export const levels = { EASY: "쉬움", MEDIUM: "보통", HARD: "어려움" };
export const pageEvents = {
  GENERAL: "COMPUTER_PAGE_VIEWED",
  DETAIL: "DETAIL_VIEWED",
  OFFICIAL: "OFFICIAL_INFO_VIEWED",
  FAQ: "FAQ_VIEWED",
  NOTICE: "NOTICE_VIEWED",
};

export function registrationIssue({ loginId, nickname, password, passwordConfirm }) {
  if (!/^[A-Za-z0-9_]{4,20}$/.test(loginId))
    return { field: "loginId", message: "아이디는 영문, 숫자, 밑줄 4~20자로 입력하세요." };
  if ([...nickname].length < 2 || [...nickname].length > 12 || nickname !== nickname.trim())
    return { field: "nickname", message: "닉네임은 양끝 공백 없이 2~12자로 입력하세요." };
  if (!password.trim() || [...password].length < 8 || [...password].length > 64)
    return { field: "password", message: "비밀번호는 8~64자로 입력하세요." };
  if (password !== passwordConfirm)
    return { field: "passwordConfirm", message: "비밀번호 확인이 일치하지 않습니다." };
  return null;
}
export function registrationError(fields) {
  return registrationIssue(fields)?.message ?? "";
}

export function createClient(transport = globalThis.fetch, expired = () => {}) {
  let token;
  const csrf = () =>
    (token ??= read("/auth/csrf").catch((error) => {
      token = null;
      throw error;
    }));
  async function fetcher(url, init = {}) {
    const write = !!init.method && init.method !== "GET";
    const headers = new Headers(init.headers);
    if (write) {
      // A tab can outlive the backend session that issued its anonymous CSRF token.
      if (url === "/api/auth/login") token = null;
      const { headerName, token: value } = await csrf();
      if (!headerName || !value) throw new Error("보안 토큰을 확인할 수 없습니다.");
      headers.set(headerName, value);
    }
    let response;
    try {
      response = await transport(url, {
        ...init,
        credentials: "include",
        cache: "no-store",
        headers,
        signal: init.signal ?? AbortSignal.timeout(url.endsWith("/feedback") ? 40000 : 20000),
      });
    } catch (error) {
      if (error.name === "TimeoutError" || error.name === "AbortError")
        throw new Error("서버 응답 시간이 초과되었습니다.");
      throw new Error("서버에 연결할 수 없습니다. 연결을 확인하고 다시 시도하세요.");
    }
    if (response.status === 403) token = null;
    let missingLogin = response.status === 401;
    if (response.status === 403 && write && !url.startsWith("/api/auth/")) {
      // Spring can reject the CSRF token before reporting an expired login.
      const identity = await fetcher("/api/auth/me");
      missingLogin = identity.status === 401;
    }
    if (missingLogin && !["/api/auth/me", "/api/auth/login"].includes(url)) {
      token = null;
      expired();
    }
    return response;
  }
  async function read(path, init = {}) {
    const response = await fetcher("/api" + path, init);
    if (!response.ok) {
      const reasons = {
        400: "입력값을 확인하세요.",
        401: "아이디와 비밀번호 또는 로그인 상태를 확인하세요.",
        403: "접근 권한 또는 보안 토큰을 확인한 뒤 다시 시도하세요.",
        404: "자료를 찾을 수 없습니다.",
        409: "현재 상태에서 요청을 처리할 수 없습니다.",
        429: "잠시 후 다시 로그인하세요.",
      };
      const message =
        path === "/auth/register" && response.status === 409
          ? "이미 사용 중인 아이디입니다."
          : reasons[response.status];
      throw Object.assign(new Error(message ?? "서버 요청을 처리하지 못했습니다. 다시 시도하세요."), {
        status: response.status,
      });
    }
    return response.status === 204 ? null : response.json();
  }
  return {
    read,
    fetcher,
    rotate: async () => {
      token = null;
      await csrf();
    },
    post: (path, data) =>
      read(path, {
        method: "POST",
        ...(data === undefined
          ? {}
          : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
      }),
  };
}

// Keep an uncertain action until its original wire request has been acknowledged.
export function eventJournal(sessionId, client, saved = {}, remember = () => {}) {
  let pending,
    lastSequence = saved.sequence ?? 0;
  const started = saved.started ?? Date.now();
  if (saved.body) {
    const payload = JSON.parse(saved.body);
    if (payload.sessionId === sessionId) pending = { payload, body: saved.body };
  }
  const persist = () => remember({ started, sequence: lastSequence, body: pending?.body });
  return {
    get pending() {
      return pending?.payload;
    },
    async send(eventName, targetId, extra = {}) {
      if (
        pending &&
        (pending.payload.eventName !== eventName ||
          pending.payload.targetId !== targetId ||
          pending.payload.selectedResult !== extra.selectedResult)
      )
        throw new Error("먼저 이전 조사 요청을 다시 확인하세요.");
      if (!pending) {
        const payload = {
          sessionId,
          eventId: eventUuid(),
          eventName,
          targetId,
          elapsedMs: Math.max(0, Date.now() - started),
          ...extra,
        };
        pending = { payload, body: JSON.stringify(payload) };
        persist();
      }
      if (pending.request) return pending.request;
      const entry = pending;
      entry.request = client
        .read("/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: entry.body,
        })
        .then((data) => {
          if (
            data.eventId !== entry.payload.eventId ||
            !Number.isSafeInteger(data.sequenceNo) ||
            data.sequenceNo <= lastSequence ||
            !data.interaction
          )
            throw new Error("조사 응답 순서를 확인할 수 없습니다.");
          lastSequence = data.sequenceNo;
          pending = null;
          persist();
          return data;
        })
        .catch((error) => {
          entry.request = null;
          if ([400, 403, 404, 409, 410, 422].includes(error.status)) {
            pending = null;
            persist();
          }
          throw error;
        });
      return entry.request;
    },
  };
}

// Only a server unlock adds a message. Replayed receipts update the same row.
export function applyMessageReceipt(messages, eventName, receipt) {
  if (eventName !== "MESSAGE_VIEWED" && !receipt.newlyUnlockedMessages?.length) return messages;
  const rows = new Map(messages.map((message) => [message.id, message]));
  for (const message of receipt.newlyUnlockedMessages ?? []) {
    if (message.id) rows.set(message.id, { ...rows.get(message.id), ...message });
  }
  const viewed = receipt.interaction;
  if (eventName === "MESSAGE_VIEWED" && rows.has(viewed.id)) {
    rows.set(viewed.id, { ...rows.get(viewed.id), ...viewed, read: true });
  }
  return [...rows.values()];
}

// Classify only the public attribution. The body and case outcome are never used.
export function materialOrigin(source, title = "") {
  if (
    source === "MESSAGE" ||
    /담당자.*(?:제공|전달)|(?:^|\s)외부\s/.test(source ?? "") ||
    /담당자\s*(?:제공|전달)/.test(title)
  )
    return "claim";
  if (/(?:^|\s)공식(?:\s|$)|공지사항$/.test(source ?? "")) return "official";
  return "unspecified";
}

export function comparisonAvailable(state) {
  const used = new Set((state.usedHints ?? []).map(hint => hint?.id).filter(Boolean));
  return state.difficulty === "EASY" || (state.difficulty === "MEDIUM" && used.size >= 2);
}

export function comparisonRows(state, opened = new Map()) {
  if (!comparisonAvailable(state)) return [];
  const rows = (state.comparison ?? [])
    .map((row) => ({
      ...row,
      origin: materialOrigin(row.source, opened.get(row.id)?.title),
    }))
    .filter((row) => row.origin !== "unspecified");
  return rows.some((row) => row.origin === "claim") && rows.some((row) => row.origin === "official")
    ? rows
    : [];
}
