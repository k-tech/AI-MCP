#!/usr/bin/env node
// HTTP entry: MCP endpoint (/mcp) + human console (/dashboard/) in one process.
import { loadConfig } from "./config.js";
import { createWebApp } from "./web/app.js";
import { UsageStore } from "./usage.js";
import { GoogleLogin } from "./web/google-auth.js";

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};
const env = (name: string) => (process.env[name] ?? "").trim();

const cfg = (() => {
  try {
    return loadConfig();
  } catch (e) {
    return fail((e as Error).message);
  }
})();

const authMode = env("TALLY_AUTH_MODE");
if (authMode !== "local" && authMode !== "google") fail("TALLY_AUTH_MODE must be local or google");
const accessToken = env("MCP_HTTP_TOKEN");
if (authMode === "local" && accessToken.length < 16)
  fail("MCP_HTTP_TOKEN is required (at least 16 characters) in local mode");
const googleLogin =
  authMode !== "google"
    ? undefined
    : (() => {
        try {
          return new GoogleLogin({
            clientId: env("GOOGLE_CLIENT_ID"),
            clientSecret: env("GOOGLE_CLIENT_SECRET"),
            callbackUrl: env("GOOGLE_CALLBACK_URL"),
          });
        } catch (e) {
          return fail((e as Error).message);
        }
      })();

const port = Number(env("PORT") || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65_535)
  fail(`PORT must be an integer between 1 and 65535 (got "${env("PORT")}")`);
// Usage records older than this are deleted (default 365 days, matching the console's longest window); 0 keeps everything.
const retentionDays = Number(env("USAGE_RETENTION_DAYS") || 365);
if (!Number.isFinite(retentionDays) || retentionDays < 0) fail("USAGE_RETENTION_DAYS must be a number >= 0");

const usage = new UsageStore(env("USAGE_DB") || "data/usage.sqlite");
const prune = () => {
  try {
    const removed = usage.pruneCalls(retentionDays);
    if (removed) console.log(`usage: removed ${removed} call records older than ${retentionDays} days`);
  } catch (e) {
    console.error("usage prune failed:", (e as Error).message);
  }
};
prune();
const pruneTimer = setInterval(prune, 24 * 60 * 60 * 1000);
pruneTimer.unref();

const server = createWebApp(cfg, { accessToken, usage, googleLogin, accessLog: true });
server.on("error", (e) => fail(`HTTP server error: ${e.message}`));
server.listen(port, "127.0.0.1", () => {
  console.log(`Tally on http://127.0.0.1:${port}  (MCP: /mcp, console: /dashboard/)  write=${cfg.enableWrite}`);
});

// Graceful shutdown: stop accepting connections, let in-flight requests (including writes) finish, then close the database.
let stopping = false;
const shutdown = (signal: string) => {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, shutting down`);
  clearInterval(pruneTimer);
  const force = setTimeout(() => {
    console.error("shutdown timed out; closing remaining connections");
    server.closeAllConnections();
  }, 25_000);
  force.unref();
  server.close(() => {
    clearTimeout(force);
    try {
      usage.close();
    } catch (e) {
      console.error("usage close failed:", (e as Error).message);
    }
    process.exit(0);
  });
  server.closeIdleConnections();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
