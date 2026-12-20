import React, { useEffect, useRef, useState } from "react";
import { abandonSession, getScenarios } from "../game/api.js";
import {
  checkDecision,
  confirmDecision,
  REASON_LIMIT,
  judgments,
  responses,
  submitDecision,
} from "./decision.js";
import { applyMessageReceipt, createClient, eventJournal, levels, scenarios } from "./client.js";
import Investigation from "./Investigation.jsx";
import { Result } from "./Learning.jsx";
import Profile from "./Profile.jsx";
import Auth from "./Auth.jsx";
import { Brand, Icon } from "./Icon.jsx";
import "./style.css";

const levelAdvice = {
  EASY: "처음이라면 조사 가이드와 열람 자료 비교를 이용하세요.",
  MEDIUM: "기본 가이드 없이 최대 두 번의 힌트를 사용합니다. 두 번째 힌트 이후 자료를 비교할 수 있습니다.",
  HARD: "가이드, 힌트, 자동 자료 비교 없이 직접 판단합니다.",
};
const activeScreens = ["intro", "investigate", "decision"];
const bookmark = (user) => "scamguard.active." + user.loginId;
const goal = "받은 안내와 공식 자료를 대조하고 진행 여부를 판단하세요.";
function makeRun(data, api, account, saved = {}) {
  const snapshot = {
    sessionId: data.sessionId,
    scenarioId: data.scenarioId,
    journal: saved.journal,
    answers: saved.answers ?? [],
    ending: saved.ending ?? false,
  };
  const save = () => sessionStorage.setItem(bookmark(account), JSON.stringify(snapshot));
  return {
    sessionId: data.sessionId,
    backendScenarioId: data.scenarioId,
    data,
    revision: 0,
    journal: eventJournal(data.sessionId, api, snapshot.journal, (entry) => {
      snapshot.journal = entry;
      save();
    }),
    cache: new Map(snapshot.answers),
    snapshot,
    save,
    pendingEvents: new Map(),
    decision: { phase: "editing", judgment: "", responseAction: "", reason: "", message: "" },
  };
}

