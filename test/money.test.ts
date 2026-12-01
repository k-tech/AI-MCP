import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { makeContext } from "../src/server.js";
import { invokeTool } from "../src/tools/registry.js";
import { round2, toCents, withinTolerance } from "../src/tools/schemas.js";
import { getClientReportOverview, compareClientReport } from "../src/tools/report-overview.js";
import { compareVendorReport } from "../src/tools/vendor-reports.js";
import { mapLimit } from "../src/tools/concurrency.js";
import { fakeApi } from "./fake-api.js";

const cfg = loadConfig({
  FEEDMOB_API_BASE: "https://api.test",
  FEEDMOB_KEY: "k",
  FEEDMOB_SECRET: "s",
  FEEDMOB_USER_EMAIL: "a@feedmob.com",
});

test("round2 rounds half-cents away from zero on the decimal value", () => {
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(7 * 0.145), 1.02);
  assert.equal(round2(-0.125), -0.13);
  assert.equal(round2(0.125), 0.13);
  assert.equal(round2(2.675), 2.68);
  assert.equal(round2(12.344), 12.34);
  assert.equal(round2(0), 0);
  assert.equal(toCents(1234.565), 123457);
});

test("tolerance applies to the exact difference, identically for every comparison", () => {
  assert.equal(withinTolerance(12.01, 12), true); // float noise: 0.009999999999999787
  assert.equal(withinTolerance(12.011, 12), false);
  assert.equal(withinTolerance(10.014, 10), false);
  assert.equal(withinTolerance(10.5, 10, 0.5), true);
});

test("client and vendor comparisons agree on a 0.014 difference", async () => {
  const day = "2026-11-01";
  const client = fakeApi({
    "GET /ai/api/client_report_spends": () => [
      200,
      { data: [{ click_url_id: 1, spend_date: day, gross_spend: 10.014, vendor_name: "V", campaign_name: "C" }] },
    ],
    "GET /ai/api/direct_spends": () => [
      200,
      { data: [{ click_url_id: 1, date: day, campaign_name: "C", feedmob_net_spend: 10, feedmob_gross_spend: 10 }] },
    ],
  });
  const c = await invokeTool(
    compareClientReport,
    { report_name: "R", start_date: day, end_date: day },
    makeContext(cfg, { fetchImpl: client.fetchImpl }),
  );
  assert.deepEqual(
    (c.data as any).rows.map((r: any) => r.status),
    ["diff"],
  );
  const vendor = fakeApi({
    "GET /ai/api/samsung_reports": () => [
      200,
      [{ date: day, partner_net_spend: 10.014, samsung_content_id: "A", click_url_id: 1 }],
    ],
    "GET /ai/api/direct_spends": () => [200, [{ click_url_id: 1, date: day, feedmob_net_spend: 10 }]],
  });
  const v = await invokeTool(
    compareVendorReport,
    { partner: "samsung", start_date: day, end_date: day },
    makeContext(cfg, { fetchImpl: vendor.fetchImpl }),
  );
  assert.deepEqual(
    (v.data as any).rows.map((r: any) => r.status),
    ["diff"],
  );
});

test("vendor comparison ignores the currency of direct rows outside its scope", async () => {
  const day = "2026-11-01";
  const w = fakeApi({
    "GET /ai/api/samsung_reports": () => [
      200,
      [{ date: day, partner_net_spend: 5, samsung_content_id: "A", click_url_id: 1, currency: "USD" }],
    ],
    // the upstream also returned a row for another URL in a different currency; it is out of scope
    "GET /ai/api/direct_spends": () => [
      200,
      [
        { click_url_id: 1, date: day, feedmob_net_spend: 5, currency: "USD" },
        { click_url_id: 99, date: day, feedmob_net_spend: 1, currency: "EUR" },
      ],
    ],
  });
  const r = await invokeTool(
    compareVendorReport,
    { partner: "samsung", start_date: day, end_date: day },
    makeContext(cfg, { fetchImpl: w.fetchImpl }),
  );
  assert.equal(r.ok, true, r.summary);
  assert.equal((r.data as any).currency_info.currency, "USD");
});

test("overview lists an unreadable report as error and still reports the others", async () => {
  const w = fakeApi({
    "GET /ai/api/client_report_spends/report_names": () => [200, { data: ["Good", "Broken"] }],
    "GET /ai/api/client_report_spends": (u) =>
      u.searchParams.get("report_name") === "Broken"
        ? [200, { data: [{ click_url_id: 1, spend_date: "2026-11-01", gross_spend: 1 }], has_more: true }]
        : [200, { data: [{ click_url_id: 1, spend_date: "2026-11-01", gross_spend: 3, vendor_name: "V" }] }],
  });
  const r = await invokeTool(
    getClientReportOverview,
    { start_date: "2026-11-01", end_date: "2026-11-01" },
    makeContext(cfg, { fetchImpl: w.fetchImpl }),
  );
  assert.equal(r.ok, true);
  const byName = Object.fromEntries((r.data as any).reports.map((x: any) => [x.name, x]));
  assert.equal(byName.Good.status, "ok");
  assert.equal(byName.Good.total_gross, 3);
  assert.equal(byName.Broken.status, "error");
  assert.match(byName.Broken.error, /分页/);
  assert.match(r.summary, /读取失败 1 份/);
});

test("mapLimit keeps order and never exceeds the limit", async () => {
  let active = 0,
    peak = 0;
  const out = await mapLimit([5, 1, 3, 2, 4], 2, async (n) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, n));
    active--;
    return n * 10;
  });
  assert.deepEqual(out, [50, 10, 30, 20, 40]);
  assert.equal(peak, 2);
  assert.deepEqual(await mapLimit([], 3, async () => 1), []);
});
