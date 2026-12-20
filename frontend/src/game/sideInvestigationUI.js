import { getWorkTasks } from "./api.js";
import { investigate, submitWorkTask } from "./investigation.js";
import { node, button, card } from "./investigationElements.js";
import { pendingReview, settlementLabels, validSettlement, withdrawalLabels } from "./sideInvestigation.js";
import "./sideInvestigation.css";

const won = value => value.toLocaleString("ko-KR") + "원";
const choiceLabels = { NORMAL: "정상", ERROR: "오류" };

function icon(mark) {
  const el = node("span", mark, "sg-side-symbol");
  el.setAttribute("aria-hidden", "true");
  return el;
}

function badge(label, tone, mark) {
  const el = node("span", null, "sg-side-badge " + tone);
  if (mark) el.append(icon(mark));
  el.append(label);
  return el;
}

const settlementStyles = {
  PENDING: ["warning", "◷"], AVAILABLE: ["complete", "✓"], PAID: ["paid", "✓✓"], BLOCKED: ["blocked", "⊘"],
};

function menuIcon(type) {
  const paths = {
    posting: "M3 9h4l12-5v16L7 15H3z M6 15l2 6h3l-2-5",
    website: "M3 4h18v13H3z M12 17v4 M8 21h8",
    tasks: "M3 7h18v14H3z M8 7V4h8v3 M3 12h18 M10 12v3h4v-3",
    settlements: "M3 5h18v14H3z M3 9h18 M6 15h5",
    page: "M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h6",
  };
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", paths[type]);
  svg.append(path);
  return svg;
}

function comparison(task) {
  const c = task.comparison;
  if (task.taskType === "DOCUMENT") return [["원본 문서", c.originalText], ["제출 문서", c.submittedText]];
  return [
    ["등록 상품 정보", task.title + "\n등록 가격  " + won(c.registeredPrice) + "\n등록 수량  " + c.registeredQuantity],
    ["주문 내역", task.title + "\n주문 가격  " + won(c.orderPrice) + "\n주문 수량  " + c.orderQuantity],
  ];
}

