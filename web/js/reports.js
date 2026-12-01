import { $, esc, money, num, daysAgo, empty, mustTool, toast, bars, tabs, localTime, state } from "./core.js";

/* ================= reports (stage 3) ================= */
export const reportTabs = $("view-reports").querySelector(".tabs");
tabs(reportTabs);
reportTabs.addEventListener("tab", (e) => {
  if (e.detail === "r-vendors" && !state.loaded.vendors) {
    state.loaded.vendors = true;
    loadVendors();
  }
});
$("rpStart").value = daysAgo(7);
$("rpEnd").value = daysAgo(1);
let reportMeta = {};
export async function loadReports() {
  try {
    const r = await mustTool("get_client_report_spend_report_names");
    reportMeta = Object.fromEntries(r.data.map((x) => [x.name, x]));
    $("rpName").innerHTML = r.data
      .map(
        (x) =>
          `<option value="${esc(x.name)}">${esc(x.admin_name ? (x.admin_name === x.name ? x.name : `${x.admin_name} · ${x.name}`) : `${x.name}（后台名称未确认）`)}</option>`,
      )
      .join("");
  } catch (e) {
    $("rpName").innerHTML = `<option>加载失败：${esc(e.message)}</option>`;
  }
}
$("rpForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if ($("rpBasis").value === "direct") {
    $("rpTiles").hidden = $("rpResult").hidden = $("rpCampPanel").hidden = $("rpMeta").hidden = true;
    await runCompare();
    return;
  }
  $("rpGo").disabled = true;
  try {
    const r = await mustTool("get_client_report_spends", {
      report_name: $("rpName").value,
      start_date: $("rpStart").value,
      end_date: $("rpEnd").value,
    });
    const d = r.data;
    $("rpTiles").hidden = $("rpResult").hidden = $("rpCampPanel").hidden = false;
    $("rpMeta").hidden = false;
    $("rpMeta").innerHTML =
      `后台名称：<b>${esc(d.admin_name || "未确认")}</b> · 接口名：<code>${esc(d.report_name)}</code> · 读取环境：${esc((state.status.readApiBase || "").replace(/^https?:\/\//, ""))} · ${esc(d.source_note)} · ${esc(d.currency_info.warning || `币种：${d.currency_info.currency || "未知"}`)} · ${esc(d.completeness_warning)}`;
    $("rpTotal").textContent = money(d.total_gross);
    $("rpRows").textContent = num(d.rows);
    $("rpVendors").textContent = d.by_vendor.length;
    $("rpClients").textContent = d.clients.join("、") || "—";
    bars(
      $("rpByDay"),
      d.by_day.map((x) => ({ label: x.key, value: x.gross })),
      money,
    );
    bars(
      $("rpByVendor"),
      d.by_vendor.map((x) => ({ label: x.key, value: x.gross })),
      money,
    );
    $("rpByCampaign").innerHTML = d.by_campaign.length
      ? d.by_campaign
          .map(
            (c) =>
              `<tr><td>${esc(c.key)}</td><td class="num">${esc(c.rows)}</td><td class="num">${money(c.gross)}</td></tr>`,
          )
          .join("")
      : empty(3, "没有数据");
    toast(r.summary);
  } catch (err) {
    toast(err.message);
  } finally {
    $("rpGo").disabled = false;
  }
});

