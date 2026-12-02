import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { loadConfig } from "../src/config.js";
import { makeContext, createServer, toolsFor } from "../src/server.js";
import { invokeTool } from "../src/tools/registry.js";
import { RAW_REPORT_TOOLS } from "../src/tools/raw-reports.js";
import { fakeApi } from "./fake-api.js";

const cfg = loadConfig({
  FEEDMOB_API_BASE: "https://api.test",
  FEEDMOB_KEY: "k",
  FEEDMOB_SECRET: "s",
  FEEDMOB_USER_EMAIL: "svc@feedmob.com",
});
const tool = (n: string) => RAW_REPORT_TOOLS.find((t) => t.name === n)!;
const call = (n: string, args: object, routes: Parameters<typeof fakeApi>[0]) => {
  const w = fakeApi(routes);
  return invokeTool(tool(n), args, makeContext(cfg, { fetchImpl: w.fetchImpl })).then((r) => ({ r, w }));
};

test("all 39 original read-only report tools are present, read-only, and names are unique", () => {
  const original = [
    "get_agency_conversion_metrics",
    "get_inmobi_report_ids",
    "check_inmobi_report_status",
    "get_inmobi_reports",
    "get_appsflyer_reports",
    "get_kochava_reports",
    "get_appsflyer_in_app_events_retarget_reports",
    "get_adops_reports",
    "get_possible_finance_singular_reports",
    "get_user_infos",
    "search_user_infos",
    "get_direct_spend_requests",
    "get_hubspot_tickets",
    "get_privacy_hawk_singular_reports",
    "get_koho_financial_singular_reports",
    "get_textnow_adjust_reports",
    "get_jampp_reports",
    "get_jampp_reports_geo",
    "get_direct_spend_job_stats",
    "get_apps",
    "get_adops_spend_check_reports",
    "get_agency_conversion_records",
    "get_smadex_report_ids",
    "check_smadex_report_status",
    "get_smadex_reports",
    "get_youappi_reports",
    "get_youappi_reports_geo",
    "get_kayzen_reports",
    "get_liftoff_report_ids",
    "check_liftoff_report_status",
    "get_liftoff_reports",
    "get_samsung_reports",
    "get_beeswax_reports",
    "get_remerge_reports",
    "get_remerge_reports_geo",
    "get_pubmatic_reports",
    "get_pubmatic_reports_geo",
    "get_appsflyer_cohort_revenues",
    "get_appsflyer_cohort_revenues_geo",
  ];
  assert.deepEqual(RAW_REPORT_TOOLS.map((t) => t.name).sort(), [...original].sort());
  assert.ok(RAW_REPORT_TOOLS.every((t) => !t.write));
  const all = toolsFor(cfg).map((t) => t.name);
  assert.equal(new Set(all).size, all.length, "no duplicate tool names");
});

test("arrays go out as key[] and the path matches the original", async () => {
  const { r, w } = await call(
    "get_appsflyer_reports",
    { start_date: "2026-11-09", end_date: "2026-11-09", click_url_ids: [1, 2] },
    { "GET /ai/api/appsflyer_reports": () => [200, { status: 200, data: [{ click_url_id: 1, install: 3 }] }] },
  );
  assert.equal(r.ok, true);
  assert.deepEqual(w.seen[0].query.getAll("click_url_ids[]"), ["1", "2"]);
  assert.equal(w.seen[0].query.get("start_date"), "2026-11-09");
});

test("required and at-least-one params are enforced before calling the API", async () => {
  const a = await call("get_jampp_reports", { start_date: "2026-11-09", end_date: "2026-11-09" }, {});
  assert.equal(a.r.ok, false);
  assert.equal(a.w.seen.length, 0);
  const b = await call("get_direct_spend_requests", {}, {});
  assert.match(b.r.summary, /至少提供/);
  assert.equal(b.w.seen.length, 0);
});

