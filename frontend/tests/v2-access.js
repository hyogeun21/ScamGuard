import { expect } from "@playwright/test";

// Provision a separate browser identity only inside the isolated runner.
export async function verifyOwnerBoundary(browser, baseURL, completedSession) {
  const context = await browser.newContext({ baseURL });
  try {
    const request = context.request;
    const csrf = async () => {
      const response = await request.get("/api/auth/csrf");
      expect(response.status()).toBe(200);
      const token = await response.json();
      return { [token.headerName]: token.token };
    };
    const password = crypto.randomUUID();
    const loginId = "alt_" + crypto.randomUUID().slice(0, 8);
    const headers = await csrf();
    const register = await request.post("/api/auth/register", {
      headers,
      data: { loginId, password, passwordConfirm: password, nickname: "다른학습자" },
    });
    expect(register.status()).toBe(201);
    const login = await request.post("/api/auth/login", { headers, data: { loginId, password } });
    expect(login.status()).toBe(200);
    const other = await request.get("/api/sessions/" + completedSession + "/result");
    expect(other.status()).toBe(403);
    expect(await (await request.get("/api/users/me/history")).json()).toEqual([]);
    const logout = await request.post("/api/auth/logout", { headers: await csrf() });
    expect(logout.status()).toBe(204);
    expect((await request.get("/api/users/me/stats")).status()).toBe(401);
  } finally {
    await context.close();
  }
}
