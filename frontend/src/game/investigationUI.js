import { getComputerPages, getPhoneInquiries, getQuestions } from "./api.js";
import { investigate, pageEvents, pendingQuestion, phoneInquiryAnswer } from "./investigation.js";
import { addEvidence, notebook, notebookStatus } from "./notebook.js";
import "./investigation.css";

import { node, button, card, closeButton } from "./investigationElements.js";
import { sideComputerEnabled } from "./sideInvestigation.js";
import { sideComputerPanel } from "./sideInvestigationUI.js";

export function steps(active = 1) {
  const list = node("ol", null, "sg-invest-steps");
  list.setAttribute("aria-label", "게임 진행 단계");
  ["1 시나리오 선택", "2 정보 조사", "3 최종 판단", active === 3 ? "4 결과 확인" : "4 AI 피드백"].forEach((label, index) => {
    const step = node("li", label);
    if (index === active) step.setAttribute("aria-current", "step");
    list.append(step);
  });
  return list;
}


const pageLabels = { GENERAL: "일반 자료", DETAIL: "상세 자료", OFFICIAL: "공식 정보" };

function pageContent(body) {
  // Display a server-supplied list of labeled facts as rows. Keep freeform pages verbatim.
  const rows = body.trim().split(/\r?\n/).map(line => /^([가-힣][가-힣 ·/]{0,24}):[ \t]+(.+)$/.exec(line));
  if (rows.length < 2 || rows.some(row => !row)) return card("자료 본문", body);
  const facts = node("dl", null, "sg-invest-facts");
  for (const [, label, value] of rows) {
    const row = node("div");
    row.append(node("dt", label + ":"), " ", node("dd", value));
    facts.append(row, "\n");
  }
  return facts;
}

