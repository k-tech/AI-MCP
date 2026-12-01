import { test } from "node:test";
import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { OAuth2Client } from "google-auth-library";
import { loadConfig } from "../src/config.js";
import { createWebApp, type WebAppOptions } from "../src/web/app.js";
import { GoogleLogin } from "../src/web/google-auth.js";
import { UsageStore } from "../src/usage.js";
import { fakeApi } from "./fake-api.js";

const TOKEN = "t".repeat(32);
const cfg = loadConfig({
  FEEDMOB_API_BASE: "http://localhost:4010",
  FEEDMOB_KEY: "k",
  FEEDMOB_SECRET: "s",
  FEEDMOB_USER_EMAIL: "svc@feedmob.com",
});
const settings = {
  clientId: "synthetic-client",
  clientSecret: "synthetic-secret",
  callbackUrl: "https://tally.example/auth/google/callback",
};

async function serve(opts: Partial<WebAppOptions> = {}): Promise<{ server: Server; base: string }> {
  const api = fakeApi({ "GET /ai/api/clients": () => [200, []] });
  const server = createWebApp(cfg, { accessToken: TOKEN, fetchImpl: api.fetchImpl, usage: new UsageStore(), ...opts });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

test("a missing console file answers 500 without taking the process down", async () => {
  const { server, base } = await serve({ webDir: "/nonexistent-tally-web-dir/" });
  try {
    const r = await fetch(base + "/login");
    assert.equal(r.status, 500);
    assert.deepEqual(await r.json(), { error: "服务器内部错误" }); // no ENOENT path leaks to the caller
    assert.equal((await fetch(base + "/assets/app.js")).status, 500);
    assert.equal((await fetch(base + "/health")).status, 200);
  } finally {
    server.close();
  }
});

test("console pages carry a script-restricting Content-Security-Policy", async () => {
  const { server, base } = await serve();
  try {
    const r = await fetch(base + "/login");
    assert.equal(r.status, 200);
    const csp = r.headers.get("content-security-policy") ?? "";
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(r.headers.get("x-frame-options"), "DENY");
  } finally {
    server.close();
  }
});

test("local mode rejects cross-site and non-JSON state-changing requests", async () => {
  const { server, base } = await serve();
  try {
    const login = (headers: Record<string, string>, body: string) =>
      fetch(base + "/api/login", { method: "POST", headers, body });
    const json = JSON.stringify({ email: "leo@feedmob.com", token: TOKEN });
    assert.equal(
      (await login({ "content-type": "application/json", origin: "https://evil.example" }, json)).status,
      403,
    );
    assert.equal((await login({ "content-type": "text/plain" }, json)).status, 415);
    const ok = await login({ "content-type": "application/json", origin: base }, json);
    assert.equal(ok.status, 200);
    const cookie = (ok.headers.get("set-cookie") ?? "").split(";")[0];
    const call = await fetch(base + "/api/tools/call", {
      method: "POST",
      headers: { cookie, "content-type": "text/plain" },
      body: JSON.stringify({ name: "get_clients" }),
    });
    assert.equal(call.status, 415);
  } finally {
    server.close();
  }
});

test("pending Google logins are capped", async () => {
  const googleLogin = new GoogleLogin(
    settings,
    new OAuth2Client(settings.clientId, settings.clientSecret, settings.callbackUrl),
  );
  const { server, base } = await serve({ googleLogin, maxPendingLogins: 2 });
  try {
    const start = () =>
      fetch(base + "/auth/google/start", {
        method: "POST",
        headers: { origin: "https://tally.example" },
        redirect: "manual",
      });
    assert.equal((await start()).status, 302);
    assert.equal((await start()).status, 302);
    assert.equal((await start()).status, 429);
  } finally {
    server.close();
  }
});

test("usage store prunes old call records only", () => {
  const store = new UsageStore();
  store.record({
    caller: "a@feedmob.com",
    source: "dashboard",
    tool: "get_clients",
    args: {},
    durationMs: 1,
    ok: true,
  });
  assert.equal(store.pruneCalls(30, Date.now() + 31 * 86_400_000), 1);
  store.record({
    caller: "a@feedmob.com",
    source: "dashboard",
    tool: "get_clients",
    args: {},
    durationMs: 1,
    ok: true,
  });
  assert.equal(store.pruneCalls(30), 0);
  assert.equal(store.pruneCalls(0, Date.now() + 999 * 86_400_000), 0); // 0 keeps everything
  assert.equal(store.calls().length, 1);
});

test("Google identity tolerates small clock skew on iat but not a far-future token", async () => {
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
  const jwt = (claims: Record<string, unknown>) => {
    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const payload = `${b64({ alg: "RS256", kid: "test" })}.${b64(claims)}`;
    return `${payload}.${createSign("RSA-SHA256").update(payload).sign(keys.privateKey).toString("base64url")}`;
  };
  const client = new OAuth2Client(settings.clientId, settings.clientSecret, settings.callbackUrl);
  let idToken = "";
  (client as any).getFederatedSignonCertsAsync = async () => ({ certs: { test: publicKey }, format: "PEM" });
  (client as any).getToken = async () => ({ tokens: { id_token: idToken } });
  const login = new GoogleLogin(settings, client);
  const now = Math.floor(Date.now() / 1000);
  const tx = { state: "s", nonce: "n", verifier: "v", expires: Date.now() + 60_000 };
  const claims = (iat: number) => ({
    iss: "https://accounts.google.com",
    aud: settings.clientId,
    sub: "sub-1",
    email: "p@feedmob.com",
    email_verified: true,
    hd: "feedmob.com",
    nonce: "n",
    iat,
    exp: now + 3600,
  });
  idToken = jwt(claims(now + 30));
  assert.equal((await login.finish("code", tx)).email, "p@feedmob.com");
  idToken = jwt(claims(now + 3000));
  await assert.rejects(login.finish("code", tx));
});

test("console API answers 405 for a known path with the wrong method and 404 for unknown paths", async () => {
  const { server, base } = await serve();
  try {
    const login = await fetch(base + "/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "leo@feedmob.com", token: TOKEN }),
    });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
    assert.equal((await fetch(base + "/api/tools/call", { headers: { cookie } })).status, 405);
    assert.equal((await fetch(base + "/api/nope", { headers: { cookie } })).status, 404);
    assert.equal((await fetch(base + "/api/me", { headers: { cookie } })).status, 200);
    assert.equal((await fetch(base + "/api/me")).status, 401);
  } finally {
    server.close();
  }
});

test("console view modules are served by name only", async () => {
  const { server, base } = await serve();
  try {
    const ok = await fetch(base + "/assets/js/core.js");
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("content-type") ?? "", /javascript/);
    assert.match(await ok.text(), /export const esc/);
    assert.equal((await fetch(base + "/assets/js/nope.js")).status, 404);
    assert.equal((await fetch(base + "/assets/js/..%2F..%2Fpackage.js")).status, 404);
    assert.match(await (await fetch(base + "/assets/app.js")).text(), /from "\.\/js\/core\.js"/);
  } finally {
    server.close();
  }
});