test("HTTP 200 with {error} is reported as an error, not as empty data", async () => {
  const { r } = await call(
    "get_kayzen_reports",
    { start_date: "2026-11-09", end_date: "2026-11-09" },
    { "GET /ai/api/kayzen_reports": () => [200, { error: 'key not found: "FEEDMOB_DATA_GATEWAY_ENDPOINT"' }] },
  );
  assert.equal(r.ok, false);
  assert.match(r.summary, /FEEDMOB_DATA_GATEWAY_ENDPOINT/);
});

test("partner report amounts are labelled USD (Beeswax Chime / YouAppi 2026-12-01)", async () => {
  const row = {
    click_url_id: 1,
    date: "2026-12-01",
    beeswax_campaign_name: "Chime_CTV",
    partner_net_spend: 274.28,
    apac_fee: 0,
  };
  const { r } = await call(
    "get_beeswax_reports",
    { start_date: "2026-12-01", end_date: "2026-12-01" },
    { "GET /ai/api/beeswax_reports": () => [200, [row]] },
  );
  assert.equal(r.ok, true, r.summary);
  assert.match(r.summary, /1 行；金额为美元（USD）/);
  assert.match(tool("get_beeswax_reports").description, /USD/);
  const youappi = await call(
    "get_youappi_reports",
    { start_date: "2026-12-01", end_date: "2026-12-01" },
    {
      "GET /ai/api/youappi_reports": () => [
        200,
        [{ click_url_id: 2, date: "2026-12-01", youappi_campaign_name: "Chime", partner_net_spend: 12.5 }],
      ],
    },
  );
  assert.match(youappi.r.summary, /金额为美元（USD）/);
  assert.match(tool("get_youappi_reports").description, /USD/);
  // No amounts, or rows that carry their own currency: no USD claim.
  const users = await call("get_user_infos", {}, { "GET /ai/api/user_infos": () => [200, [{ id: 1, name: "a" }]] });
  assert.doesNotMatch(users.r.summary, /USD/);
  const own = await call(
    "get_beeswax_reports",
    { start_date: "2026-12-01", end_date: "2026-12-01" },
    { "GET /ai/api/beeswax_reports": () => [200, [{ ...row, currency: "EUR" }]] },
  );
  assert.doesNotMatch(own.r.summary, /USD/);
});

test("large results are truncated with a note", async () => {
  const rows = Array.from({ length: 450 }, (_, i) => ({ i }));
  const { r } = await call("get_user_infos", {}, { "GET /ai/api/user_infos": () => [200, rows] });
  assert.match(r.summary, /450 行.*只返回前 300 行/);
  assert.equal((r.data as any).rows.length, 300);
});

test("Remerge rows sum by day and campaign, with country for geo", async () => {
  const rows = [
    {
      date: "2026-11-26",
      remerge_campaign_name: "A",
      click_url_id: 1,
      country_code: "PK",
      reward_rate: 1,
      partner_net_spend: 92.25,
    },
    {
      date: "2026-11-26",
      remerge_campaign_name: "A",
      click_url_id: 1,
      country_code: "PK",
      reward_rate: 1,
      partner_net_spend: 92.09,
    },
    {
      date: "2026-11-26",
      remerge_campaign_name: "B",
      click_url_id: 2,
      country_code: "PK",
      reward_rate: 1,
      partner_net_spend: 0,
    },
  ];
  for (const [name, path] of [
    ["get_remerge_reports", "/ai/api/remerge_reports"],
    ["get_remerge_reports_geo", "/ai/api/remerge_reports/geo"],
  ]) {
    const { r } = await call(
      name,
      { client_id: 189, start_date: "2026-11-26", end_date: "2026-11-26" },
      { [`GET ${path}`]: () => [200, rows] },
    );
    assert.match(r.summary, /2 行.*上游 3 行/);
    assert.deepEqual(
      (r.data as any[]).map((x) => x.partner_net_spend),
      [184.34, 0],
    );
  }
});

