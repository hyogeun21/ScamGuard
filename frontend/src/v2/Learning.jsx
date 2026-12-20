import React, { useEffect, useRef, useState } from "react";
import { checkLabel as commonCheckLabel, scoreFields, sourceLabel } from "../game/result.js";
import { judgments, responses } from "./decision.js";
import { levels, materialOrigin, scenarios } from "./client.js";
import { Status, useResource } from "./resource.jsx";

const toolLabels = {
  INVESTMENT_APP_VIEWED: "투자 앱 열람",
  INVESTMENT_TRANSACTION_VIEWED: "거래 기록 확인",
  INVESTMENT_POLICY_VIEWED: "앱 출금 정책 확인",
  ATTACHMENT_VIEWED: "수신 첨부 열람",
  LODGING_DETAIL_VIEWED: "독립 숙소 정보 확인",
  BOOKING_DETAIL_VIEWED: "공식 예약 기록 확인",
  PAYMENT_DETAIL_VIEWED: "공식 결제 내역 확인",
  BOOKING_POLICY_VIEWED: "예약 정책 확인",
  BOOKING_VERIFICATION_REQUESTED: "가상 예약 확인",
};
function checkLabel(code) {
  const label = toolLabels[code] ?? commonCheckLabel(code);
  return label && label !== code ? label : "조사 자료 확인";
}

function Items({ rows, format, empty }) {
  return rows?.length ? (
    <ul>
      {rows.map((r, i) => (
        <li key={r.id ?? i}>{format(r)}</li>
      ))}
    </ul>
  ) : (
    <p>{empty}</p>
  );
}