/* ---- client report overview + reconciliation ---- */
$("ovStart").value = daysAgo(14);
$("ovEnd").value = daysAgo(1);
const HEALTH = { ok: ["ok", "完整"], gaps: ["warn", "有缺天"], empty: ["idle", "无数据"], error: ["err", "读取失败"] };
export async function loadReportHealth() {
  $("ovGo").disabled = true;
  $("ovMeta").textContent = "统计中…（逐个查询全部报表）";
  try {
    const r = await mustTool("get_client_report_overview", {
      start_date: $("ovStart").value,
      end_date: $("ovEnd").value,
    });
    const list = r.data.reports,
      c = (st) => list.filter((x) => x.status === st).length;
    $("ovTiles").hidden = $("ovPanel").hidden = false;
    $("ovCount").textContent = list.length;
    $("ovOk").textContent = c("ok");
    $("ovGaps").textContent = c("gaps");
    $("ovEmpty").textContent = c("empty");
    $("ovRows").innerHTML = list
      .map((x) => {
        const [cls, label] = HEALTH[x.status] || ["err", x.status];
        const miss =
          x.status === "error"
            ? x.error
            : x.missing_days.length > 6
              ? `${x.missing_days
                  .slice(0, 6)
                  .map((d) => d.slice(5))
                  .join("、")} 等 ${x.missing_days.length} 天`
              : x.missing_days.map((d) => d.slice(5)).join("、");
        return `<tr><td>${esc(x.admin_name || x.name)}${x.admin_name && x.admin_name !== x.name ? `<br><span class="muted mono" style="font-size:11.5px">${esc(x.name)}</span>` : ""}</td>
        <td><span class="pill ${cls}">${esc(label)}</span></td><td class="num">${esc(x.days_with_data)}/${esc(x.days_in_range)}</td><td class="mono" style="white-space:nowrap">${esc(x.latest_spend_date || "—")}</td>
        <td class="mono" style="white-space:nowrap">${esc(x.last_upload ? localTime(x.last_upload) : "—")}</td><td>${esc(miss || "—")}</td>
        <td style="font-size:12.5px">${esc(x.vendors.join("、") || "—")}</td><td class="num">${x.rows ? money(x.total_gross) : "—"}</td>
        <td>${x.rows ? `<button type="button" data-open="${esc(x.name)}">对账</button>` : ""}</td></tr>`;
      })
      .join("");
    $("ovRows")
      .querySelectorAll("[data-open]")
      .forEach((b) =>
        b.addEventListener("click", () => openReport(b.dataset.open, $("ovStart").value, $("ovEnd").value)),
      );
    $("ovMeta").textContent =
      `${r.summary} · 日期覆盖不代表数据完整；币种及分页需核实 · ${(r.ms / 1000).toFixed(1)} 秒`;
  } catch (e) {
    $("ovMeta").textContent = e.message;
    toast("统计失败");
  } finally {
    $("ovGo").disabled = false;
  }
}
$("ovForm").addEventListener("submit", (e) => {
  e.preventDefault();
  loadReportHealth();
});
async function openReport(name, start, end) {
  reportTabs.querySelector('[data-tab="r-internal"]').click();
  if (!Object.keys(reportMeta).length) await loadReports();
  $("rpName").value = name;
  $("rpStart").value = start;
  $("rpEnd").value = end;
  $("rpForm").requestSubmit();
  runCompare();
}
let chimeGeneration = 0;
const clearChime = () => {
  chimeGeneration++;
  $("chimeStatus").textContent = "";
  $("chimeOutput").textContent = "";
};
$("chimeFiles").addEventListener("change", clearChime);
$("chimeDate").addEventListener("change", () => {
  clearChime();
  const date = $("chimeDate").value,
    link = $("chimeExport");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !$("chimeDate").validity.valid) {
    link.hidden = true;
    link.removeAttribute("href");
    return;
  }
  const [year, month, day] = date.split("-");
  const url = new URL("https://client-reports.feedmob.com/chime_agency_spend_reports/export.zip");
  url.searchParams.set("end_date", `${month}/${day}/${year}`);
  link.href = url.href;
  link.hidden = false;
});
$("chimeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const generation = ++chimeGeneration;
  $("chimeStatus").textContent = "检查中…";
  $("chimeOutput").textContent = "";
  try {
    const selected = [...$("chimeFiles").files],
      target_date = $("chimeDate").value;
    if (
      !selected.length ||
      selected.length > 10 ||
      selected.some((f) => !/\.csv$/i.test(f.name)) ||
      selected.reduce((n, f) => n + f.size, 0) > 800000
    )
      throw new Error("请选择 1 到 10 个 CSV，总计不超过 800 KB");
    const files = await Promise.all(selected.map(async (f) => ({ name: f.name, csv_text: await f.text() })));
    if (generation !== chimeGeneration) return;
    const response = await fetch("/api/chime/preflight", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target_date, files }),
    });
    const data = await response.json();
    if (generation !== chimeGeneration) return;
    if (!response.ok) throw new Error(data.error || "预检失败");
    $("chimeStatus").textContent = `已检查 ${data.rows} 行，发现 ${data.issue_count} 项待核实；这不是发送或业务验收。`;
    $("chimeOutput").textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    if (generation === chimeGeneration) $("chimeStatus").textContent = err.message;
  }
});
let cmpData = null;
const CMP = {
  match: ["ok", "一致"],
  diff: ["warn", "金额不同"],
  missing_in_report: ["err", "报表缺失"],
  missing_in_direct: ["idle", "direct 缺失"],
  outside_report_scope: ["warn", "报表范围待确认"],
};
function renderCompareRows() {
  if (!cmpData) return;
  const rows =
    $("cmpAll").checked || !cmpData.currency_info.currency
      ? cmpData.rows
      : cmpData.rows.filter((x) => x.status !== "match");
  $("cmpRows").innerHTML = rows.length
    ? rows
        .map(
          (
            x,
          ) => `<tr><td class="mono">${esc(x.date)}</td><td class="mono" title="${esc(x.campaign_name)}">${esc(x.click_url_id)}</td><td>${esc(x.vendor_name)}</td>
    <td class="num">${money(x.report_gross)}</td><td class="num">${money(x.direct_gross)}</td><td class="num${x.diff > 0 && cmpData.currency_info.currency ? " neg" : ""}">${x.diff == null || !cmpData.currency_info.currency ? "—" : money(-x.diff)}</td>
    <td>${esc(x.report_rows)} / ${esc(x.direct_rows)}</td><td><span class="pill ${CMP[x.status][0]}">${!cmpData.currency_info.currency && ["match", "diff"].includes(x.status) ? "币种待核实" : CMP[x.status][1]}</span></td></tr>`,
        )
        .join("")
    : empty(8, "没有差异");
}
async function runCompare() {
  const btn = $("rpCompare");
  btn.disabled = true;
  $("cmpPanel").hidden = false;
  $("cmpMeta").textContent = "对账中…";
  cmpData = null;
  $("cmpCounts").innerHTML = $("cmpByUrl").innerHTML = $("cmpRows").innerHTML = "";
  try {
    const rawScope = $("rpScope").value.trim();
    const parts = rawScope ? rawScope.split(/[\s,，]+/) : [];
    if (parts.some((x) => !/^\d+$/.test(x) || !Number.isSafeInteger(Number(x)) || Number(x) <= 0))
      throw new Error("额外对照范围只能填写正整数 Click URL ID");
    const r = await mustTool("compare_client_report_with_direct_spend", {
      report_name: $("rpName").value,
      start_date: $("rpStart").value,
      end_date: $("rpEnd").value,
      ...(parts.length ? { click_url_ids: parts.map(Number) } : {}),
    });
    cmpData = r.data;
    const d = r.data;
    if (!d.counts) {
      $("cmpCounts").innerHTML = "";
      $("cmpByUrl").innerHTML = empty(8, r.summary);
      $("cmpRows").innerHTML = "";
      $("cmpMeta").textContent = "";
      return;
    }
    $("cmpCounts").innerHTML =
      Object.entries(d.counts)
        .filter(([k]) => d.currency_info.currency || !["match", "diff"].includes(k))
        .map(([k, n]) => `<span class="pill ${CMP[k][0]}">${CMP[k][1]} ${esc(n)}</span>`)
        .join(" ") +
      (d.currency_info.currency
        ? ` <span class="muted" style="font-size:12.5px">日报 gross ${money(d.totals.report_gross)} · 后台 gross ${money(d.totals.direct_gross)} · 总差额（后台 − 日报）${d.totals.report_gross == null || d.totals.direct_gross == null ? "—" : money(d.totals.direct_gross - d.totals.report_gross)} · 日报缺记录部分 ${money(d.totals.missing_in_report_gross)} · 后台缺记录部分（后台 − 日报）${money(-d.rows.filter((x) => x.status === "missing_in_direct").reduce((s, x) => s + x.report_gross, 0))} · 双方有记录的金额差（后台 − 日报）${money(d.rows.filter((x) => x.status === "diff").reduce((s, x) => s - x.diff, 0))} · 容差内差额 ${money(d.rows.filter((x) => x.status === "match").reduce((s, x) => s - x.diff, 0))} · 归属待确认部分 ${money(d.totals.outside_report_scope_gross)}</span>`
        : ' <span class="muted">币种未确认，隐藏差额和金额一致性判断。</span>');
    $("cmpByUrl").innerHTML = d.by_click_url
      .map((b) => {
        const diff = b.report_gross == null || b.direct_gross == null ? null : b.direct_gross - b.report_gross;
        return `<tr><td class="mono">${esc(b.click_url_id)}${b.report_membership === "unconfirmed" ? ' <span class="pill warn">归属待确认</span>' : ""}</td><td>${esc(b.vendor_name)}</td><td>${esc(b.campaign_name)}</td><td class="num">${money(b.report_gross)}</td><td class="num">${money(b.direct_gross)}</td>
        <td class="num${diff < 0 ? " neg" : ""}">${diff == null || !d.currency_info.currency ? "—" : money(diff)}</td><td class="num">${d.currency_info.currency ? `${esc(b.diff_days)} 天` : "—"}</td><td>${b.missing_in_report.length ? `<span class="pill err">${b.missing_in_report.length} 天</span> ${esc(b.missing_in_report.map((x) => x.slice(5)).join("、"))}` : "—"}</td></tr>`;
      })
      .join("");
    renderCompareRows();
    $("cmpMeta").textContent =
      `${d.start_date} ~ ${d.end_date} · ${d.scope.warning} · ${d.currency_info.warning || `币种：${d.currency_info.currency || "未知"}`} · ${d.completeness_warning} · ${r.ms} ms`;
  } catch (e) {
    $("cmpMeta").textContent = e.message;
    toast("对账失败");
  } finally {
    btn.disabled = false;
  }
}
$("rpCompare").addEventListener("click", runCompare);
$("cmpAll").addEventListener("change", renderCompareRows);