export function openInvestigation(scene) {
  const { root, run } = scene;
  const computer = scene.type === "computer";
  let callingApp = scene.type === "telephone";
  let contacts = null;
  let contactId = null;
  let connectedId = null;
  let phoneReplyId = null;
  root.className = "sg-window sg-investigation";
  const shell = node("div", null, computer ? "sg-invest-browser" : "sg-invest-phone");
  const title = node("h2", computer ? "컴퓨터 조사" : "휴대전화 조사");
  title.id = "sg-dialog-title";
  const nav = node("nav", null, "sg-invest-nav");
  nav.setAttribute("aria-label", computer ? "해금된 페이지" : "수신 메시지");
  const detail = node("article", null, "sg-invest-reader");
  detail.dataset.memoScope = "";
  const status = node("div", null, "sg-invest-status");
  status.setAttribute("role", "status");
  const footer = node("footer", null, "sg-invest-actions");
  const back = button("방으로", () => scene.close(), "sg-invest-back");
  const selectionTools = node("div");
  selectionTools.dataset.selectionTools = "";
  const memoSlot = node("div");
  footer.append(status, selectionTools, back, memoSlot);

  const sidebar = node("aside", null, "sg-invest-sidebar");
  const evidence = node("div", null, "sg-invest-evidence");
  const address = node("span", null, "sg-invest-address");
  const list = node("div", null, "sg-invest-list");
  const summary = node("header", null, "sg-invest-phone-summary");
  const deviceTitle = node("h3");
  const appNav = node("div", null, "sg-invest-app-nav");
  const description = node("p", null, "sg-invest-muted");
  const dialSlot = node("div", null, "sg-invest-dial");
  if (computer) {
    const bar = node("header", null, "sg-invest-browserbar");
    const sourceField = node("div", null, "sg-invest-source");
    sourceField.append(node("span", "자료 출처"), address);
    bar.append(sourceField, title);
    nav.append(node("h3", "조사 자료"), node("p", "해금된 자료를 선택하세요.", "sg-invest-muted"), list);
    if (sideComputerEnabled(run)) {
      nav.classList.add("sg-side-navigation");
    }
    const tips = card("비교 조사 팁", "휴대전화로 받은 안내와 자료의 내용을 직접 대조하세요.", "sg-invest-tip");
    tips.setAttribute("role", "note");
    tips.querySelector("p").id = "sg-invest-tip-text";
    nav.setAttribute("aria-describedby", "sg-invest-tip-text");
    nav.append(tips);
    sidebar.append(node("h3", "스마트폰 안내와 비교"), evidence);
    const columns = node("div", null, "sg-invest-com-columns");
    columns.append(nav, detail, sidebar);
    shell.append(bar, columns, footer);
  } else {
    const device = node("div", null, "sg-invest-device");
    const deviceActions = node("div", null, "sg-invest-device-actions");
    deviceActions.append(dialSlot, appNav);
    device.append(deviceTitle, list, deviceActions);
    nav.append(title, description, device);
    const panel = node("div", null, "sg-invest-phone-panel");
    panel.append(summary, detail, footer);
    shell.append(nav, panel);
  }
  root.append(steps(), shell, closeButton(() => scene.close()));

  let pages = null;
  let selected = null;
  let questions = null;
  let answer = null;
  let busy = false;
  let notice = "";
  let retry = null;
  const live = () => shell.isConnected && root === scene.root && !scene.closing;
  const side = computer && sideComputerEnabled(run) ? sideComputerPanel({
    run, list, detail, sidebar, memoSlot, perform, draw, memoButton, resetView() {
      scene.selectionMemo?.reset();
      retry = null;
      notice = "";
      detail.scrollTop = sidebar.scrollTop = 0;
    },
  }) : null;
  const returnToPages = button("컴퓨터 자료로", () => {
    side.navigate(null);
    loadPages();
  }, "sg-invest-back");
  if (side) footer.insertBefore(returnToPages, back);
  const toList = button("목록으로", () => {
    const previous = selected?.id;
    selected = questions = answer = retry = null;
    notice = "";
    scene.selectionMemo?.reset();
    detail.scrollTop = 0;
    draw();
    list.querySelector(`[data-focus-key="${computer ? "p" : "m"}-${CSS.escape(previous)}"]`)?.focus();
  }, "sg-invest-back");
  footer.insertBefore(toList, back);

  async function perform(action, message, afterSuccess) {
    if (busy || !live()) return;
    const focusKey = document.activeElement?.dataset.focusKey;
    busy = true;
    retry = null;
    notice = message;
    draw();
    try {
      await action();
      notice = "";
    } catch (error) {
      notice = error.message;
      if (![400, 404, 409].includes(error.status)) {
        retry = () => perform(action, message, afterSuccess);
      }
      return;
    } finally {
      busy = false;
      if (live()) {
        draw();
        if (document.activeElement === document.body && focusKey) {
          root.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
        }
      }
    }
    if (live() && afterSuccess) afterSuccess();
  }

  function memoButton(key, text, subject, kind, ref, source, title) {
    const id = kind + ":" + key;
    const added = notebook(run).evidence.some(row => row.id === id);
    return button(added ? subject + " 추가됨" : subject + " 메모에 추가", () => {
      addEvidence(run, { id, kind, ref, source, title, text });
      notice = subject + " 내용을 조사 메모 초안에 추가했습니다.";
      draw();
      back.focus({ preventScroll: true });
    }, "sg-invest-primary", busy || added);
  }

  function openMessage(message) {
    perform(async () => {
      selected = await investigate(run, "MESSAGE_VIEWED", message.id);
      detail.scrollTop = 0;
      questions = null;
      answer = null;
    }, "메시지를 여는 중…", showQuestions);
  }

  function showQuestions() {
    return perform(async () => {
      questions = await getQuestions(run.sessionId, selected.id);
    }, "질문을 불러오는 중…");
  }

  function selectQuestion(question) {
    perform(async () => {
      answer = run.answers.get(question.id) ?? await investigate(run, "QUESTION_SELECTED", question.id);
    }, "답변을 확인하는 중…", async () => {
      await showQuestions();
      if (live()) detail.querySelector(".sg-invest-reply")?.focus();
    });
  }

  function drawQuestions() {
    const section = node("section", null, "sg-invest-questions");
    section.append(node("h4", "추가로 확인할 질문"));
    const choices = node("div", null, "sg-invest-choices");
    if (!questions) {
      choices.append(button("질문 목록 조회", showQuestions, "sg-invest-choice", busy));
    } else if (!questions.length) {
      choices.append(node("p", "현재 선택할 수 있는 질문이 없습니다.", "sg-invest-muted"));
    } else {
      questions.forEach((question, index) => {
        const cached = run.answers.has(question.id);
        const used = question.used || cached;
        const choice = button(null, () => selectQuestion(question), "sg-invest-choice",
          busy || (used && !cached && !pendingQuestion(run, question.id)));
        choice.dataset.focusKey = "q-" + question.id;
        choice.append(node("span", String(index + 1), "sg-invest-number"), node("span", question.prompt));
        if (used) choice.append(node("small", "확인함"));
        choices.append(choice);
      });
    }
    section.append(choices);
    detail.append(section);
    if (answer) {
      const reply = card(answer.prompt, answer.answer, "sg-invest-reply");
      reply.tabIndex = -1;
      reply.setAttribute("aria-label", "선택한 질문의 답변");
      reply.dataset.memoRef = answer.id;
      reply.append(memoButton(answer.id, answer.answer, "질문·답변", "question", answer.id, "스마트폰", answer.prompt));
      detail.append(reply);
    }
  }

  function drawPhone() {
    list.replaceChildren();
    for (const message of run.messages) {
      const read = run.viewedMessageIds.includes(message.id);
      const item = button(null, () => openMessage(message), "sg-invest-message", busy);
      item.dataset.focusKey = "m-" + message.id;
      item.setAttribute("aria-current", String(selected?.id === message.id));
      item.append(node("small", read ? "읽음" : "새 메시지"), node("strong", message.text, "sg-invest-preview"));
      if (message.sentAt) item.append(node("small", message.sentAt));
      list.append(item);
    }
    if (!run.messages.length) list.append(node("p", "아직 수신한 메시지가 없습니다.", "sg-invest-muted"));
    detail.replaceChildren();
    if (!selected) {
      summary.replaceChildren(node("h3", "메시지 상세"));
      detail.append(node("p", "왼쪽 수신함에서 확인할 메시지를 선택하세요.", "sg-invest-empty"));
      return;
    }
    const heading = node("div", null, "sg-invest-heading");
    heading.append(node("h3", "메시지 상세"), node("span", "선택한 메시지", "sg-invest-badge"));
    summary.replaceChildren(heading);
    const meta = [selected.channel, selected.sentAt && `수신 ${selected.sentAt}`].filter(Boolean).join("  ·  ");
    if (meta) summary.append(node("p", meta, "sg-invest-meta"));
    detail.append(card("받은 메시지", selected.text));
    drawQuestions();
    memoSlot.append(memoButton(selected.id, selected.text, "메시지", "message", selected.id, selected.channel || "스마트폰"));
  }

  function loadPages() {
    perform(async () => {
      pages = await getComputerPages(run.sessionId);
    }, "페이지 목록을 불러오는 중…");
  }

  function switchApp(toCalls) {
    if (busy || callingApp === toCalls) return;
    scene.selectionMemo?.reset();
    callingApp = toCalls;
    connectedId = null;
    phoneReplyId = null;
    retry = null;
    notice = "";
    list.scrollTop = detail.scrollTop = 0;
    if (toCalls) {
      contacts = null;
      loadContacts();
    } else draw();
    appNav.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }

  function drawApps() {
    title.textContent = callingApp ? "전화 문의" : "휴대전화 조사";
    description.textContent = callingApp ? "공식 연락 대상을 선택해 문의하세요." : "도착한 메시지를 선택해 내용을 확인하세요.";
    deviceTitle.textContent = callingApp ? "공식 연락처" : "수신 메시지";
    nav.setAttribute("aria-label", deviceTitle.textContent);
    appNav.replaceChildren();
    for (const [label, isCall] of [["메시지", false], ["전화", true]]) {
      const tab = button(label, () => switchApp(isCall), "sg-invest-app", busy && callingApp !== isCall);
      tab.style.backgroundImage = isCall ? "url('/assets/smartphone-phone-icon.svg')" : "url('/assets/smartphone-message-icon.svg')";
      tab.setAttribute("aria-pressed", String(callingApp === isCall));
      appNav.append(tab);
    }
    dialSlot.replaceChildren();
  }

  function loadContacts() {
    return perform(async () => {
      contacts = await getPhoneInquiries(run.sessionId);
      if (!contacts.some(row => row.contactActorId === contactId)) {
        contactId = contacts[0]?.contactActorId ?? null;
        connectedId = null;
        phoneReplyId = null;
      }
    }, "전화 문의 목록을 불러오는 중…");
  }

  function startCall(contact) {
    perform(async () => {
      await investigate(run, "PHONE_CALL_STARTED", contact.contactActorId);
      connectedId = contact.contactActorId;
    }, "게임 내 통화를 연결하는 중…", loadContacts);
  }

  function openInquiry(inquiry) {
    if (run.phoneAnswers.has(inquiry.id)) {
      phoneReplyId = inquiry.id;
      draw();
      detail.querySelector(".sg-invest-call-reply")?.focus();
      return;
    }
    perform(async () => {
      const reply = await phoneInquiryAnswer(run, inquiry.id);
      phoneReplyId = reply.id;
    }, "문의 답변을 확인하는 중…", async () => {
      await loadContacts();
      if (live()) detail.querySelector(".sg-invest-call-reply")?.focus();
    });
  }

  function drawCalls() {
    list.replaceChildren();
    detail.replaceChildren();
    const contact = contacts?.find(row => row.contactActorId === contactId);
    for (const row of contacts ?? []) {
      const pick = button(null, () => {
        if (row.contactActorId === contactId) return;
        contactId = row.contactActorId;
        connectedId = phoneReplyId = null;
        notice = "";
        retry = null;
        detail.scrollTop = 0;
        draw();
      }, "sg-invest-contact", busy || (connectedId !== null && connectedId !== row.contactActorId));
      pick.setAttribute("aria-current", String(row === contact));
      pick.append(node("strong", row.displayName), node("small", row.contactInfo ?? "연락처 미제공"));
      list.append(pick);
    }
    const connected = !!contact && connectedId === contactId;
    summary.replaceChildren(node("h3", contact?.displayName ?? "공식 연락처"));
    if (contact) {
      summary.append(node("p", (contact.contactInfo ?? "연락처 미제공") + (connected ? " · 게임 내 통화 중" : " · 통화 대기"), "sg-invest-meta"));
      if (!connected) dialSlot.append(button("통화 시작", () => startCall(contact), "sg-invest-primary", busy || !contact.inquiries.length));
    }
    if (!contact) {
      if (contacts) detail.append(node("p", "현재 해금된 연락 대상이 없습니다.", "sg-invest-empty"));
    } else {
      detail.append(node("h4", "문의할 내용"));
      if (!contact.inquiries.length) detail.append(node("p", "현재 해금된 문의가 없습니다.", "sg-invest-muted"));
      else if (!connected) detail.append(node("p", "새 문의는 통화 시작 후 선택할 수 있습니다.", "sg-invest-muted"));
      const choices = node("div", null, "sg-invest-choices");
      for (const inquiry of contact.inquiries) {
        const cached = run.phoneAnswers.has(inquiry.id);
        const pending = run.pendingEvents.has(JSON.stringify(["PHONE_INQUIRY_SELECTED", inquiry.id]));
        const unavailable = !cached && !pending && (!connected || inquiry.used);
        const choice = button(inquiry.questionText, () => openInquiry(inquiry), "sg-invest-choice", busy || unavailable);
        choice.dataset.focusKey = "call-" + inquiry.id;
        if (cached) choice.append(node("small", "답변 다시 보기"));
        else if (pending) choice.append(node("small", "다시 시도"));
        else if (inquiry.used) choice.append(node("small", "사용됨 · 답변 기록 없음"));
        choices.append(choice);
      }
      detail.append(choices);
      const history = [...run.phoneAnswers.values()].filter(reply => reply.contactActorId === contactId);
      if (history.length) detail.append(node("h4", "확인한 문의 기록", "sg-invest-history-title"));
      for (const reply of history) {
        const record = node("details", null, "sg-invest-card sg-invest-reply");
        record.dataset.memoRef = reply.id;
        record.append(node("summary", reply.questionText), node("p", reply.answer, "sg-invest-prose"),
          memoButton(reply.id, reply.answer, "전화 답변", "phone", reply.id, contact.displayName, reply.questionText));
        record.open = reply.id === phoneReplyId;
        if (record.open) {
          record.classList.add("sg-invest-call-reply");
          record.tabIndex = -1;
        }
        detail.append(record);
      }
    }
    if (!busy) list.append(button("목록 새로고침", loadContacts, "sg-invest-refresh"));
    if (connected) memoSlot.append(button("통화 종료", () => {
      connectedId = null;
      notice = "통화를 종료했습니다.";
      retry = null;
      draw();
      dialSlot.querySelector("button")?.focus({ preventScroll: true });
    }, "sg-invest-back", busy));
  }

  function openPage(page) {
    if (side?.section) side.navigate(null);
    perform(async () => {
      selected = await investigate(run, pageEvents[page.pageType], page.id);
      detail.scrollTop = 0;
    }, "페이지를 여는 중…", loadPages);
  }

  function drawEvidence() {
    const read = run.messages.filter(message => run.viewedMessageIds.includes(message.id));
    evidence.replaceChildren(node("p", `열람한 메시지 ${read.length} · 확인한 답변 ${run.answers.size}`, "sg-invest-muted"));
    if (!read.length && !run.answers.size) {
      evidence.append(node("p", "휴대전화에서 메시지를 열거나 질문하면 이곳에서 함께 확인할 수 있습니다.", "sg-invest-empty"));
    }
    for (const message of read) {
      const item = card("받은 메시지", message.text, "sg-invest-received");
      if (message.sentAt) item.querySelector("h4").append(node("small", "수신 " + message.sentAt));
      evidence.append(item);
    }
    for (const reply of run.answers.values()) {
      const item = card("추가 질문 답변", reply.answer, "sg-invest-reply");
      item.querySelector("h4").after(node("p", reply.prompt, "sg-invest-prompt"));
      evidence.append(item);
    }
    const collected = notebook(run).evidence.length;
    if (collected) evidence.append(card("조사 메모", "수집한 근거 " + collected + "개 · 메모장에서 확인", "sg-invest-draft"));
  }

  function drawComputer() {
    list.replaceChildren();
    for (const page of pages ?? []) {
      const item = button(null, () => openPage(page), "sg-invest-page", busy);
      item.dataset.focusKey = "p-" + page.id;
      item.setAttribute("aria-current", String(!side?.section && selected?.id === page.id));
      item.append(node("strong", page.title), node("small", run.viewedPageIds.includes(page.id) ? "열람 완료" : "미열람"));
      list.append(item);
    }
    if (pages?.length === 0) list.append(node("p", "아직 해금된 페이지가 없습니다.", "sg-invest-muted"));
    if (side) {
      const active = Boolean(side.section);
      nav.querySelector("h3").textContent = active ? "부업 업체 정보" : "조사 자료";
      nav.querySelector(".sg-invest-muted").textContent = active ? "공개 자료 및 해금 업무" : "해금된 자료를 선택하세요.";
      shell.classList.toggle("sg-side-active", active);
      returnToPages.hidden = !active;
      returnToPages.disabled = busy;
      if (active) sidebar.dataset.memoScope = "";
      else delete sidebar.dataset.memoScope;
      side.render(busy, pages ?? []);
      if (active) {
        address.textContent = run.sideJobPosting?.companyName || "부업 업체 정보";
        return;
      }
      if (!sidebar.contains(evidence)) sidebar.replaceChildren(node("h3", "스마트폰 안내와 비교"), evidence);
    }
    const source = selected?.sourceLabel || pages?.find(page => page.id === selected?.id)?.sourceLabel;
    address.textContent = source || (selected ? "출처 정보 미제공" : "조사 자료 열람");
    detail.replaceChildren();
    if (selected) {
      const heading = node("div", null, "sg-invest-heading");
      heading.append(node("h3", selected.title), node("span", pageLabels[selected.pageType], "sg-invest-badge"));
      detail.append(heading, pageContent(selected.body));
      memoSlot.append(memoButton(selected.id, selected.body, "자료", "page", selected.id, source, selected.title));
    } else {
      detail.append(node("h3", "자료 본문"), node("p", "왼쪽 목록에서 조사할 자료를 선택하세요.", "sg-invest-empty"));
    }
    drawEvidence();
  }

  function draw() {
    toList.hidden = !selected || callingApp || Boolean(side?.section);
    toList.disabled = busy;
    memoSlot.replaceChildren();
    detail.dataset.memoSource = computer ? "컴퓨터" : callingApp ? "전화 문의" : "스마트폰";
    detail.dataset.memoRef = (callingApp ? contactId : selected?.id) || "";
    if (computer) drawComputer();
    else {
      detail.classList.toggle("sg-invest-call-body", callingApp);
      drawApps();
      if (callingApp) drawCalls();
      else drawPhone();
    }
    const draftStatus = callingApp ? "조사 메모 · " + notebookStatus(notebook(run)) : "";
    status.replaceChildren(node("span", notice || draftStatus));
    if (retry) status.append(button("다시 시도", retry, "sg-invest-back"));
  }

  draw();
  scene.dom.updateSize();
  if (computer) loadPages();
  else if (callingApp) loadContacts();
  back.focus({ preventScroll: true });
}