test("Remerge net applies reward_rate to the summed spend (Binance 2026-11-29)", async () => {
  // Real upstream shape: one campaign split over several rows, reward_rate 0.9.
  const row = (partner_net_spend: number) => ({
    click_url_id: 24178,
    date: "2026-11-29",
    remerge_campaign_name: "TH_APAC_Remerge_Android_Retargeting-Activation_ROAS_Evergreen_20260918",
    reward_rate: 0.9,
    partner_net_spend,
  });
  const { r } = await call(
    "get_remerge_reports",
    { client_id: 189, start_date: "2026-11-29", end_date: "2026-11-29" },
    { "GET /ai/api/remerge_reports": () => [200, { status: 200, data: [row(118.53), row(69.14)] }] },
  );
  assert.equal(r.ok, true, r.summary);
  const [out] = r.data as any[];
  assert.equal(out.spend_before_reward_rate, 187.67);
  assert.equal(out.partner_net_spend, 168.9); // 187.67 × 0.9 = 168.903
  assert.equal(out.reward_rate, 0.9);
  assert.match(r.summary, /reward_rate/);
});

test("unmapped Remerge rows with the same campaign stay separate (DiDi 2026-11-29: Android + iOS)", async () => {
  // Remerge UI split by app: Android 120.46, iOS 105.79. Admin returns no app field, only two unmapped rows.
  const unmapped = (partner_net_spend: number) => ({
    click_url_id: null,
    campaign_id: null,
    date: "2026-11-29",
    remerge_campaign_name: "JP_Programmatic_PAX_acq_performance_conversion_Feedmob_national",
    reward_rate: 1,
    partner_net_spend,
  });
  const mapped = {
    click_url_id: 23068,
    campaign_id: 4845,
    date: "2026-11-29",
    remerge_campaign_name: "JP_Programmatic_PAX_acq_performance_conversion_Feedmob_national_23068",
    reward_rate: 1,
    partner_net_spend: 0,
  };
  const { r } = await call(
    "get_remerge_reports",
    { client_id: 216, start_date: "2026-11-29", end_date: "2026-11-29" },
    {
      "GET /ai/api/remerge_reports": () => [
        200,
        { status: 200, data: [unmapped(120.46), unmapped(105.79), mapped, mapped] },
      ],
    },
  );
  assert.equal(r.ok, true, r.summary);
  assert.deepEqual(
    (r.data as any[]).map((x) => [x.click_url_id, x.partner_net_spend]),
    [
      [null, 120.46],
      [null, 105.79],
      [23068, 0],
    ],
  );
  assert.match(r.summary, /未映射的行逐行返回/);
});

test("Remerge retains separate countries and rejects conflicting mappings and invalid amounts", async () => {
  const base = {
    date: "2026-11-26",
    remerge_campaign_name: "A",
    country_code: "US",
    click_url_id: 1,
    reward_rate: 0.9,
    partner_net_spend: 0.1,
  };
  const args = { client_id: 189, start_date: "2026-11-26", end_date: "2026-11-26" };
  const path = "GET /ai/api/remerge_reports/geo";
  const a = await call("get_remerge_reports_geo", args, {
    [path]: () => [200, [base, { ...base, country_code: "CA", partner_net_spend: 0.2 }]],
  });
  assert.equal((a.r.data as any[]).length, 2);
  for (const other of [
    { ...base, click_url_id: 2 },
    { ...base, partner_net_spend: "invalid" },
    { ...base, country_code: null },
    { ...base, reward_rate: 1 },
  ]) {
    const { r } = await call("get_remerge_reports_geo", args, { [path]: () => [200, [base, other]] });
    assert.equal(r.ok, false);
  }
  for (const reward_rate of [undefined, null, 0, 1.5, "x"]) {
    const { r } = await call("get_remerge_reports_geo", args, { [path]: () => [200, [{ ...base, reward_rate }]] });
    assert.equal(r.ok, false, `reward_rate ${String(reward_rate)} must be rejected`);
  }
  const partial = await call("get_remerge_reports_geo", args, {
    [path]: () => [200, { data: [base], truncated: true }],
  });
  assert.equal(partial.r.ok, false);
});

test("MCP clients receive the spend-finding instructions at connect time", async () => {
  const server = createServer(cfg);
  const client = new Client({ name: "agent", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const ins = client.getInstructions() ?? "";
  assert.match(ins, /find_direct_spend/);
  assert.match(ins, /gross = net ÷ \(1 − margin\/100\)/);
  await client.close();
});