$("vrStart").value = daysAgo(14);
$("vrEnd").value = daysAgo(1);
async function vendorReport(compare) {
  $("vrSummary").textContent = "查询中…";
  $("vrResult").hidden = true;
  try {
    const args = { partner: $("vrPartner").value, start_date: $("vrStart").value, end_date: $("vrEnd").value };
    if ($("vrClient").value) args.client_id = Number($("vrClient").value);
    if ($("vrIds").value.trim()) args.report_ids = JSON.parse($("vrIds").value);
    if (compare) {
      if ($("vrScope").value.trim())
        args.click_url_ids = $("vrScope")
          .value.split(",")
          .map((x) => x.trim())
          .filter(Boolean);
      if ($("vrTolerance").value !== "") args.tolerance = Number($("vrTolerance").value);
    }
    const result = await mustTool(
      compare ? "compare_vendor_report_with_direct_spend" : "get_vendor_report_overview",
      args,
    );
    $("vrSummary").textContent = result.summary;
    $("vrOutput").textContent = JSON.stringify(result.data, null, 2);
    $("vrResult").hidden = false;
  } catch (e) {
    $("vrSummary").textContent = e.message;
  }
}
$("vrForm").addEventListener("submit", (e) => {
  e.preventDefault();
  vendorReport(false);
});
$("vrCompare").addEventListener("click", () => vendorReport(true));

