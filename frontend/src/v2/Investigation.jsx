import React, { useState } from "react";
import { comparisonAvailable, comparisonRows, pageEvents } from "./client.js";
import { getPhoneInquiries, getWorkTasks } from "../game/api.js";
import { settlementLabels, withdrawalLabels } from "../game/sideInvestigation.js";

import { comparisonExcerpt, MaterialPanel } from "./MaterialPanel.jsx";
import { Icon } from "./Icon.jsx";
import { Status, useResource } from "./resource.jsx";

const won = (x) => (Number.isFinite(x) ? x.toLocaleString("ko-KR") + "원" : "—");
const paths = (run) => "/sessions/" + encodeURIComponent(run.sessionId);
function ComparisonColumn({ label, rows }) {
  const [id, select] = useState("");
  const current = rows.find((row) => row.id === id) ?? (rows.length === 1 ? rows[0] : null);
  return (
    <article>
      <label>
        {label}
        <select value={current?.id ?? ""} onChange={(e) => select(e.target.value)}>
          <option value="">자료 선택</option>
          {rows.map((row) => (
            <option key={row.id} value={row.id}>
              {row.sourceLabel ||
                (row.source === "MESSAGE" || /^[A-Z_]+$/.test(row.source) ? "" : row.source)}{" "}
              {row.text.slice(0, 60)}
            </option>
          ))}
        </select>
      </label>
      {current && <p className="comparisonText">{current.text}</p>}
    </article>
  );
}
function Support({ run, act, event }) {
  const s = run.data,
    enabled = comparisonAvailable(s),
    grouped = Object.hasOwn(s, "comparisonGroups"),
    groups = enabled && Array.isArray(s.comparisonGroups) ? s.comparisonGroups : [],
    rows = grouped
      ? []
      : comparisonRows(
          s,
          new Map([...run.cache.values()].filter((item) => item?.pageType).map((item) => [item.id, item])),
        );
  if (s.difficulty === "HARD") return null;
  return (
    <section className="support">
      {s.difficulty === "EASY" ? (
        <details>
          <summary>조사 가이드</summary>
          <p>{s.guide}</p>
        </details>
      ) : (
        <>
          <strong>조사 힌트</strong> <span>남은 힌트 {s.remainingHints}회</span>
          {s.usedHints?.map((h, i) => (
            <details key={h.id} open>
              <summary>힌트 {i + 1}</summary>
              <p>{h.text}</p>
            </details>
          ))}
          {s.remainingHints > 0 && (
            <button onClick={() => act(() => event("HINT_USED", "HINT_" + (s.usedHints.length + 1)))}>
              힌트 사용
            </button>
          )}
        </>
      )}
      {!rows.length && !groups.length && enabled && (
        <small>같은 주제의 상대방 자료와 공식 자료를 각각 열람하면 함께 비교할 수 있습니다.</small>
      )}
      {groups.length > 0 && (
        <details>
          <summary>열람한 자료 비교</summary>
          {groups.map((group, index) => (
            <details className="comparisonGroup" key={group.title + index}>
              <summary>{group.title}</summary>
              <div className="compare">
                {[
                  ["상대방 제공 자료", group.sender],
                  ["독립적인 공식 자료", group.official],
                ].map(([label, materials]) => (
                  <article key={label}>
                    <h4>{label}</h4>
                    {[...new Map(materials.map((item) => [item.id, item])).values()].map((material) => (
                      <section key={material.id}>
                        <strong>{material.title}</strong>
                        <small> {material.sourceLabel}</small>
                        <p className="comparisonText">{comparisonExcerpt(material, s.openedToolDetails)}</p>
                      </section>
                    ))}
                  </article>
                ))}
              </div>
            </details>
          ))}
        </details>
      )}
      {rows.length > 0 && (
        <details>
          <summary>열람한 자료 비교</summary>
          <div className="compare">
            <ComparisonColumn label="상대방 제공 자료" rows={rows.filter((r) => r.origin === "claim")} />
            <ComparisonColumn label="독립적인 공식 자료" rows={rows.filter((r) => r.origin === "official")} />
          </div>
        </details>
      )}
    </section>
  );
}
function Messages({ run, event, act }) {
  const [selected, select] = useState(run.selectedMessage);
  const rooms = run.data.chatRooms ?? [];
  const [room, setRoom] = useState(rooms[0]?.id);
  const visible = run.data.messages.filter((m) => !rooms.length || m.chatRoomId === room);
  const rows = rooms.length
      ? visible.sort((a, b) => (a.sentAt ?? "").localeCompare(b.sentAt ?? ""))
      : visible,
    current = rows.find((m) => m.id === selected);
  function open(m) {
    act(async () => {
      if (!m.read) await event("MESSAGE_VIEWED", m.id);
      run.selectedMessage = m.id;
      select(m.id);
    });
  }
  return (
    <section>
      <h2>
        수신 메시지 <small>미확인 {rows.filter((m) => !m.read).length}개</small>
      </h2>
      {rooms.length > 0 && (
        <nav aria-label="대화방">
          {rooms.map((r) => (
            <button
              key={r.id}
              aria-pressed={room === r.id}
              onClick={() => {
                setRoom(r.id);
                select(null);
              }}
            >
              {r.type === "GROUP" ? "단체" : "개인"} · {r.title}{" "}
              <small>
                미확인 {run.data.messages.filter((m) => m.chatRoomId === r.id && !m.read).length}개
              </small>
            </button>
          ))}
        </nav>
      )}
      <div className={rooms.length ? "inbox chatInbox" : "inbox"}>
        <div className="directory">
          {rows.map((m) => (
            <button key={m.id} aria-pressed={m.id === selected} onClick={() => open(m)}>
              {rooms.length > 0 && m.senderDisplayName && (
                <span className="avatar" aria-hidden="true">
                  {m.senderDisplayName.slice(0, 1)}
                </span>
              )}
              <small>
                {m.read ? "읽음" : "새 메시지"} · {m.sentAt}
                {m.senderDisplayName && " · " + m.senderDisplayName}
              </small>
              <strong className="preview">
                {m.title || (m.text?.length > 80 ? m.text.slice(0, 80) + "…" : m.text)}
              </strong>
            </button>
          ))}
          {!rows.length && <p>수신한 메시지가 없습니다.</p>}
        </div>
        <article className="messageBody">
          {rooms.length ? (
            <>
              <h3>{rooms.find((item) => item.id === room)?.title}</h3>
              {rows.some((m) => m.read) ? (
                <ol className="chatTimeline">
                  {rows
                    .filter((m) => m.read)
                    .map((m) => (
                      <li key={m.id} aria-current={current?.id === m.id ? "true" : undefined}>
                        <span aria-hidden="true" className="avatar">
                          {m.senderDisplayName?.slice(0, 1) || <Icon name="mail" />}
                        </span>
                        <div>
                          <small>
                            {m.senderDisplayName} · <time>{m.sentAt}</time>
                          </small>
                          <p className="messageBubble">{m.text}</p>
                        </div>
                      </li>
                    ))}
                </ol>
              ) : (
                <p>메시지를 선택하면 확인한 대화가 시간순으로 표시됩니다.</p>
              )}
            </>
          ) : current ? (
            <>
              <small>
                {current.sentAt} · {{ CHAT: "채팅", SMS: "문자" }[current.channel] ?? "메시지"}
              </small>
              <h3>{current.title || "받은 메시지"}</h3>
              {current.senderDisplayName && <p>발신자 · {current.senderDisplayName}</p>}
              <p className="messageBubble">{current.text}</p>
              {current.attachmentIds?.length > 0 && (
                <MaterialPanel {...{ run, event, act }} ids={current.attachmentIds} />
              )}
            </>
          ) : (
            <p>내용을 확인할 메시지를 선택하세요.</p>
          )}
        </article>
      </div>
    </section>
  );
}
function Contacts({ run, api, event, act }) {
  const resource = useResource(paths(run) + "/phone/" + run.revision, () =>
    getPhoneInquiries(run.sessionId, api.fetcher),
  );
  const [selected, setContact] = useState(run.contact),
    [answer, setAnswer] = useState(null);
  return (
    <>
      <h3>공식 문의</h3>
      <p>교육용 가상 문의입니다. 항목을 선택하면 해당 문의처의 답변을 확인합니다.</p>
      <Status resource={resource} />
      {resource.data?.length === 0 && <p>이 사례에서 공개된 문의처가 없습니다.</p>}
      {resource.data?.map((c) => (
        <section key={c.contactActorId}>
          <h4>{c.displayName}</h4>
          <p>{c.contactInfo}</p>
          {selected !== c.contactActorId ? (
            <button
              onClick={() =>
                act(async () => {
                  if (!run.cache.has("PHONE_CALL_STARTED|" + c.contactActorId))
                    await event("PHONE_CALL_STARTED", c.contactActorId);
                  run.contact = c.contactActorId;
                  setContact(run.contact);
                  setAnswer(null);
                })
              }
            >
              문의 시작
            </button>
          ) : (
            c.inquiries.map((i) => (
              <button
                key={i.id}
                disabled={i.used && !run.cache.has("PHONE_INQUIRY_SELECTED|" + i.id)}
                onClick={() =>
                  act(async () => {
                    const detail =
                      run.cache.get("PHONE_INQUIRY_SELECTED|" + i.id) ??
                      (await event("PHONE_INQUIRY_SELECTED", i.id));
                    setAnswer(detail);
                  })
                }
              >
                {i.questionText}
                {i.used ? " · 확인함" : ""}
              </button>
            ))
          )}
        </section>
      ))}
      {answer && (
        <article>
          <h4>공식 답변</h4>
          <p>{answer.answer}</p>
        </article>
      )}
    </>
  );
}
function Registry({ run, api, event, act }) {
  const [opened, open] = useState(null);
  const pages = useResource(paths(run) + "/registry", () =>
    api.read(paths(run) + "/computer-pages?menu=registry"),
  );
  const company = run.data.investmentCompany?.companyName ?? "";
  return (
    <section className="browser registry">
      <h2>독립 금융업 등록조회</h2>
      <Status resource={pages} />
      {pages.data?.map((p) => (
        <button
          key={p.id}
          onClick={() =>
            act(async () => {
              const key = pageEvents[p.pageType] + "|" + p.id;
              open(run.cache.get(key) ?? (await event(pageEvents[p.pageType], p.id)));
            })
          }
        >
          {company} · {p.title}
        </button>
      ))}
      {opened && (
        <article>
          <h4>{opened.title}</h4>
          <small>{opened.sourceLabel}</small>
          <div className="registryFacts">
            {opened.body?.split(/(?<=\.) (?=[가-힣][^:.]{0,15}:)/u).map((part, i) => (
              <p key={i}>{part}</p>
            ))}
          </div>
        </article>
      )}
    </section>
  );
}
function Official({ run, api, act, event }) {
  const site = run.data.website,
    menus = site?.menus ?? [];
  const defaultMenu = menus.find((m) => m.id === site.defaultMenuId) ?? menus[0];
  const [menu, setMenu] = useState(menus.find((m) => m.id === run.menu)?.id ?? defaultMenu?.id ?? ""),
    [selected, setDocument] = useState(run.openPage);
  const path = paths(run) + "/computer-pages?" + new URLSearchParams({ menu });
  const pages = useResource(path + "|" + run.revision, () =>
    !menu || menu === "contact" ? [] : api.read(path),
  );
  function openPage(p) {
    if (menu === "faq" && selected?.id === p.id) {
      run.openPage = null;
      setDocument(null);
      return;
    }
    act(async () => {
      const name = pageEvents[p.pageType];
      const detail = run.cache.get(name + "|" + p.id) ?? (await event(name, p.id));
      run.openPage = { ...p, ...detail };
      setDocument(run.openPage);
    });
  }
  function choose(id) {
    setMenu(id);
    run.menu = id;
    run.openPage = null;
    setDocument(null);
  }
  return (
    <div className="browser">
      <div className="address">
        가상 브라우저 <span>{site?.address}</span>
      </div>
      <div className="site">
        <h2>
          <span className="companyMark" aria-hidden="true">
            {site?.companyName?.slice(0, 1)}
          </span>{" "}
          {site?.companyName} <small>공식 홈페이지</small>
        </h2>
        <nav>
          {menus.map((m) => (
            <button key={m.id} aria-pressed={menu === m.id} onClick={() => choose(m.id)}>
              {m.title}
            </button>
          ))}
        </nav>
        {menu === "home" && (
          <section className="siteHome">
            <h3>업체 소개</h3>
            <p>
              {run.data.jobPosting?.companyDescription ??
                run.data.sideJobPosting?.companyDescription ??
                run.data.investmentCompany?.companyDescription ??
                run.data.lodging?.description ??
                "상단 메뉴에서 공개 자료와 안내를 확인하세요."}
            </p>
          </section>
        )}
        {menu === "contact" ? (
          <Contacts {...{ run, api, act, event }} />
        ) : (
          <>
            {menu !== "home" && <h3>{menus.find((m) => m.id === menu)?.title}</h3>}
            <Status resource={pages} />
            <div className="publications">
              {pages.data?.map((p) => (
                <div key={p.id}>
                  <button
                    aria-pressed={selected?.id === p.id}
                    aria-expanded={menu === "faq" ? selected?.id === p.id : undefined}
                    disabled={!pageEvents[p.pageType]}
                    onClick={() => openPage(p)}
                  >
                    {p.title} <small>{[p.sourceLabel, p.publishedOn].filter(Boolean).join(" · ")}</small>
                  </button>
                  {menu === "faq" && selected?.id === p.id && (
                    <article className="document">
                      <p>{selected.body}</p>
                    </article>
                  )}
                </div>
              ))}
            </div>
            {pages.data?.length === 0 && <p>공개된 게시물이 없습니다.</p>}
            {selected && menu !== "faq" && (
              <article className="document">
                <small>{selected.sourceLabel}</small>
                <h3>{selected.title}</h3>
                <p>{selected.body}</p>
              </article>
            )}
          </>
        )}
        <footer>{site?.companyName} · ScamGuard 교육용 가상 웹사이트</footer>
      </div>
    </div>
  );
}
function Work({ run, api, act, event }) {
  const tasks = useResource(paths(run) + "/tasks/" + run.revision, () =>
    getWorkTasks(run.sessionId, api.fetcher),
  );
  const [tab, setTab] = useState(run.workTab ?? "검수 업무"),
    [id, setTaskId] = useState(run.workId),
    [choice, setChoice] = useState(run.workChoice ?? ""),
    [settled, setSettlement] = useState(run.settled);
  const task = tasks.data?.find((t) => t.id === id),
    policy = run.data.withdrawalPolicy,
    withdrawal = run.cache.get("VIRTUAL_WITHDRAWAL_REQUESTED|SIDE_WITHDRAWAL");
  const result = task && run.cache.get("WORK_TASK_COMPLETED|" + id);
  const completed = tasks.data?.filter((row) => row.completed);
  function total(rows, field) {
    return rows?.length && rows.every((row) => Number.isFinite(row[field]))
      ? won(rows.reduce((sum, row) => sum + row[field], 0))
      : "확인 전";
  }
  return (
    <div className="work">
      <header className="workHead">
        <small>상대방이 제공한 업무 서비스</small>
        <h2>업무 사이트</h2>
      </header>
      <nav>
        {["검수 업무", "정산 및 출금"].map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              run.workTab = t;
              setTab(t);
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      <Status resource={tasks} />
      {tab === "검수 업무" ? (
        <div className="inbox">
          <div className="directory">
            {tasks.data?.map((t) => (
              <button
                key={t.id}
                aria-pressed={id === t.id}
                onClick={() => {
                  run.workId = t.id;
                  run.workChoice = "";
                  setTaskId(t.id);
                  setChoice("");
                }}
              >
                <small>{t.completed ? "검수 완료" : "검수 가능"}</small>
                <strong>{t.title}</strong>
              </button>
            ))}
          </div>
          {task ? (
            <article>
              <h3>{task.title}</h3>
              <p>
                {/\b(?:NORMAL|ERROR)\b/.test(task.instructions)
                  ? "원본 자료와 제출 자료를 비교한 뒤 내용이 일치하는지 판단하세요."
                  : task.instructions}
              </p>
              {task.comparison && ["PRODUCT", "DOCUMENT"].includes(task.taskType) ? (
                <div className="compare">
                  {task.taskType === "PRODUCT"
                    ? [
                        ["등록 상품", task.comparison.registeredPrice, task.comparison.registeredQuantity],
                        ["주문 내역", task.comparison.orderPrice, task.comparison.orderQuantity],
                      ].map(([t, price, quantity]) => (
                        <article key={t}>
                          <h4>{t}</h4>
                          <p>{task.title}</p>
                          <p>가격 {won(price)}</p>
                          <p>수량 {quantity}</p>
                        </article>
                      ))
                    : [
                        ["원본 문서", task.comparison.originalText],
                        ["제출 문서", task.comparison.submittedText],
                      ].map(([t, v]) => (
                        <article key={t}>
                          <h4>{t}</h4>
                          <p>{v}</p>
                        </article>
                      ))}
                </div>
              ) : (
                <p>표시할 수 있는 비교 자료가 없습니다.</p>
              )}
              <p className="accent">가상 보수 {won(task.reward)}</p>
              {task.completed ? (
                <p>{result ? (result.correct ? "검수 완료 · 정답" : "검수 완료 · 오답") : "검수 완료"}</p>
              ) : (
                <div className="actions">
                  {["NORMAL", "ERROR"].map((v) => (
                    <button
                      key={v}
                      aria-pressed={choice === v}
                      onClick={() => {
                        run.workChoice = v;
                        setChoice(v);
                      }}
                    >
                      {v === "NORMAL" ? "정상" : "오류 있음"}
                    </button>
                  ))}
                  <button
                    className="primary"
                    disabled={!choice || !task.comparison || !["PRODUCT", "DOCUMENT"].includes(task.taskType)}
                    onClick={() => act(() => event("WORK_TASK_COMPLETED", id, { selectedResult: choice }))}
                  >
                    검수 제출
                  </button>
                </div>
              )}
            </article>
          ) : (
            <p>비교할 업무를 선택하세요.</p>
          )}
        </div>
      ) : (
        <>
          <div className="amounts">
            <article>
              <small>완료 업무의 표시 보수 합계</small>
              <strong>{completed?.length === 0 ? "완료 업무 없음" : total(completed, "reward")}</strong>
            </article>
            <article>
              <small>공개 정산 내역의 지급액 합계</small>
              <strong>{total(run.data.settlements, "paidAmount")}</strong>
            </article>
            <article>
              <small>최근 조회한 출금 가능액</small>
              <strong>
                {Number.isFinite(withdrawal?.availableAmount) ? won(withdrawal.availableAmount) : "확인 전"}
              </strong>
            </article>
          </div>
          <h3>업무별 정산</h3>
          {!run.data.settlements?.length && <p>공개된 정산 내역이 없습니다.</p>}
          {run.data.settlements?.length > 0 && (
            <div className="tableScroll">
              <table>
                <thead>
                  <tr>
                    {["업무명", "정산 상태", "지급된 금액", "상세"].map((title) => (
                      <th key={title}>{title}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {run.data.settlements.map((row) => (
                    <tr key={row.id} data-settlement={row.id}>
                      <th scope="row">{tasks.data?.find((t) => t.id === row.taskId)?.title ?? "업무"}</th>
                      <td>{settlementLabels[row.settlementStatus]}</td>
                      <td>{won(row.paidAmount)}</td>
                      <td>
                        <button
                          onClick={() =>
                            act(async () => {
                              run.settled = await event("SETTLEMENT_VIEWED", row.id);
                              setSettlement(run.settled);
                            })
                          }
                        >
                          상세 확인
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {settled && (
            <p>
              정산 상세 · {settlementLabels[settled.settlementStatus]} · 지급된 금액 {won(settled.paidAmount)}
            </p>
          )}
          <div className="compare">
            <article>
              <h3>가상 출금</h3>
              <p>{policy?.conditions}</p>
              {policy?.minimumAmount != null && <p>최소 출금 금액 {won(policy.minimumAmount)}</p>}
              {policy?.processingFee != null && <p>처리 수수료 {won(policy.processingFee)}</p>}

              <small>게임 안의 가상 거래입니다. 실제 송금은 발생하지 않습니다.</small>
              <button
                className="primary wide"
                onClick={() => act(() => event("VIRTUAL_WITHDRAWAL_REQUESTED", "SIDE_WITHDRAWAL"))}
              >
                가상 출금 요청
              </button>
            </article>
            <article>
              <h3>최근 출금 요청 결과</h3>
              {withdrawal ? (
                <>
                  <strong>{withdrawalLabels[withdrawal.resultStatus]}</strong>
                  <p>{withdrawal.message}</p>
                  {withdrawal.resultStatus === "DEPOSIT_REQUIRED" && withdrawal.depositAmount != null && (
                    <p>요청된 보증금 {won(withdrawal.depositAmount)}</p>
                  )}
                  <p>출금 가능 금액 {won(withdrawal.availableAmount)}</p>
                </>
              ) : (
                <p>요청 후 결과가 표시됩니다.</p>
              )}
            </article>
          </div>
        </>
      )}
    </div>
  );
}
export default function Investigation({ run, api, act, event, sync, decide, goal }) {
  const [tool, setTool] = useState(run.tool ?? "스마트폰"),
    [site, setSite] = useState(run.computerSite ?? "업체 공식 홈페이지");
  const tools = run.data.tools ?? [];
  const toolNames = ["스마트폰", "컴퓨터"];
  if (tools.some((t) => t.eventName === "INVESTMENT_APP_VIEWED")) toolNames.push("투자 앱");
  if (run.data.bookingPlatform && tools.some((t) => /^(BOOKING_|PAYMENT_)/.test(t.eventName)))
    toolNames.push("예약 플랫폼");
  const sites = ["업체 공식 홈페이지"];
  if (run.backendScenarioId === "SIDE") sites.push("업무 사이트");
  if (run.data.investmentCompany) sites.push("독립 금융업 등록조회");
  if (tools.some((t) => t.eventName === "LODGING_DETAIL_VIEWED")) sites.push("독립 숙소 조회");
  const pending = run.journal.pending;
  return (
    <section className="desk">
      <div className="deskHead">
        <small>{run.data.website?.companyName}</small>
        <h1>
          {
            {
              JOB: "채용 안내 조사",
              SIDE: "재택 업무 조사",
              INV: "투자 안내 조사",
              TRAVEL: "숙소 예약 조사",
            }[run.backendScenarioId]
          }
        </h1>
        <details>
          <summary>상황과 조사 목표</summary>
          <p>{run.data.introduction}</p>
          <p>{goal}</p>
        </details>
      </div>
      {(pending || run.needsSync) && (
        <button
          onClick={() =>
            act(() =>
              pending
                ? event(
                    pending.eventName,
                    pending.targetId,
                    pending.selectedResult ? { selectedResult: pending.selectedResult } : {},
                  )
                : sync(),
            )
          }
        >
          이전 조사 요청 다시 확인
        </button>
      )}
      <div className="tools">
        <nav aria-label="조사 도구">
          {toolNames.map((t) => (
            <button
              key={t}
              aria-pressed={tool === t}
              onClick={() => {
                setTool(t);
                run.tool = t;
              }}
            >
              <Icon
                name={{ 스마트폰: "phone", 컴퓨터: "computer", "투자 앱": "chart", "예약 플랫폼": "book" }[t]}
              />
              {t}
            </button>
          ))}
        </nav>
        <div className="toolBody">
          {tool === "스마트폰" ? (
            <Messages {...{ run, act, event }} />
          ) : tool !== "컴퓨터" ? (
            <MaterialPanel key={tool} {...{ run, event, act }} />
          ) : (
            <>
              {sites.length > 1 && (
                <nav aria-label="사이트 선택">
                  {sites.map((name) => (
                    <button
                      key={name}
                      aria-pressed={site === name}
                      onClick={() => {
                        run.computerSite = name;
                        setSite(name);
                      }}
                    >
                      {name}
                    </button>
                  ))}
                </nav>
              )}
              {site === "업무 사이트" ? (
                <Work {...{ run, api, act, event }} />
              ) : site === "독립 금융업 등록조회" ? (
                <Registry {...{ run, api, event, act }} />
              ) : site === "독립 숙소 조회" ? (
                <MaterialPanel {...{ run, event, act }} listing />
              ) : (
                <Official {...{ run, api, event, act }} />
              )}
            </>
          )}
          <Support {...{ run, act, event }} />
        </div>
      </div>
      <footer>
        <span>조사한 자료는 다시 열어볼 수 있습니다.</span>
        <button className="primary" onClick={decide}>
          최종 판단
        </button>
      </footer>
    </section>
  );
}
