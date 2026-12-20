import React, { useState } from "react";
import { registrationIssue } from "./client.js";
import { Brand, Icon } from "./Icon.jsx";

const labels = {
  loginId: "아이디",
  password: "비밀번호",
  passwordConfirm: "비밀번호 확인",
  nickname: "닉네임",
};
const hints = {
  loginId: "영문·숫자·밑줄 4~20자",
  password: "8~64자",
  passwordConfirm: "비밀번호를 한 번 더 입력하세요",
  nickname: "게임에서 사용할 이름 2~12자",
};

export default function Auth({ register, act, api, navigate, login, notify, notice, busy }) {
  const [fields, setFields] = useState({ loginId: "", password: "", passwordConfirm: "", nickname: "" });
  const [shown, setShown] = useState({}),
    [issue, setIssue] = useState(null);
  const title = register ? "회원가입" : "로그인";
  function submit(e) {
    e.preventDefault();
    setIssue(null);
    act(async () => {
      if (register) {
        const error = registrationIssue(fields);
        if (error) {
          setIssue(error);
          return;
        }
        try {
          await api.post("/auth/register", fields);
        } catch (error) {
          if (error.status !== 409) throw error;
          setIssue({ field: "loginId", message: error.message });
          return;
        }
        navigate("login");
        notify("가입을 완료했습니다. 로그인해 주세요.");
      } else {
        try {
          await api.post("/auth/login", { loginId: fields.loginId, password: fields.password });
        } catch (error) {
          if (error.status !== 401) throw error;
          setIssue({ field: "password", message: error.message });
          return;
        }
        await api.rotate();
        await login(await api.read("/auth/me"));
      }
    });
  }
  return (
    <section className="sheet authSheet">
      <header>
        <Brand />
        <h1>{title}</h1>
        <p>{register ? "조사 기록을 보관할 계정을 만드세요." : "계정에 로그인해 조사를 시작하세요."}</p>
      </header>
      {notice && <p className="alert" role="alert">{notice}</p>}
      <form onSubmit={submit}>
        {(register ? Object.keys(labels) : ["loginId", "password"]).map((key) => {
          const secret = key.startsWith("password"),
            error = issue?.field === key;
          return (
            <div className="authField" key={key}>
              <label htmlFor={"auth-" + key}>{labels[key]}</label>
              <div className="entry">
                <input
                  id={"auth-" + key}
                  required
                  value={fields[key]}
                  type={secret && !shown[key] ? "password" : "text"}
                  autoComplete={
                    key === "loginId"
                      ? "username"
                      : key === "nickname"
                        ? "nickname"
                        : register
                          ? "new-password"
                          : "current-password"
                  }
                  placeholder={register ? hints[key] : labels[key] + " 입력"}
                  aria-invalid={error}
                  aria-describedby={error ? "auth-error" : undefined}
                  onChange={(e) => {
                    setFields({ ...fields, [key]: e.target.value });
                    setIssue(null);
                  }}
                />
                {secret && (
                  <button
                    type="button"
                    aria-label={labels[key] + (shown[key] ? " 숨기기" : " 표시")}
                    aria-pressed={!!shown[key]}
                    onClick={() => setShown({ ...shown, [key]: !shown[key] })}
                  >
                    <Icon name="eye" />
                  </button>
                )}
              </div>
              {error && (
                <p id="auth-error" role="alert">
                  {issue.message}
                </p>
              )}
            </div>
          );
        })}
        <button className="primary">{busy ? "처리 중…" : register ? "가입 완료" : "로그인하기"}</button>
      </form>
      <div className="authLinks">
        <button onClick={() => navigate("main")}>메인 메뉴</button>
        <button onClick={() => navigate(register ? "login" : "register")}>
          {register ? "로그인 화면" : "회원가입"}
        </button>
      </div>
    </section>
  );
}