let vendors = [],
  vdFilter = { status: "", type: "" };
async function loadVendors() {
  try {
    const r = await mustTool("get_vendors");
    vendors = r.data.rows;
    renderVendorChips(r.data);
    renderVendors();
  } catch (e) {
    $("vdRows").innerHTML = empty(5, e.message, true);
  }
}
function renderVendorChips(d) {
  const chips = (el, key, counts) => {
    el.innerHTML =
      `<button type="button" class="chip" data-v="" aria-pressed="true">全部${key === "status" ? "状态" : "类型"}</button>` +
      Object.entries(counts)
        .map(
          ([k, n]) =>
            `<button type="button" class="chip" data-v="${esc(k)}" aria-pressed="false">${esc(k)} <b>${esc(n)}</b></button>`,
        )
        .join("");
    el.querySelectorAll(".chip").forEach((c) =>
      c.addEventListener("click", () => {
        el.querySelectorAll(".chip").forEach((x) => x.setAttribute("aria-pressed", String(x === c)));
        vdFilter[key] = c.dataset.v;
        renderVendors();
      }),
    );
  };
  chips($("vdStatus"), "status", d.by_status);
  chips($("vdType"), "type", d.by_type);
}
function renderVendors() {
  const q = $("vdQ").value.trim().toLowerCase();
  const rows = vendors.filter(
    (v) =>
      (!q || v.vendor_name.toLowerCase().includes(q)) &&
      (!vdFilter.status || v.status === vdFilter.status) &&
      (!vdFilter.type || v.vendor_type === vdFilter.type),
  );
  $("vdMeta").textContent = `${rows.length} / ${vendors.length} 个渠道`;
  const cls = { running: "ok", paused: "idle", archived: "idle", onboarding: "warn" };
  $("vdRows").innerHTML = rows.length
    ? rows
        .map(
          (
            v,
          ) => `<tr><td class="num mono">${esc(v.id)}</td><td>${esc(v.vendor_name)}${v.for_test ? ' <span class="pill warn">测试</span>' : ""}</td>
    <td><span class="pill ${cls[v.status] || "idle"}">${esc(v.status)}</span></td><td>${esc(v.vendor_type)}</td><td class="mono">${esc((v.created_at || "").slice(0, 10))}</td></tr>`,
        )
        .join("")
    : empty(5, "没有匹配的渠道");
}
$("vdQ").addEventListener("input", renderVendors);

