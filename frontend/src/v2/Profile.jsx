import React, { useState } from "react";
import { levels, scenarios } from "./client.js";
import { Icon } from "./Icon.jsx";
import { Status, useResource } from "./resource.jsx";

const tabs = ["학습 현황", "플레이 기록", "유형별 분석", "계정 관리"];
const statLabels = [
  ["완료 플레이", "completedPlays", "회"],
  ["평균 점수", "averageScore", "점"],
  ["최고 점수", "bestScore", "점"],
  ["판단 정답률", "accuracyPercent", "%"],
];
function number(value, unit = "") {
  return value == null ? "—" : Number(value).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + unit;
}
function Records({ rows, open }) {
  if (!rows.length) return <p>조건에 맞는 완료 기록이 없습니다.</p>;
  return (
    <div className="tableScroll">
      <table className="historyTable">
        <thead>
          <tr>
            {["완료 날짜", "시나리오", "난이도", "점수", "평가"].map((t) => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.sessionId}>
              <td>
                <time dateTime={row.completedAt}>
                  {new Date(row.completedAt).toLocaleDateString("ko-KR")}
                </time>
              </td>
              <td>{scenarios[row.scenarioId]}</td>
              <td>{levels[row.difficulty]}</td>
              <td>{number(row.score, "점")}</td>
              <td>
                <button onClick={() => open(row.sessionId)}>결과 보기</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function History({ api, open }) {
  const [page, setPage] = useState(0),
    [scenario, setScenario] = useState(""),
    [difficulty, setDifficulty] = useState("");
  const path =
    "/users/me/history?" + new URLSearchParams({ page, size: 20, scenarioId: scenario, difficulty });
  const history = useResource(path, () => api.read(path));
  return (
    <>
      <div className="actions">
        <label>
          시나리오
          <select
            value={scenario}
            onChange={(e) => {
              setScenario(e.target.value);
              setPage(0);
            }}
          >
            <option value="">전체</option>
            {Object.entries(scenarios).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          난이도
          <select
            value={difficulty}
            onChange={(e) => {
              setDifficulty(e.target.value);
              setPage(0);
            }}
          >
            <option value="">전체</option>
            {Object.entries(levels).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Status resource={history} />
      {history.data && (
        <>
          <Records rows={history.data} open={open} />
          <nav aria-label="기록 페이지">
            <button disabled={!page} onClick={() => setPage(page - 1)}>
              이전
            </button>
            <span>{page + 1}쪽</span>
            <button disabled={history.data.length < 20} onClick={() => setPage(page + 1)}>
              다음
            </button>
          </nav>
        </>
      )}
    </>
  );
}
function Trend({ label, rows }) {
  const ordered = [...rows].sort((a, b) => new Date(a.completedAt) - new Date(b.completedAt));
  const points = ordered.map((row, i) => ({
    row,
    x: 40 + (420 * i) / Math.max(1, ordered.length - 1),
    y: 114 - row.score,
  }));
  return (
    <article>
      <h4>{label}</h4>
      <svg
        className="trendChart"
        viewBox="0 0 480 145"
        role="img"
        aria-label={label + " 회차별 점수, 100점 만점"}
      >
        {[0, 50, 100].map((n) => (
          <g key={n}>
            <text x="0" y={118 - n}>
              {n}
            </text>
            <line x1="39" x2="463" y1={114 - n} y2={114 - n} />
          </g>
        ))}
        {points.length > 1 && <polyline points={points.map((p) => p.x + "," + p.y).join(" ")} />}
        {points.map(({ row, x, y }, i) => (
          <circle
            key={row.sessionId}
            data-session={row.sessionId}
            data-score={row.score}
            cx={x}
            cy={y}
            r="3.5"
          >
            <title>
              {i + 1}회차 · {row.score}점
            </title>
          </circle>
        ))}
        <text x="40" y="138">
          {ordered.length === 1 ? "1회차 · 첫 기록" : "1회차"}
        </text>
        {ordered.length > 1 && (
          <text x="463" y="138" textAnchor="end">
            {ordered.length}회차
          </text>
        )}
      </svg>
      <details>
        <summary>회차별 점수 · {ordered.length}회</summary>
        <ol>
          {ordered.map((row) => (
            <li key={row.sessionId}>
              {new Date(row.completedAt).toLocaleDateString("ko-KR")} · {number(row.score, "점")}
            </li>
          ))}
        </ol>
      </details>
    </article>
  );
}
function Progress({ api }) {
  const progress = useResource("progress", () => api.read("/users/me/progress"));
  const [selection, select] = useState("");
  const groups = new Map();
  for (const row of progress.data ?? []) {
    const label = [scenarios[row.scenarioId], levels[row.difficulty], "평가 v" + row.evaluationVersion].join(
      " · ",
    );
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(row);
  }
  const current = groups.has(selection) ? selection : groups.keys().next().value;
  return (
    <>
      <h3>동일 조건의 점수 변화</h3>
      <Status resource={progress} />
      {current ? <div className="scoreTrend" data-scenario={groups.get(current)[0].scenarioId}>
        <label>그래프 조건
          <select value={current} onChange={e => select(e.target.value)}>
            {[...groups.keys()].map(label => <option key={label}>{label}</option>)}
          </select>
        </label>
        <Trend label={current} rows={groups.get(current)} />
      </div> : progress.data && <p>표시할 점수 기록이 없습니다.</p>}
    </>
  );
}
function Overview({ api, stats, open }) {
  const recent = useResource("recent", () => api.read("/users/me/history?size=3"));
  return (
    <>
      <div className="scores">
        {statLabels.map(([label, key, unit]) => (
          <article key={key}>
            <Icon
              name={
                {
                  completedPlays: "book",
                  averageScore: "chart",
                  bestScore: "award",
                  accuracyPercent: "target",
                }[key]
              }
            />
            <small>{label}</small>
            <strong>{number(stats[key], unit)}</strong>
          </article>
        ))}
      </div>
      {stats.completedPlays > 0 && (
        <>
          <h3>최근 플레이</h3>
          <Status resource={recent} />
          {recent.data && <Records rows={recent.data} open={open} />}
          <Progress api={api} />
        </>
      )}
    </>
  );
}
function Analysis({ stats }) {
  return (
    <>
      <h3>평가 항목별 평균</h3>
      <div className="scores">
        {[
          ["판단 정확성", stats.averageJudgment, 30],
          ["조사 과정", stats.averageInvestigation, 40],
          ["대응 방법", stats.averageResponse, 30],
        ].map(([label, value, max]) => (
          <article key={label}>
            <small>{label}</small>
            <strong>
              {number(value)} / {max}
            </strong>
            {value != null && <progress aria-label={label} max={max} value={value} />}
          </article>
        ))}
      </div>
      <h3>시나리오와 난이도별 성취도</h3>
      {stats.byScenarioDifficulty.length > 0 && (
        <div className="tableScroll">
          <table>
            <thead>
              <tr>
                {["조건", "완료 횟수", "평균 점수", "판단 정답률"].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stats.byScenarioDifficulty.map((group) => (
                <tr key={group.scenarioId + group.difficulty}>
                  <th scope="row">
                    {scenarios[group.scenarioId]} · {levels[group.difficulty]}
                  </th>
                  <td>{number(group.completedPlays, "회")}</td>
                  <td>{number(group.averageScore, "점")}</td>
                  <td>{number(group.accuracyPercent, "%")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
export default function Profile({ api, user, navigate, result }) {
  const [tab, setTab] = useState(tabs[0]);
  const stats = useResource("stats", () => api.read("/users/me/stats"));
  return (
    <section className="sheet">
      <h1>마이페이지</h1>
      <nav>
        {tabs.map((label) => (
          <button key={label} aria-pressed={tab === label} onClick={() => setTab(label)}>
            {label}
          </button>
        ))}
      </nav>
      <h2>{tab}</h2>
      {tab === "계정 관리" ? (
        <article>
          <dl className="facts">
            <dt>아이디</dt>
            <dd>{user.loginId}</dd>
            <dt>닉네임</dt>
            <dd>{user.nickname}</dd>
          </dl>
        </article>
      ) : tab === "플레이 기록" ? (
        <History api={api} open={result} />
      ) : (
        <>
          <Status resource={stats} />
          {stats.data && (
            <>
              {!stats.data.completedPlays && <p>아직 완료한 플레이가 없습니다.</p>}
              {tab === "유형별 분석" ? (
                <Analysis stats={stats.data} />
              ) : (
                <Overview api={api} stats={stats.data} open={result} />
              )}
            </>
          )}
        </>
      )}
      <button onClick={() => navigate("main")}>메인 메뉴</button>
    </section>
  );
}
