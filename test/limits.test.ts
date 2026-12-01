import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { makeContext } from "../src/server.js";
import { invokeTool } from "../src/tools/registry.js";
import { RAW_REPORT_TOOLS } from "../src/tools/raw-reports.js";
import { getDirectSpends } from "../src/tools/spend.js";
import { ApiClient } from "../src/http.js";
import { fakeApi } from "./fake-api.js";

const cfg = loadConfig({
  FEEDMOB_API_BASE: "https://api.test",
  FEEDMOB_KEY: "k",
  FEEDMOB_SECRET: "s",
  FEEDMOB_USER_EMAIL: "svc@feedmob.com",
});
const raw = (n: string) => RAW_REPORT_TOOLS.find((t) => t.name === n)!;

test("raw reports keep pagination metadata and refuse to look complete", async () => {
  const w = fakeApi({
    "GET /ai/api/appsflyer_reports": () => [
      200,
      { data: [{ click_url_id: 1, install: 3 }], has_more: true, next_page: 2 },
    ],
  });
  const r = await invokeTool(
    raw("get_appsflyer_reports"),
    { start_date: "2026-11-09", end_date: "2026-11-09" },
    makeContext(cfg, { fetchImpl: w.fetchImpl }),
  );
  assert.equal(r.ok, false);
  assert.match(r.summary, /不完整/);
  const d = r.data as any;
  assert.equal(d.incomplete, true);
  assert.deepEqual(d.upstream_meta, { has_more: true, next_page: 2 });
  assert.equal(d.rows.length, 1);
});

test("raw reports reject reversed or oversized ranges before calling upstream", async () => {
  const w = fakeApi({ "GET /ai/api/appsflyer_reports": () => [200, []] });
  const ctx = makeContext(cfg, { fetchImpl: w.fetchImpl });
  const reversed = await invokeTool(
    raw("get_appsflyer_reports"),
    { start_date: "2026-11-09", end_date: "2026-11-01" },
    ctx,
  );
  const long = await invokeTool(
    raw("get_appsflyer_reports"),
    { start_date: "2024-01-01", end_date: "2026-11-01" },
    ctx,
  );
  assert.equal(reversed.ok, false);
  assert.equal(long.ok, false);
  assert.match(long.summary, /92/);
  assert.equal(w.seen.length, 0);
});

test("get_direct_spends caps the ID list and the returned rows but totals everything", async () => {
  const many = Array.from({ length: 2500 }, (_, i) => ({
    click_url_id: 1,
    campaign_name: "C",
    date: `2026-${String(1 + (i % 12)).padStart(2, "0")}-01`,
    feedmob_net_spend: 1,
    feedmob_gross_spend: 2,
  }));
  const w = fakeApi({ "GET /ai/api/direct_spends": () => [200, many] });
  const ctx = makeContext(cfg, { fetchImpl: w.fetchImpl });
  const tooMany = await invokeTool(
    getDirectSpends,
    { start_date: "2026-01-01", end_date: "2026-12-01", click_url_ids: Array.from({ length: 501 }, (_, i) => i + 1) },
    ctx,
  );
  assert.equal(tooMany.ok, false);
  assert.equal(w.seen.length, 0);
  const r = await invokeTool(getDirectSpends, { start_date: "2026-01-01", end_date: "2026-12-01", client_id: 7 }, ctx);
  const d = r.data as any;
  assert.equal(d.rows.length, 2000);
  assert.equal(d.rows_truncated, true);
  assert.deepEqual(d.totals, { net: 2500, gross: 5000, rows: 2500, days: 12 });
  assert.match(r.summary, /只返回前 2000 行/);
});

test("upstream responses over the size cap are refused, by header or while streaming", async () => {
  const big = "x".repeat(2048);
  const declared: typeof fetch = async () =>
    new Response(JSON.stringify(big), { status: 200, headers: { "content-length": "999999999" } });
  const streamed: typeof fetch = async () => new Response(JSON.stringify(big), { status: 200 });
  const small: typeof fetch = async () => new Response(JSON.stringify({ data: [] }), { status: 200 });
  const c = { apiBase: "https://api.test", key: "k", secret: "s" };
  await assert.rejects(new ApiClient(c, declared, true, 1024).get("/x"), /超过/);
  await assert.rejects(new ApiClient(c, streamed, true, 1024).get("/x"), /超过/);
  assert.deepEqual(await new ApiClient(c, small, true, 1024).get("/x"), { data: [] });
});
