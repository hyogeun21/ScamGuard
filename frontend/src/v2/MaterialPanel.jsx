import React, { useState } from "react";

const labels = {
  appName: "앱",
  operatorName: "운영사",
  serviceDescription: "서비스",
  principalAmount: "표시 원금",
  displayedBalance: "표시 평가액",
  displayedProfit: "표시 손익",
  displayedReturnRate: "표시 수익률",
  displayedWithdrawableAmount: "표시 출금 가능액",
  transactionType: "거래 종류",
  occurredAt: "거래 시각",
  productName: "상품",
  amount: "금액",
  status: "처리 상태",
  minimumAmount: "최소 금액",
  feeAmount: "수수료",
  processingTime: "처리 기간",
  conditions: "조건",
  resultStatus: "조회 상태",
  resultMessage: "조회 결과",
  availableAmount: "가능 금액",
  additionalPaymentAmount: "추가 납부 요구액",
  sourceLabel: "출처",
  body: "본문",
  lodgingName: "숙소",
  lodgingType: "숙소 유형",
  address: "주소",
  officialContact: "공식 연락처",
  officialWebsite: "공식 홈페이지",
  bookingChannels: "예약 경로",
  updatedAt: "기준일",
  bookingNumber: "예약 번호",
  roomName: "객실",
  checkInDate: "입실",
  checkOutDate: "퇴실",
  guestCount: "숙박 인원",
  bookingChannel: "접수 경로",
  bookingStatus: "예약 상태",
  roomAmount: "객실 금액",
  additionalAmount: "추가 금액",
  totalAmount: "총 금액",
  paidAmount: "결제액",
  remainingAmount: "잔금",
  refundedAmount: "환불액",
  paymentStatus: "결제 상태",
  paymentMethod: "결제 방식",
  paymentChannel: "결제 경로",
  paymentDeadline: "결제 기한",
  reservationConditions: "예약 조건",
  paymentConditions: "결제 조건",
  changeConditions: "변경 조건",
  cancellationConditions: "취소 조건",
  refundConditions: "환불 조건",
};
const statuses = {
  FOUND: "조회됨",
  NOT_FOUND: "예약 기록 없음",
  PENDING: "대기 중",
  AVAILABLE: "가능",
  RESTRICTED: "제한",
  ADDITIONAL_PAYMENT_REQUIRED: "추가 납부 요구",
  CONFIRMED: "예약 확정",
  CANCELLED: "취소",
  PAID: "결제 완료",
  UNPAID: "미결제",
  REFUND_PENDING: "환불 대기",
  SETTLEMENT_PENDING: "정산 대기",
  REFUNDED: "환불 완료",
  PARTIALLY_PAID: "일부 결제",
  COMPLETED: "완료",
  DEPOSIT: "입금",
  BUY: "매수",
  SELL: "매도",
};
function display(key, v) {
  if (v == null) return "해당 없음";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "number")
    return (
      v.toLocaleString("ko-KR") + (key === "displayedReturnRate" ? "%" : key === "guestCount" ? "명" : "원")
    );
  return statuses[v] ?? v;
}
const sections = {
  INVESTMENT_APP_VIEWED: "자산 현황",
  INVESTMENT_TRANSACTION_VIEWED: "거래 내역",
  INVESTMENT_POLICY_VIEWED: "출금 정책",
  VIRTUAL_WITHDRAWAL_REQUESTED: "가상 출금",
  BOOKING_DETAIL_VIEWED: "예약 현황",
  PAYMENT_DETAIL_VIEWED: "결제 내역",
  BOOKING_POLICY_VIEWED: "예약 및 환불 정책",
  BOOKING_VERIFICATION_REQUESTED: "예약 확인",
};