export function Result({ id, api, act, retry, select, navigate, autoFeedback, opened }) {
  const path = "/sessions/" + encodeURIComponent(id);
  async function readResult() {
    const result = await api.read(path + "/result");
    if (
      result.sessionId !== id ||
      result.status !== "COMPLETED" ||
      !result.decision ||
      !Number.isInteger(result.evaluation?.score) ||
      !Array.isArray(result.evaluation.completedChecks) ||
      !Array.isArray(result.evaluation.missedChecks)
    ) {
      throw new Error("완료된 세션의 평가 결과를 확인할 수 없습니다.");
    }
    return result;
  }
  const resource = useResource(path, readResult);
  const data = resource.data,
    [generated, setFeedback] = useState(null);
  const d = data?.decision,
    e = data?.evaluation,
    f = generated ?? data?.feedback;
  const firstRequest = useRef(null);
  const [feedbackError, setFeedbackError] = useState("");
  useEffect(() => {
    if (!autoFeedback || !data || data.feedback) return;
    let current = true;
    firstRequest.current ??= api.post(path + "/feedback");
    firstRequest.current.then(
      (value) => {
        if (current) setFeedback(value);
      },
      (error) => {
        if (current) setFeedbackError(error.message);
      },
    );
    return () => {
      current = false;
    };
  }, [autoFeedback, data, api, path]);
  function check(row, completed) {
    if (row.label)
      return (
        <>
          {row.label}
          {row.score != null && " · " + (completed ? row.score : 0) + " / " + row.score + "점 획득"}
          {row.matched?.length > 0 && (
            <small> · 확인한 경로 {row.matched.map((m) => checkLabel(m.eventName)).join(", ")}</small>
          )}
        </>
      );
    const label =
      { FAQ_VIEWED: "FAQ 게시물 확인", NOTICE_VIEWED: "공지사항 확인" }[row.eventName] ??
      checkLabel(row.eventName);
    return (
      <>
        {label}
        {row.score != null && " · " + (completed ? row.score : 0) + " / " + row.score + "점 획득"}
      </>
    );
  }
  const pages = new Map(
    [...(opened?.values() ?? [])].filter((item) => item?.pageType).map((item) => [item.id, item]),
  );
  const evidence = { claim: [], official: [], unspecified: [] };
  for (const row of e?.keyEvidence ?? []) {
    const page = pages.get(row.sourceId);
    const group = ["MESSAGE", "ATTACHMENT", "INVESTMENT_APP", "INVESTMENT_POLICY"].includes(row.sourceType)
      ? "claim"
      : ["PHONE_INQUIRY", "PAYMENT_DETAIL", "BOOKING_DETAIL", "BOOKING_POLICY", "LODGING_DETAIL"].includes(
            row.sourceType,
          )
        ? "official"
        : row.sourceType === "COMPUTER_PAGE"
          ? materialOrigin(page?.sourceLabel, page?.title)
          : "unspecified";
    evidence[group].push(row);
  }
  async function feedback() {
    const latest = await readResult();
    setFeedback(latest.feedback ?? (await api.post(path + "/feedback")));
  }
  return (
    <section className="sheet">
      <h1>평가 결과</h1>
      <Status resource={resource} />
      {data && (
        <>
          <p>
            {scenarios[data.scenarioId]} · {levels[data.difficulty]} ·{" "}
            {data.difficulty === "EASY"
              ? "가이드 제공"
              : data.difficulty === "MEDIUM"
                ? "힌트 " + e.hintCount + "회 사용"
                : "교육 지원 없음"}
            {(e.contentRevision || e.contentVersion) && (
              <span> · 콘텐츠 판본 {e.contentRevision || e.contentVersion}</span>
            )}
          </p>
          <div className="resultScore">
            <article className="scoreHero">
              <small>총점</small>
              <strong>{e.score} / 100</strong>
            </article>
            <div className="scoreBars">
              {scoreFields.map(([k, label, max]) => (
                <article key={k}>
                  <small>{label}</small>
                  <strong>
                    {e[k]} / {max}
                  </strong>
                  <progress aria-label={label} max={max} value={e[k]} />
                </article>
              ))}
            </div>
          </div>
          <div className="compare">
            <article>
              <h2>판단과 대응</h2>
              <dl className="facts">
                <dt>내 판단</dt>
                <dd>{judgments[d.judgment]}</dd>
                <dt>실제 정답</dt>
                <dd>{judgments[d.correctJudgment]}</dd>
                <dt>선택한 대응</dt>
                <dd>
                  {responses[data.scenarioId]?.[d.responseAction] ?? "확인할 수 없음"} · {e.responseScore} /
                  30점
                </dd>
              </dl>
              <h3>내가 작성한 판단 근거</h3>
              <blockquote>{d.reason}</blockquote>
            </article>
            <article>
              <h2>핵심 검증 자료와 해설</h2>
              {[
                ["상대방 주장", evidence.claim],
                ["공식 자료", evidence.official],
                ["출처 구분이 제공되지 않은 자료", evidence.unspecified],
              ].map(
                ([title, rows]) =>
                  rows?.length > 0 && (
                    <section key={title}>
                      <h3>{title}</h3>
                      <Items
                        rows={rows}
                        format={(r) =>
                          r.viewed == null ? (
                            r.fact
                          ) : (
                            <>
                              <strong className="viewState" data-viewed={r.viewed}>
                                {r.viewed ? "열람" : "미열람"}
                              </strong>{" "}
                              {r.fact}
                            </>
                          )
                        }
                      />
                    </section>
                  ),
              )}
              {!e.keyEvidence?.length && <p>공개된 해설이 없습니다.</p>}
            </article>
          </div>
          <div className="compare">
            {[
              ["확인한 핵심 조사", e.completedChecks],
              ["놓친 핵심 조사", e.missedChecks],
            ].map(([label, rows]) => (
              <article key={label}>
                <h3>
                  {label} · {rows.length}개
                </h3>
                <Items
                  rows={rows}
                  format={(r) => check(r, rows === e.completedChecks)}
                  empty="해당 항목이 없습니다."
                />
              </article>
            ))}
          </div>
          <article className="feedback">
            <h2>교육 피드백</h2>
            {f ? (
              <>
                <small>{sourceLabel(f.feedbackSource)}</small>
                <h3>종합 평가</h3>
                <p className="feedbackSummary">{f.summary}</p>
                {[
                  ["잘한 점", f.strengths],
                  ["개선할 점", f.improvements],
                  ["예방 수칙", f.preventionTips],
                ].map(([label, rows]) => (
                  <div key={label}>
                    <h3>{label}</h3>
                    <Items rows={rows} format={(s) => s} empty="해당 항목이 없습니다." />
                  </div>
                ))}
                <h3>대응 권고</h3>
                <p>{f.recommendation}</p>
              </>
            ) : autoFeedback && !feedbackError ? (
              <p role="status">교육 피드백을 불러오는 중…</p>
            ) : (
              <>
                {feedbackError && <p role="alert">{feedbackError}</p>}
                <button onClick={() => act(feedback)}>교육 피드백 확인</button>
              </>
            )}
          </article>
        </>
      )}
      <div className="actions">
        {data && (
          <button className="primary" onClick={() => retry(data.scenarioId, data.difficulty)}>
            같은 시나리오 재도전
          </button>
        )}
        <button onClick={select}>다른 시나리오</button>
        <button onClick={() => navigate("profile")}>마이페이지</button>
        <button onClick={() => navigate("main")}>메인 메뉴</button>
      </div>
    </section>
  );
}
