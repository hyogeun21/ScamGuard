import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const legacy = process.env.SCAMGUARD_LEGACY_FIXTURE === "1";
const isolated = !!process.env.SCAMGUARD_ISOLATED_HTTP;
if (isolated) {
  const target = new URL(process.env.SCAMGUARD_ISOLATED_HTTP);
  if (
    target.protocol !== "http:" ||
    target.hostname !== "127.0.0.1" ||
    Number(target.port) < 1024 ||
    [5432, 8080].includes(Number(target.port))
  )
    throw new Error("격리 테스트용 루프백 동적 포트가 필요합니다.");
}
if (process.env.SCAMGUARD_LIVE === "1") throw new Error("v2 실제 검증은 격리 DB 실행기를 사용하세요.");
const restart = isolated && process.env.SCAMGUARD_VERIFY_RESTART === "1";
const port = restart
  ? 4190
  : legacy
    ? 4187
    : process.env.SCAMGUARD_CATALOG_PORT === "4189"
      ? 4189
      : isolated
        ? 4188
        : 4186;
const baseURL = "http://127.0.0.1:" + port;

export default defineConfig({
  testDir: "./tests",
  testMatch: restart
    ? "**/v2.restart.spec.js"
    : isolated && process.env.SCAMGUARD_CASE_FIXTURES
      ? "**/v2.catalog.spec.js"
      : legacy
        ? "**/*.spec.js"
        : isolated
          ? "**/v2.isolated.spec.js"
          : "**/v2.mock.spec.js",
  testIgnore: legacy ? "**/v2.*.spec.js" : [],
  workers: 1,
  timeout: 60000,
  outputDir: join(tmpdir(), "scamguard-ui-" + randomUUID()),
  use: {
    baseURL,
    channel: "chrome",
    viewport: { width: 1440, height: 810 },
    launchOptions: { args: ["--disable-webgl"] },
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port " + port + " --strictPort",
    env: {
      VITE_SCAMGUARD_MODE: legacy ? "legacy-fixture" : "server",
      SCAMGUARD_API_TARGET: isolated ? process.env.SCAMGUARD_ISOLATED_HTTP : "http://127.0.0.1:1",
    },
    url: baseURL,
  },
});