// Some comparison excerpts are flattened tool records. Render their public fields with the same labels as the detail.
export function comparisonExcerpt(material, details) {
  const record = details?.[material.id];
  if (record && !record.body && !record.conditions && !record.resultMessage) {
    const entries = Object.entries(labels).filter(([key]) => record[key] != null && key !== "sourceLabel");
    if (entries.length)
      return entries.map(([key, label]) => label + " · " + display(key, record[key])).join("\n");
  }
  return (material.text ?? "")
    .split(" · ")
    .filter((part) => !/^(?:INV|TRAVEL|JOB|SIDE)_[A-Z_]+_\d+$/.test(part.trim()))
    .map((part) => statuses[part] ?? part)
    .join(" · ");
}
function BalanceHistory({ rows }) {
  const history = rows
    .filter((row) => Number.isFinite(row.balance) && row.recordedAt)
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  if (!history.length) return null;
  const max = Math.max(...history.map((row) => row.balance));
  const min = Math.min(...history.map((row) => row.balance));
  const points = history.map((row, i) => ({
    x: 10 + (480 * i) / Math.max(1, history.length - 1),
    y: min === max ? 52 : 92 - (80 * (row.balance - min)) / (max - min),
  }));
  return (
    <figure className="assetHistory">
      <figcaption>날짜별 표시 평가액</figcaption>
      <svg viewBox="0 0 500 105" role="img" aria-label="앱에 표시된 평가액의 변화">
        <path d="M10 92H490 M10 52H490 M10 12H490" />
        {points.length > 1 && <polyline points={points.map((p) => p.x + "," + p.y).join(" ")} />}
        {points.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r="4">
            <title>
              {history[i].recordedAt} · {display("amount", history[i].balance)}
            </title>
          </circle>
        ))}
      </svg>
      <div className="chartDates">
        <time>{history[0].recordedAt.slice(0, 10)}</time>
        {history.length > 1 && <time>{history.at(-1).recordedAt.slice(0, 10)}</time>}
      </div>
      <details>
        <summary>날짜별 금액 보기</summary>
        {history.map((row) => (
          <p key={row.recordedAt}>
            {row.recordedAt.slice(0, 10)} · {display("amount", row.balance)}
          </p>
        ))}
      </details>
    </figure>
  );
}
export function MaterialPanel({ run, event, act, ids, listing = false }) {
  const [section, setSection] = useState(null);
  const [selected, select] = useState(null);
  const tools = (run.data.tools ?? []).filter((tool) =>
    ids
      ? tool.eventName === "ATTACHMENT_VIEWED" && ids.includes(tool.targetId)
      : listing
        ? tool.eventName === "LODGING_DETAIL_VIEWED"
        : Object.hasOwn(sections, tool.eventName),
  );
  if (!tools.length) return null;
  const dedicated = !ids && !listing;
  const platform = run.data.bookingPlatform;
  const groups = dedicated
    ? Object.keys(sections).filter((name) =>
        platform ? /^(BOOKING_|PAYMENT_)/.test(name) : /^(INVESTMENT_|VIRTUAL_)/.test(name),
      )
    : [...new Set(tools.map((tool) => tool.eventName))];
  const active = groups.includes(section) ? section : groups[0];
  const choices = dedicated ? tools.filter((t) => t.eventName === active) : tools;
  const opened = run.data.openedToolDetails ?? {};
  const current =
    choices.find((t) => t.targetId === selected) ??
    (choices.length === 1 && opened[choices[0].targetId] ? choices[0] : null);
  const detail = current && opened[current.targetId];
  const title = listing
    ? "독립 숙소 조회"
    : ids
      ? "수신 첨부 문서"
      : (platform?.platformName ??
        tools.find((t) => t.eventName === "INVESTMENT_APP_VIEWED")?.title ??
        "투자 앱");
  const fields = detail
    ? Object.entries(labels).filter(
        ([key]) => detail[key] != null && !["sourceLabel", "body", "resultMessage", "appName"].includes(key),
      )
    : [];
  return (
    <section className={"material " + (ids ? "attachment" : "")}>
      <header>
        {dedicated && <small>{platform ? "예약 플랫폼" : "투자 앱"} · 교육용 가상 조회</small>}
        <h2>{title}</h2>
        {dedicated && platform && (
          <p>{[platform.operatorName, platform.description].filter(Boolean).join(" · ")}</p>
        )}
      </header>
      {dedicated && (
        <nav aria-label="서비스 메뉴">
          {groups.map((key) => (
            <button
              key={key}
              aria-pressed={active === key}
              onClick={() => {
                setSection(key);
                select(null);
              }}
            >
              {sections[key]}
            </button>
          ))}
        </nav>
      )}
      <div className="materialChoices">
        {choices.map((tool) => (
          <button
            key={tool.targetId}
            aria-pressed={current?.targetId === tool.targetId}
            onClick={() =>
              act(async () => {
                if (!opened[tool.targetId]) await event(tool.eventName, tool.targetId);
                select(tool.targetId);
              })
            }
          >
            {listing ? (run.data.lodging?.lodgingName ?? tool.title) : tool.title}
          </button>
        ))}
      </div>
      {detail ? (
        <article className="materialDetail">
          <header>
            {detail.sourceLabel && <small>{detail.sourceLabel}</small>}
            <h3>{detail.title ?? current.title}</h3>
          </header>
          {detail.body && <p>{detail.body}</p>}
          {detail.resultMessage && <p className="resultMessage">{detail.resultMessage}</p>}
          <dl className="materialFacts">
            {fields.map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{display(key, detail[key])}</dd>
              </div>
            ))}
            {detail.fields?.map((f, i) => (
              <div key={i}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
          {detail.balanceHistory?.length > 0 && <BalanceHistory rows={detail.balanceHistory} />}
        </article>
      ) : (
        dedicated && (
          <p className="materialHint">
            {!choices.length
              ? "현재 공개된 자료가 없습니다."
              : active.endsWith("_REQUESTED")
                ? "버튼을 눌러 가상 조회를 요청하면 결과를 확인할 수 있습니다."
                : "열람할 자료를 선택하세요."}
          </p>
        )
      )}
    </section>
  );
}