export function sideComputerPanel({ run, list, detail, sidebar, memoSlot, perform, draw, memoButton, resetView }) {
  let section = null;
  let tasks = null;
  let settlementId = null;
  let submitting = null;
  let showGuide = false;
  const columns = detail.parentElement;
  const toolbar = node("header", null, "sg-side-toolbar");
  const extra = node("section", null, "sg-side-panel");
  const directory = node("div", null, "sg-side-directory");
  extra.dataset.memoScope = "";
  detail.before(toolbar, extra);
  const isDone = task => task.completed || run.taskResults.has(task.id);

  function loadTasks() {
    return perform(async () => {
      tasks = await getWorkTasks(run.sessionId);
      if (!tasks.some(task => task.id === run.activeWorkTaskId)) run.activeWorkTaskId = tasks[0]?.id;
    }, "업무 목록을 불러오는 중…");
  }

  function navigate(next) {
    resetView();
    section = next;
    showGuide = false;
    list.scrollTop = 0;
    directory.scrollTop = extra.scrollTop = 0;
    settlementId = null;
    tasks = null;
    if (next) loadTasks();
  }

  function judgmentButton(task, value, busy, disabled) {
    const control = button(choiceLabels[value], () => {
      run.reviewChoices.set(task.id, value);
      draw();
      detail.querySelector(`[data-choice="${value}"]`)?.focus({ preventScroll: true });
    }, "sg-side-choice", busy || disabled);
    control.dataset.choice = value;
    const current = run.taskResults.get(task.id)?.selectedResult ?? pendingReview(run, task.id) ?? run.reviewChoices.get(task.id);
    control.setAttribute("aria-pressed", String(current === value));
    return control;
  }

  function drawTasks(busy) {
    extra.append(node("h3", "업무 목록"), directory);
    directory.replaceChildren();
    for (const task of tasks ?? []) {
      const item = button(null, () => {
        resetView();
        run.activeWorkTaskId = task.id;
        draw();
      }, "sg-side-task", busy);
      item.setAttribute("aria-current", String(run.activeWorkTaskId === task.id));
      const line = node("span", null, "sg-side-task-line");
      const done = isDone(task);
      const supported = ["PRODUCT", "DOCUMENT"].includes(task.taskType);
      line.append(node("strong", task.taskNumber), badge(done ? "완료" : supported ? "검수 가능" : "미지원", done ? "complete" : "warning", done ? "✓" : ""));
      item.append(line, node("span", task.title));
      directory.append(item);
    }
    extra.append(button("업무 목록 새로고침", loadTasks, "sg-invest-refresh", busy));
    const task = tasks?.find(row => row.id === run.activeWorkTaskId);
    detail.dataset.memoRef = sidebar.dataset.memoRef = task?.id || "";
    sidebar.append(node("h3", "업무 정보"));
    if (!task) {
      detail.append(node("h3", "업무 사이트"));
      if (tasks) detail.append(node("p", "현재 해금된 업무가 없습니다.", "sg-invest-empty"));
      return;
    }
    const done = isDone(task);
    const pending = pendingReview(run, task.id);
    const choice = pending ?? run.reviewChoices.get(task.id);
    const supported = ["PRODUCT", "DOCUMENT"].includes(task.taskType);
    const state = submitting === task.id ? "제출 중" : pending ? "제출 확인 필요" : done ? "검수 완료" : supported ? "검수 가능" : "지원하지 않는 유형";
    const reward = node("div", null, "sg-side-info-line");
    reward.append(node("span", "업무 보수"), node("strong", won(task.reward), "sg-side-amount"));
    const progress = node("div", null, "sg-side-info-line");
    progress.append(node("span", "검수 상태"), badge(state, done ? "complete" : "neutral", done ? "✓" : ""));
    sidebar.append(reward, node("small", "게임 내 가상 보수", "sg-side-virtual"), progress, card("업무 안내", task.instructions));
    const typeLabel = { PRODUCT: "상품 정보 검수", DOCUMENT: "문서 내용 검수" }[task.taskType];
    detail.append(node("h3", showGuide ? "업무 안내" : typeLabel ?? "업무 검수"),
      node("h4", task.title, "sg-side-title"), node("small", task.taskNumber, "sg-side-id"),
      node("p", task.instructions, "sg-invest-muted"));
    if (showGuide) return;
    if (!supported) {
      detail.append(node("p", "현재 지원하지 않는 업무 유형입니다.", "sg-invest-empty"));
      return;
    }
    const pairs = comparison(task);
    const grid = node("div", null, "sg-side-compare");
    for (const [index, [label, body]] of pairs.entries()) {
      const panel = node("section", null, "sg-side-comparison");
      panel.append(node("h4", label));
      if (task.taskType === "DOCUMENT") {
        const prose = node("p", body, "sg-invest-prose");
        prose.tabIndex = 0;
        prose.setAttribute("role", "region");
        prose.setAttribute("aria-label", label);
        panel.append(prose);
      } else {
        const c = task.comparison;
        const fields = node("dl");
        for (const [key, value] of [["상품명", task.title], ["가격", won(index ? c.orderPrice : c.registeredPrice)],
          ["수량", (index ? c.orderQuantity : c.registeredQuantity) + "개"]]) {
          const row = node("div");
          row.append(node("dt", key), node("dd", value));
          fields.append(row);
        }
        panel.append(fields);
      }
      grid.append(panel);
    }
    detail.append(grid);
    const controls = node("div", null, "sg-side-controls");
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", "검수 판단");
    controls.append(judgmentButton(task, "NORMAL", busy, done || !!pending), judgmentButton(task, "ERROR", busy, done || !!pending));
    const submit = button(pending ? "같은 검수 다시 확인" : "검수 제출", () => {
      perform(async () => {
        submitting = task.id;
        draw();
        try { await submitWorkTask(run, task, choice); }
        finally { submitting = null; }
      }, "검수를 제출하는 중…", loadTasks);
    }, "sg-invest-primary", busy || !choice || (done && !pending));
    controls.append(submit);
    detail.append(node("p", "검수 결과를 선택하세요.", "sg-side-prompt"), controls);
    const result = run.taskResults.get(task.id);
    if (result) {
      const text = "제출한 판단 · " + choiceLabels[result.selectedResult] + "\n서버 확인 · " + (result.correct ? "정답" : "오답");
      const receipt = card("검수 결과", text);
      receipt.append(memoButton(task.id, task.title + "\n" + text, "검수 결과", "review", task.id, "업무 사이트", task.title));
      detail.append(receipt);
    }
    const record = [task.taskNumber + " · " + task.title, ...pairs.map(pair => pair.join("\n")), "업무 보수 " + won(task.reward)];
    memoSlot.append(memoButton(task.id, record.join("\n\n"), "비교 자료", task.taskType === "PRODUCT" ? "product" : "document", task.id, "업무 사이트", task.title));
  }

  function currentSettlementDetail(row) {
    if (!row) return null;
    const saved = run.settlementDetails.get(row.id)?.detail;
    return saved && saved.taskId === row.taskId && saved.settlementStatus === row.settlementStatus &&
      saved.paidAmount === row.paidAmount ? saved : null;
  }

  function viewSettlement(row) {
    resetView();
    settlementId = row.id;
    if (currentSettlementDetail(row)) {
      draw();
      return;
    }
    perform(() => investigate(run, "SETTLEMENT_VIEWED", row.id), "정산 상세를 확인하는 중…");
  }

  function drawSettlements(busy) {
    // Only join server-published tasks. Settlement rows can already exist for locked tasks.
    const visible = new Map((tasks ?? []).map(task => [task.id, task]));
    const rows = run.settlements.filter(row => validSettlement(row) && visible.has(row.taskId));
    const saved = currentSettlementDetail(rows.find(row => row.id === settlementId));
    detail.dataset.memoRef = "";
    sidebar.dataset.memoRef = run.lastWithdrawal ? "withdrawal:" + run.lastWithdrawal.sequenceNo : "";
    extra.dataset.memoSource = "정산 및 출금 정보";
    detail.append(node("h3", showGuide ? "업무 조건" : "업무별 정산 내역"));
    if (showGuide) {
      detail.append(node("p", run.sideJobPosting?.rewardPolicy || "공개된 업무 조건이 없습니다.", "sg-invest-prose"));
    } else {
      drawLedger(busy, visible, rows, saved);
    }
    extra.append(node("h3", "정산 및 출금 정보"));
    const last = run.lastWithdrawal;
    const balances = node("div", null, "sg-side-balances");
    const payment = card("선택 업무 지급액", saved ? won(saved.paidAmount) : "상세 확인 전", "sg-side-balance");
    if (saved) payment.append(node("small", visible.get(saved.taskId).taskNumber));
    balances.append(payment, card("출금 가능 금액", last ? won(last.detail.availableAmount) : "미확인", "sg-side-balance"));
    balances.lastElementChild.append(node("small", "마지막 요청 기준"));
    extra.append(balances);
    if (run.withdrawalPolicy?.conditions) extra.append(card("출금 조건", run.withdrawalPolicy.conditions));
    extra.append(button("가상 출금 요청", () => perform(() => investigate(run, "VIRTUAL_WITHDRAWAL_REQUESTED", "SIDE_WITHDRAWAL"),
      "가상 출금 결과를 확인하는 중…"), "sg-invest-primary sg-side-withdraw", busy),
      node("p", "게임 내 가상 거래 · 실제 송금 없음", "sg-side-disclaimer"));
    sidebar.append(node("h3", "출금 요청 결과"));
    if (!last) {
      sidebar.append(node("p", "아직 요청한 내역이 없습니다.", "sg-invest-muted"));
      return;
    }
    const result = last.detail;
    const label = withdrawalLabels[result.resultStatus];
    const [tone, mark] = { AVAILABLE: ["complete", "✓"], MINIMUM_NOT_MET: ["warning", "!"], DEPOSIT_REQUIRED: ["blocked", "!"] }[result.resultStatus];
    const output = node("section", null, "sg-side-outcome " + tone);
    output.append(icon(mark), node("h4", label), node("p", result.message, "sg-invest-prose"),
      memoButton(last.sequenceNo, [label, "출금 가능 금액 " + won(result.availableAmount), result.message].join("\n"), "출금 결과", "withdrawal", result.id, "가상 출금", label));
    sidebar.append(output);
  }

  function drawLedger(busy, visible, rows, saved) {
    if (tasks && !rows.length) detail.append(node("p", "공개된 업무의 정산 내역이 없습니다.", "sg-invest-empty"));
    if (rows.length) {
      const table = node("table", null, "sg-side-table");
      const head = table.createTHead().insertRow();
      for (const label of ["업무 번호", "업무 제목", "업무 보수", "정산 상태", "상세"]) head.append(node("th", label));
      const body = table.createTBody();
      for (const row of rows) {
        const task = visible.get(row.taskId);
        const tr = body.insertRow();
        tr.insertCell().textContent = task.taskNumber;
        tr.insertCell().textContent = task.title;
        tr.insertCell().textContent = won(task.reward);
        const status = row.settlementStatus;
        tr.insertCell().append(badge(settlementLabels[status], ...settlementStyles[status]));
        const view = button("상세 확인", () => viewSettlement(row), "sg-side-secondary", busy);
        view.setAttribute("aria-label", task.taskNumber + " 정산 상세 확인");
        tr.insertCell().append(view);
      }
      const scroll = node("div", null, "sg-side-ledger");
      scroll.append(table);
      detail.append(scroll);
    }
    if (saved) {
      const task = visible.get(saved.taskId);
      const text = [task.taskNumber + " · " + task.title, "업무 보수 " + won(task.reward),
        settlementLabels[saved.settlementStatus] + " · 지급액 " + won(saved.paidAmount)].join("\n");
      const receipt = card("열람한 정산 상세", text);
      receipt.dataset.memoRef = saved.id;
      receipt.append(memoButton(JSON.stringify([saved.id, saved.settlementStatus, saved.paidAmount]), text, "정산 내역", "settlement", saved.id, "정산 내역", task.title));
      detail.append(receipt);
    }
  }

  function drawMenu(busy, pages) {
    // Keep each original page button and its server event target, including additional public pages.
    const buttons = [...list.querySelectorAll(".sg-invest-page")];
    for (const [type, label, match] of [["posting", "부업 공고", /공고|모집 게시물/], ["website", "업체 홈페이지", /홈페이지/]]) {
      const index = pages.findIndex((page, i) => !buttons[i].classList.contains("sg-side-menu") && match.test(page.sourceLabel));
      const item = buttons[index] ?? button(null, () => {}, "", true);
      const caption = node("span", null, "sg-side-caption");
      caption.append(node("strong", label));
      if (buttons[index]) {
        caption.append(node("small", pages[index].title));
        const read = item.querySelector("small");
        if (read) caption.append(read);
      }
      item.replaceChildren(menuIcon(type), caption);
      item.classList.add("sg-side-menu");
      list.append(item);
    }
    for (const [key, label] of [["tasks", "업무 사이트"], ["settlements", "정산 내역 및 업무 조건"]]) {
      const item = button(null, () => navigate(key), "sg-side-menu", busy);
      item.dataset.focusKey = "side-" + key;
      item.append(menuIcon(key), node("strong", label));
      item.setAttribute("aria-current", String(section === key));
      list.append(item);
    }
    for (const item of buttons.filter(item => !item.classList.contains("sg-side-menu"))) {
      const caption = node("span", null, "sg-side-caption");
      caption.append(...item.children);
      item.replaceChildren(menuIcon("page"), caption);
      item.classList.add("sg-side-menu");
      list.append(item);
    }
  }

  function render(busy, pages) {
    drawMenu(busy, pages);
    columns.dataset.sideView = section || "pages";
    toolbar.hidden = extra.hidden = !section;
    if (!section) return;
    const work = section === "tasks";
    const labels = work ? ["업무 검수", "업무 안내"] : ["정산 내역", "업무 조건"];
    toolbar.replaceChildren(node("h3", work ? "업무 사이트" : "정산 내역 / 업무 조건"));
    const switches = node("div", null, "sg-side-switches");
    labels.forEach((label, index) => {
      const switcher = button(label, () => {
        showGuide = index === 1;
        resetView();
        draw();
        toolbar.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      }, "sg-side-switch", busy);
      switcher.setAttribute("aria-pressed", String(showGuide === (index === 1)));
      switches.append(switcher);
    });
    toolbar.append(switches);
    const directoryTop = directory.scrollTop;
    extra.replaceChildren();
    extra.setAttribute("aria-label", work ? "업무 목록" : "정산 및 출금 정보");
    detail.replaceChildren();
    sidebar.replaceChildren();
    if (work) drawTasks(busy);
    else drawSettlements(busy);
    directory.scrollTop = directoryTop;
  }
  return { get section() { return section; }, navigate, render };
}