export async function queryCampaigns() {
  const client = $("cpClient").value.trim();
  if (!client) {
    toast("请填 Client ID");
    return;
  }
  $("cpMeta").textContent = "查询中…";
  try {
    const r = await mustTool("get_campaigns", { client_id: Number(client), include_archived: $("cpArchived").checked });
    const d = r.data;
    $("cpOs").innerHTML = Object.entries(d.by_os)
      .map(([k, n]) => `<span class="chip">${esc(k)} <b>${esc(n)}</b></span>`)
      .join("");
    $("cpRows").innerHTML = d.rows.length
      ? d.rows
          .map(
            (c) => `<tr><td class="num mono">${esc(c.id)}</td><td>${esc(c.name)}</td><td>${esc(c.os)}</td>
      <td><span class="pill ${c.status === "normal" ? "ok" : "idle"}">${esc(c.status)}</span></td><td>${c.agency ? "是" : ""}</td><td class="mono">${esc((c.created_at || "").slice(0, 10))}</td></tr>`,
          )
          .join("")
      : empty(6, "这个客户没有 campaign");
    $("cpMeta").textContent = `${r.summary} · ${r.ms} ms`;
  } catch (e) {
    $("cpRows").innerHTML = empty(6, e.message, true);
    $("cpMeta").textContent = "查询失败";
  }
}
$("cpForm").addEventListener("submit", (e) => {
  e.preventDefault();
  queryCampaigns();
});