function Modal({ title, children, close }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label={title}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
export default function Game() {
  const [screen, setScreen] = useState("loading"),
    [user, setUser] = useState(null),
    [rows, setScenarios] = useState([]),
    [scenario, setScenario] = useState(null),
    [level, setLevel] = useState("EASY");
  const [run, setRun] = useState(null),
    [resultId, setResultId] = useState(null),
    [modal, setModal] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [, tick] = useState(0),
    lock = useRef(false),
    generation = useRef(0);
  const shell = useRef(null);
  useEffect(() => {
    shell.current?.scrollTo(0, 0);
  }, [screen]);
  function expire() {
    generation.current++;
    setUser(null);
    setRun(null);
    setResultId(null);
    setModal("");
    setScreen("login");
    setNotice("로그인 시간이 만료되었습니다. 다시 로그인해 주세요.");
  }
  const [api] = useState(() => createClient(fetch, expire));
  const navigate = (next) => {
    setNotice("");
    setModal("");
    setScreen(next);
  };
  function act(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    const requestGeneration = generation.current;
    return Promise.resolve()
      .then(fn)
      .catch((e) => {
        if (requestGeneration === generation.current)
          setNotice(e.message || "연결을 확인하고 다시 시도하세요.");
      })
      .finally(() => {
        lock.current = false;
        setBusy(false);
        tick((x) => x + 1);
      });
  }
  async function enter(account) {
    setUser(account);
    const key = bookmark(account),
      saved = sessionStorage.getItem(key);
    if (saved) {
      let snapshot;
      try {
        snapshot = JSON.parse(saved);
      } catch {
        /* An obsolete bookmark can be discarded. */
      }
      if (!snapshot?.sessionId || !Object.hasOwn(scenarios,snapshot.scenarioId)) {
        sessionStorage.removeItem(key);
        navigate("main");
        return;
      }
      const { sessionId, scenarioId } = snapshot;
      try {
        const state = await api.read("/sessions/" + encodeURIComponent(sessionId) + "/state");
        setRun(makeRun({ ...state, sessionId, scenarioId }, api, account, snapshot));
        setScenario(scenarioId);
        setLevel(state.difficulty);
        navigate(snapshot.ending ? "ending" : "investigate");
        return;
      } catch (e) {
        if (![403, 404, 409].includes(e.status)) throw e;
        sessionStorage.removeItem(key);
        if (e.status === 409) {
          try {
            await api.read("/sessions/" + sessionId + "/result");
            setResultId(sessionId);
            navigate("result");
            return;
          } catch (err) {
            if (err.status !== 409) throw err;
          }
        }
      }
    }
    navigate("main");
  }
  async function boot() {
    try {
      await enter(await api.read("/auth/me"));
    } catch (e) {
      if (e.status === 401) navigate("main");
      else {
        setScreen("offline");
        throw e;
      }
    }
  }
  useEffect(() => {
    act(boot);
  }, []);
  useEffect(() => {
    if (!user) return;
    let current = true;
    async function verifyAccount() {
      if (document.hidden) return;
      try {
        const account = await api.read("/auth/me");
        if (current && account.loginId !== user.loginId) expire();
      } catch (error) {
        if (current && error.status === 401) expire();
      }
    }
    document.addEventListener("visibilitychange", verifyAccount);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", verifyAccount);
    };
  }, [api, user]);
  const active = activeScreens.includes(screen);
  useEffect(() => {
    function key(e) {
      if (e.key !== "Escape" || e.repeat || modal || !active || lock.current) return;
      e.preventDefault();
      setModal("pause");
    }
    window.addEventListener("keydown", key);

    return () => {
      window.removeEventListener("keydown", key);
    };
  }, [active, modal]);
  function close() {
    if (!lock.current) setModal(modal === "abandon" ? "pause" : "");
  }
  async function select() {
    setScenarios(await getScenarios(api.fetcher));
    navigate("scenarios");
  }
  async function start(id, difficulty) {
    const data = await api.post("/sessions/start", { scenarioId: id, difficulty });
    if (
      !data.sessionId ||
      data.scenarioId !== id ||
      data.difficulty !== difficulty ||
      !Array.isArray(data.messages)
    )
      throw new Error("배정된 사례를 확인할 수 없습니다.");
    sessionStorage.setItem(bookmark(user), JSON.stringify({ sessionId: data.sessionId, scenarioId: id }));
    setRun(makeRun(data, api, user));
    setScenario(id);
    setLevel(difficulty);
    setResultId(null);
    navigate("intro");
  }
  async function sync() {
    const state = await api.read("/sessions/" + run.sessionId + "/state");
    run.data = { ...run.data, ...state };
    if (!Object.hasOwn(state, "comparisonGroups")) delete run.data.comparisonGroups;
    run.needsSync = false;
    run.revision++;
    tick((x) => x + 1);
  }
  async function investigate() {
    await sync();
    navigate("investigate");
  }
  async function event(name, id, extra = {}) {
    if (run.needsSync) throw new Error("먼저 이전 조사 요청을 다시 확인하세요.");
    const receipt = await run.journal.send(name, id, extra);
    const detail = receipt.interaction;
    run.data.messages = applyMessageReceipt(run.data.messages, name, receipt);
    run.cache.set(name + "|" + id, detail);
    if (["PHONE_INQUIRY_SELECTED", "WORK_TASK_COMPLETED", "VIRTUAL_WITHDRAWAL_REQUESTED"].includes(name)) {
      run.snapshot.answers = [...run.cache].filter(([key]) =>
        /^(PHONE_INQUIRY_SELECTED|WORK_TASK_COMPLETED|VIRTUAL_WITHDRAWAL_REQUESTED)\|/.test(key),
      );
      run.save();
    }
    run.needsSync = true;
    await sync();
    return detail;
  }
  function decide() {
    if (run.journal.pending || run.needsSync) throw new Error("이전 조사 요청을 먼저 확인하세요.");
    navigate("decision");
  }
  async function submitted(check = false) {
    setModal("");
    if (check) await checkDecision(run, api.fetcher);
    else await submitDecision(run, api.fetcher);
    if (run.decision.phase === "completed") {
      sessionStorage.removeItem(bookmark(user));
      setResultId(run.sessionId);
      navigate("result");
    } else setNotice(run.decision.message);
  }
  const d = run?.decision;
  const canResume = screen === "main" && user && sessionStorage.getItem(bookmark(user));
  async function abandon() {
    run.snapshot.ending = true;
    run.save();
    navigate("ending");
    try {
      await abandonSession(run.sessionId, api.fetcher);
    } catch (e) {
      if (e.status !== 409) throw e;
    }
    sessionStorage.removeItem(bookmark(user));
    setRun(null);
    navigate("main");
  }
  return (
    <main ref={shell} className="sg">
      <header className="mast">
        <Brand />
        <div>
          {active && (
            <span className="badge">
              {scenarios[run.backendScenarioId]} · {levels[run.data.difficulty]}
            </span>
          )}{" "}
          {user?.nickname}
          {active ? (
            <button disabled={busy} onClick={() => setModal("pause")}>
              일시정지
            </button>
          ) : (
            user &&
            screen === "main" && (
              <button
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await api.post("/auth/logout");
                    setUser(null);
                    setRun(null);
                    setResultId(null);
                    navigate("main");
                    await api.rotate();
                  })
                }
              >
                로그아웃
              </button>
            )
          )}
        </div>
      </header>
      {notice && !["login", "register"].includes(screen) && (
        <p className="alert" role="alert">
          {notice}
        </p>
      )}
      <fieldset className="stage" disabled={busy || !!modal} aria-busy={busy}>
        {screen === "loading" && <p>로그인 상태 확인 중…</p>}
        {screen === "offline" && <button onClick={() => act(boot)}>연결 다시 확인</button>}
        {screen === "ending" && (
          <section className="sheet narrow">
            <h1>중도 종료 확인</h1>
            <p>서버에서 종료 상태를 확인하고 있습니다.</p>
            <button onClick={() => act(abandon)}>종료 다시 확인</button>
          </section>
        )}
        {screen === "main" && (
          <section className="landing">
            <div className="landingLogo" role="img" aria-label="ScamGuard" />
            <h1>생활형 사기 예방 교육 게임</h1>
            <p>메시지와 공식 자료를 직접 확인하고, 나의 판단을 점검하세요.</p>
            <div className="actions">
              <button
                className="primary"
                onClick={() => (user ? act(canResume ? () => enter(user) : select) : navigate("login"))}
              >
                {user ? (canResume ? "조사 이어하기" : "게임 시작") : "로그인"}
              </button>
              <button onClick={() => (user ? setModal("help") : navigate("register"))}>
                {user ? "게임 방법" : "회원가입"}
              </button>
              <button onClick={() => (user ? navigate("profile") : setModal("help"))}>
                {user ? "마이페이지" : "게임 소개"}
              </button>
            </div>
          </section>
        )}
        {["login", "register"].includes(screen) && (
          <Auth
            key={screen}
            busy={busy}
            register={screen === "register"}
            act={act}
            api={api}
            navigate={navigate}
            login={(account) => {
              setUser(account);
              navigate("main");
            }}
            notice={notice}
            notify={setNotice}
          />
        )}
        {screen === "scenarios" && (
          <section className="sheet">
            <h1>시나리오 선택</h1>
            <div className="tiles">
              {Object.entries(scenarios).map(([id, name], i) => {
                const enabled =
                  rows.some((r) => r.scenarioId === id && r.isActive);
                return (
                  <button
                    className="scenarioCard"
                    key={id}
                    disabled={!enabled}
                    aria-current={enabled && id === scenario ? "true" : undefined}
                    aria-label={name + (enabled ? "" : " · 준비 중")}
                    onClick={() => {
                      setScenario(id);
                      setLevel("EASY");
                      navigate("difficulty");
                    }}
                  >
                    <i
                      className="scenarioIcon"
                      style={{ backgroundImage: "url(/assets/scenario-" + (i + 1) + ".png)" }}
                      aria-hidden="true"
                    />
                    <div>
                      <strong>{name}</strong>
                      <p>
                        {
                          [
                            "채용 연락과 기업의 공식 절차를 살펴보세요.",
                            "업무 조건과 정산 안내를 확인하세요.",
                            "투자 안내와 제공된 자료를 살펴보세요.",
                            "예약 조건과 결제 안내를 확인하세요.",
                          ][i]
                        }
                      </p>
                      {enabled && id === scenario && <small>선택한 시나리오</small>}
                      {!enabled && <small>준비 중</small>}
                    </div>
                  </button>
                );
              })}
            </div>
            <button onClick={() => navigate("main")}>메인 메뉴</button>
          </section>
        )}
        {screen === "difficulty" && (
          <section className="sheet">
            <small>{scenarios[scenario]} 시나리오</small>
            <h1>난이도 선택</h1>
            <div className="levels">
              {Object.entries(levels).map(([id, name]) => (
                <button aria-pressed={level === id} key={id} onClick={() => setLevel(id)}>
                  <Icon name={{ EASY: "book", MEDIUM: "target", HARD: "award" }[id]} />
                  <strong>{name}</strong>
                  {level === id && (
                    <small>
                      <Icon name="check" /> 선택됨
                    </small>
                  )}
                  <p>{levelAdvice[id]}</p>
                </button>
              ))}
            </div>
            <div className="actions split">
              <button onClick={() => act(select)}>이전 화면</button>
              <button className="primary" onClick={() => act(() => start(scenario, level))}>
                게임 시작
              </button>
            </div>
          </section>
        )}
        {screen === "intro" && (
          <section className="sheet narrow">
            <small>{run.data.website?.companyName} · 상황 소개</small>
            <h1>{scenarios[scenario]} 안내를 받았습니다</h1>
            <p>
              <b>나의 역할</b> · {{ JOB: "채용 지원자", SIDE: "재택 업무 지원자", INV: "투자 서비스 이용자", TRAVEL: "숙소 예약자" }[scenario]}
            </p>
            <p className="introText">{run.data.introduction}</p>
            <aside className="objective">
              <h2>조사 목표</h2>
              <p>{goal}</p>
            </aside>
            <button className="primary wide" onClick={() => act(investigate)}>
              조사 시작
            </button>
          </section>
        )}
        {screen === "investigate" && (
          <Investigation
            run={run}
            api={api}
            event={event}
            sync={sync}
            act={act}
            decide={() => act(decide)}
            goal={goal}
          />
        )}
        {screen === "decision" && (
          <section className="sheet decisionSheet">
            <h1>최종 판단</h1>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (confirmDecision(run)) setModal("submit");
                else setNotice(d.message);
              }}
            >
              <fieldset disabled={d.phase === "unknown"}>
                <legend>받은 안내를 어떻게 판단하나요?</legend>
                {Object.entries(judgments).map(([id, label]) => (
                  <label className="radio judgmentChoice" key={id}>
                    <input
                      type="radio"
                      name="judgment"
                      checked={d.judgment === id}
                      onChange={() => {
                        d.judgment = id;
                        tick((x) => x + 1);
                      }}
                    />
                    {label}
                  </label>
                ))}
                <fieldset className="responseChoices">
                  <legend>대응 방법</legend>
                  {(run.data.responseActions?.map(({code,label}) => [code,label]) ?? Object.entries(responses[run.backendScenarioId]).filter(([id]) => !run.data.responseActionCodes || run.data.responseActionCodes.includes(id))).map(([id, label]) => (
                    <label className="radio" key={id}>
                      <input
                        type="radio"
                        name="responseAction"
                        checked={d.responseAction === id}
                        onChange={() => {
                          d.responseAction = id;
                          tick((x) => x + 1);
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
                <label>
                  판단 근거
                  <textarea
                    rows="5"
                    maxLength={REASON_LIMIT}
                    aria-describedby="reason-help"
                    placeholder="확인한 자료가 판단에 어떤 영향을 주었나요?"
                    value={d.reason}
                    onChange={(e) => {
                      d.reason = e.target.value;
                      tick((x) => x + 1);
                    }}
                  />
                </label>
                <small id="reason-help">
                  실제 개인정보를 입력하지 마세요. · {d.reason.length.toLocaleString()} / 2,000자
                </small>
              </fieldset>
              {d.phase === "unknown" ? (
                <button type="button" onClick={() => act(() => submitted(true))}>
                  제출 결과 다시 확인
                </button>
              ) : (
                <div className="actions split">
                  <button type="button" onClick={() => navigate("investigate")}>
                    조사 계속하기
                  </button>
                  <button className="primary">판단 제출</button>
                </div>
              )}
            </form>
          </section>
        )}
        {screen === "result" && (
          <Result
            key={resultId}
            opened={run?.sessionId === resultId ? run.cache : undefined}
            id={resultId}
            api={api}
            act={act}
            autoFeedback={d?.phase === "completed" && run.sessionId === resultId}
            retry={(id, diff) => {
              setScenario(id);
              setLevel(diff);
              navigate("difficulty");
            }}
            select={() => act(select)}
            navigate={navigate}
          />
        )}
        {screen === "profile" && (
          <Profile
            user={user}
            api={api}
            navigate={navigate}
            result={(id) => {
              setResultId(id);
              navigate("result");
            }}
          />
        )}
      </fieldset>
      {modal && (
        <Modal
          title={
            {
              pause: "일시정지",
              abandon: "플레이를 중도 종료할까요?",
              submit: "최종 판단을 제출할까요?",
              help: user ? "게임 방법" : "게임 소개",
            }[modal]
          }
          close={() => {
            if (modal === "submit" && d) d.phase = "editing";
            close();
          }}
        >
          {modal === "help" ? (
            <>
              <p>
                시나리오와 난이도를 고르세요. 받은 안내와 공식 자료를 대조한 뒤 판단과 대응 방법을 제출하면 평가 결과를 볼 수 있습니다.
              </p>
              <button onClick={close}>닫기</button>
            </>
          ) : modal === "pause" ? (
            <div className="actions">
              <button className="primary" onClick={close}>
                계속하기
              </button>
              <button onClick={() => setModal("abandon")}>메인 메뉴로 돌아가기</button>
            </div>
          ) : (
            <>
              <p>
                {modal === "submit"
                  ? "제출하면 조사가 끝나며 판단을 변경할 수 없습니다."
                  : "종료한 사례는 계속 조사할 수 없습니다."}
              </p>
              <div className="actions">
                <button
                  disabled={busy}
                  onClick={() => {
                    if (modal === "submit") d.phase = "editing";
                    close();
                  }}
                >
                  취소
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      if (modal === "submit") return submitted();
                      await abandon();
                    })
                  }
                >
                  {modal === "submit" ? "제출 확정" : "중도 종료"}
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </main>
  );
}
