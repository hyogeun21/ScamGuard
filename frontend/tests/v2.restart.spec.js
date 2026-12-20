import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";

test("격리 서버 재시작 후 열린 로그인 탭에서 CSRF를 갱신하고 로그인한다", async ({ page, request }) => {
  test.setTimeout(120000);
  const env = process.env;
  const port = new URL(env.SCAMGUARD_ISOLATED_HTTP).port;
  const pg = Number(env.SCAMGUARD_RESTART_PG);
  if (
    env.SCAMGUARD_VERIFY_RESTART !== "1" ||
    !env.SCAMGUARD_RESTART_APP_PASSWORD ||
    !Number.isInteger(pg) ||
    pg <= 1024 ||
    [5432, 8080].includes(pg)
  )
    throw Error("격리 DB가 필요합니다.");
  let server;
  async function start() {
    server = spawn(
      join(env.JAVA_HOME, "bin/java.exe"),
      [
        "-jar",
        env.SCAMGUARD_TEST_JAR,
        "--server.address=127.0.0.1",
        "--server.port=" + port,
        "--scamguard.ai.enabled=false",
        ...["job", "side", "inv", "travel"].map((sc) => "--scamguard.seed." + sc + "-enabled=false"),
      ],
      {
        windowsHide: true,
        stdio: "ignore",
        env: {
          ...env,
          SPRING_DATASOURCE_URL: "jdbc:postgresql://127.0.0.1:" + pg + "/scamguard_migration_test",
          SPRING_DATASOURCE_USERNAME: "scamguard_app",
          SPRING_DATASOURCE_PASSWORD: env.SCAMGUARD_RESTART_APP_PASSWORD,
          SCAMGUARD_CORS_ORIGINS: "http://127.0.0.1:4190",
          SCAMGUARD_COOKIE_SECURE: "false",
        },
      },
    );
    await expect
      .poll(
        async () => {
          if (server.exitCode !== null) throw Error("격리 서버 기동 실패");
          return (
            await request
              .get(env.SCAMGUARD_ISOLATED_HTTP + "/api/health", { timeout: 1000 })
              .catch(() => null)
          )?.status();
        },
        { timeout: 40000 },
      )
      .toBe(200);
  }
  async function stop() {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
  try {
    await start();
    await page.goto("/");
    await page.getByRole("button", { name: "회원가입", exact: true }).click();
    const loginId = "sg_" + randomUUID().slice(0, 8),
      password = randomUUID();
    for (const [field, value] of [
      ["아이디", loginId],
      ["비밀번호", password],
      ["비밀번호 확인", password],
      ["닉네임", "재시작검증"],
    ])
      await page.getByLabel(field, { exact: true }).fill(value);
    await page.getByRole("button", { name: "가입 완료" }).click();
    await expect(page.getByRole("alert")).toContainText("가입을 완료");
    await stop();
    await start();
    const responses = [];
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith("/api/auth/")) responses.push([path, r.status()]);
    });
    await page.getByLabel("아이디", { exact: true }).fill(loginId);
    await page.getByLabel("비밀번호", { exact: true }).fill(password);
    await page.getByRole("button", { name: "로그인하기" }).click();
    await expect(page.getByRole("button", { name: "로그아웃" })).toBeVisible();
    expect(responses[0]).toEqual(["/api/auth/csrf", 200]);
    expect(
      responses.some(([path, status]) => path === "/api/auth/login" && status >= 200 && status < 300),
    ).toBe(true);
    expect(responses).toContainEqual(["/api/auth/me", 200]);
  } finally {
    await stop();
  }
});
