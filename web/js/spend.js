import { $, esc, money, pct, isoDay, daysAgo, empty, callTool, mustTool, toast, tabs, state } from "./core.js";

/* ================= spend & rate (stage 2) ================= */
$("spStart").value = daysAgo(10);
$("spEnd").value = daysAgo(1);
const parseIds = (s) =>
  s
    .split(/[\s,，]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
export async function querySpend() {
  const ids = parseIds($("spClick").value),
    client = $("spClient").value.trim();
  const start = $("spStart").value,
    end = $("spEnd").value;
  if (!ids.length && !client) {
    toast("请填 Click URL ID 或 Client ID");
    return;
  }
  $("spGo").disabled = true;
  $("spMeta").textContent = "查询中…";
  try {
    const sp = await mustTool("get_direct_spends", {
      start_date: start,
      end_date: end,
      ...(ids.length ? { click_url_ids: ids } : {}),
      ...(client ? { client_id: Number(client) } : {}),
    });
    const d = sp.data;
    const rateIds = ids.length ? ids : d.by_click_url.slice(0, 50).map((x) => x.click_url_id);
    let rates = { periods: [], rows: [] };
    if (rateIds.length)
      rates = (await mustTool("get_click_url_histories", { click_url_ids: rateIds, start_date: start, end_date: end }))
        .data;
    $("spTiles").hidden = $("spResult").hidden = $("spDailyPanel").hidden = false;
    $("spNet").textContent = money(d.totals.net);
    $("spGross").textContent = money(d.totals.gross);
    $("spMargin").textContent = d.totals.gross ? pct((1 - d.totals.net / d.totals.gross) * 100) : "—";
    $("spCount").textContent = `${d.by_click_url.length} / ${d.totals.days ?? new Set(d.rows.map((r) => r.date)).size}`;
    $("spByUrl").innerHTML = d.by_click_url.length
      ? d.by_click_url
          .map(
            (u) => `<tr><td class="mono">${esc(u.click_url_id)}</td><td>${esc(u.campaign_name)}</td>
      <td class="num">${esc(u.days)}</td><td class="num">${money(u.net)}</td><td class="num">${money(u.gross)}</td><td class="num">${pct(u.margin_pct)}</td></tr>`,
          )
          .join("")
      : empty(6, "这段时间没有 spend");
    $("spPeriods").innerHTML = rates.periods.length
      ? rates.periods
          .map(
            (
              p,
            ) => `<tr><td class="mono">${esc(p.click_url_id)}</td><td class="mono">${esc(p.from)}</td><td class="mono">${esc(p.to)}</td>
      <td class="num">${esc(p.net_cpi)}</td><td class="num">${esc(p.gross_cpi)}</td><td class="num">${esc(p.margin ?? "N/A")}</td></tr>`,
          )
          .join("")
      : empty(6, "没有单价记录");
    const rateBy = new Map(rates.rows.map((r) => [`${r.click_url_id}|${r.date}`, r]));
    const daily = [...d.rows].sort((a, b) => b.date.localeCompare(a.date) || a.click_url_id - b.click_url_id);
    $("spDaily").innerHTML = daily.length
      ? daily
          .map((r) => {
            const rt = rateBy.get(`${r.click_url_id}|${r.date}`) || {};
            return `<tr><td class="mono">${esc(r.date)}</td><td class="mono" title="${esc(r.campaign_name)}">${esc(r.click_url_id)}</td><td class="num">${money(r.feedmob_net_spend)}</td>
        <td class="num">${money(r.feedmob_gross_spend)}</td><td class="num">${esc(rt.net_cpi ?? "—")}</td><td class="num">${esc(rt.gross_cpi ?? "—")}</td><td class="num">${esc(rt.margin ?? "—")}</td></tr>`;
          })
          .join("")
      : empty(7, "没有明细");
    $("spMeta").textContent = `${sp.summary} · ${sp.ms} ms`;
  } catch (e) {
    $("spMeta").textContent = e.message;
    toast("查询失败");
  } finally {
    $("spGo").disabled = false;
  }
}
$("spendForm").addEventListener("submit", (e) => {
  e.preventDefault();
  querySpend();
});

// ---- write forms ----
tabs($("view-spend").querySelector(".tabs"));
$("view-spend")
  .querySelector(".tabs")
  .addEventListener("tab", () => {
    $("writeConfirm").innerHTML = "";
  });
function formArgs(form) {
  const args = {};
  for (const [k, v0] of new FormData(form).entries()) {
    const v = String(v0).trim();
    if (!v) continue;
    if (k === "prices") {
      args.prices = v
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [spend_date, net_cpi, gross_cpi, margin] = line.split(/\s*[,，\t]\s*/);
          return { spend_date, net_cpi, gross_cpi, margin };
        });
    } else if (k === "click_url_id" || k === "id") args[k] = Number(v);
    else args[k] = v;
  }
  return args;
}
function renderConfirm(tool, args, extra = "") {
  const can = state.status.writeEnabled;
  $("writeConfirm").innerHTML = `<div class="confirm"><h3>确认要调用 ${esc(tool)}？</h3>${extra}
    <pre class="code">${esc(JSON.stringify(args, null, 2))}</pre>
    <p style="font-size:13px">这会修改 <b>${esc((state.status.writeApiBase || state.status.apiBase || "").replace(/^https?:\/\//, ""))}</b> 上的数据（写入环境），审计备注里会记下你的邮箱。上面查询看到的数据来自读取环境 ${esc((state.status.readApiBase || "").replace(/^https?:\/\//, ""))}，两者不同时，记录可能对不上。</p>
    <div class="row-actions"><button class="primary" type="button" id="wGo" ${can ? "" : "disabled"}>${can ? "确认提交" : "写入未开启，不能提交"}</button><button type="button" id="wCancel">取消</button></div>
    <div id="wResult"></div></div>`;
  $("wCancel").onclick = () => {
    $("writeConfirm").innerHTML = "";
  };
  $("wGo").onclick = async () => {
    $("wGo").disabled = true;
    $("wResult").innerHTML = `<p class="muted">提交中…</p>`;
    try {
      const r = await callTool(tool, args);
      if (!r.ok && r.data?.confirmation_required) {
        const warns = (r.data.warnings || [])
          .map((w) => `<li><b>${esc(w.title || "")}</b> ${esc(w.content || w.message || JSON.stringify(w))}</li>`)
          .join("");
        renderConfirm(
          tool,
          { ...args, confirm: true },
          `<p class="notice">API 返回了警告，<b>上一次提交没有保存任何修改</b>。看完下面的警告，确认没问题再提交。</p><ul>${warns}</ul>`,
        );
        return;
      }
      $("wResult").innerHTML =
        `<p>${r.ok ? '<span class="pill ok">成功</span>' : '<span class="pill err">失败</span>'} ${esc(r.summary)}</p>${r.data ? `<pre class="code">${esc(JSON.stringify(r.data, null, 2))}</pre>` : ""}`;
      if (!r.ok)
        $("wResult").insertAdjacentHTML(
          "beforeend",
          `<p class="notice">操作未确认；请先核实写入环境，不要自动重试。</p>`,
        );
      if (r.ok) {
        toast("写入请求已成功，请核对读回状态");
        if (tool === "update_direct_spend") {
          $("wResult").insertAdjacentHTML(
            "beforeend",
            `<p class="notice">${esc(r.data?.readback?.message || "请在写入环境核实。")} 外部 Admin 页面如仍显示旧值，请手动刷新。</p>`,
          );
          if (
            state.status.readApiBase === state.status.writeApiBase &&
            (parseIds($("spClick").value).length || $("spClient").value.trim())
          )
            await querySpend();
        }
      }
    } catch (e) {
      $("wResult").innerHTML =
        `<p style="color:var(--err)">${esc(e.message)}；请求结果未确认，请先核实，勿重复提交。</p>`;
    }
  };
}
["w-create", "w-update"].forEach((id) =>
  $(id).addEventListener("submit", (e) => {
    e.preventDefault();
    renderConfirm(e.currentTarget.dataset.tool, formArgs(e.currentTarget));
  }),
);

/* ---- auto-find spend for the create form ---- */
$("supFile").addEventListener("change", async () => {
  const file = $("supFile").files[0];
  if (!file) return;
  if (file.size > 100000) {
    $("supSummary").textContent = "CSV 文件超过 100,000 字节";
    $("supCsv").value = "";
    return;
  }
  $("supCsv").value = await file.text();
  $("supSummary").textContent = "已读取 CSV 文件，请核对字段和映射。";
});
$("suppliedForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("supSummary").textContent = "检查中…";
  $("supOutput").textContent = "";
  try {
    const filters = $("supFilters").value.trim();
    const mapping = filters
      ? {
          basis: $("supBasis").value.trim(),
          filters: JSON.parse(filters),
          ...($("supMapStart").value ? { effective_from: $("supMapStart").value } : {}),
          ...($("supMapEnd").value ? { effective_to: $("supMapEnd").value } : {}),
        }
      : undefined;
    const ledger =
      $("supLedgerCurrency").value.trim() || $("supLedgerBasis").value.trim()
        ? { currency: $("supLedgerCurrency").value.trim(), basis: $("supLedgerBasis").value.trim() }
        : undefined;
    const sourceCurrencyPresent =
      $("supSourceCurrency").value.trim() ||
      $("supSourceCurrencyBasis").value.trim() ||
      $("supNoCurrencyColumn").checked;
    const source_currency = sourceCurrencyPresent
      ? {
          currency: $("supSourceCurrency").value.trim(),
          basis: $("supSourceCurrencyBasis").value.trim(),
          no_currency_column: $("supNoCurrencyColumn").checked,
        }
      : undefined;
    const rulePresent = ["supMargin", "supRuleCurrency", "supRuleStart", "supRuleEnd", "supRuleBasis"].some((id) =>
      $(id).value.trim(),
    );
    if (
      rulePresent &&
      ["supMargin", "supRuleCurrency", "supRuleStart", "supRuleEnd", "supRuleBasis"].some((id) => !$(id).value.trim())
    )
      throw new Error("计费规则字段不完整：请填写 margin、币种、生效起止日和依据");
    const billing_rule = rulePresent
      ? {
          type: "margin_on_gross",
          margin_percent: Number($("supMargin").value),
          currency: $("supRuleCurrency").value.trim(),
          effective_from: $("supRuleStart").value,
          effective_to: $("supRuleEnd").value,
          basis: $("supRuleBasis").value.trim(),
        }
      : undefined;
    const columns = { date: $("supDay").value.trim(), net: $("supNet").value.trim() };
    if ($("supCurrency").value.trim()) columns.currency = $("supCurrency").value.trim();
    if ($("supGross").value.trim()) columns.gross = $("supGross").value.trim();
    if ($("supId").value.trim()) columns.click_url_id = $("supId").value.trim();
    const r = await mustTool("preview_supplied_spend_report", {
      click_url_id: Number($("supUrl").value),
      spend_date: $("supDate").value,
      source_name: $("supSource").value,
      csv_text: $("supCsv").value,
      columns,
      date_format: $("supDateFormat").value,
      ...(mapping ? { mapping } : {}),
      ...(source_currency ? { source_currency } : {}),
      ...(ledger ? { ledger } : {}),
      ...(billing_rule ? { billing_rule } : {}),
      check_existing: true,
    });
    $("supSummary").textContent = r.summary;
    $("supOutput").textContent = JSON.stringify(r.data, null, 2);
  } catch (err) {
    $("supSummary").textContent = err.message;
  }
});
$("spFind").addEventListener("click", async () => {
  const form = $("w-create"),
    get = (n) => form.querySelector(`[name=${n}]`);
  const id = Number(get("click_url_id").value.trim()),
    day = get("spend_date").value;
  if (!Number.isInteger(id) || id <= 0 || !day) {
    toast("先填 Click URL ID 和日期");
    return;
  }
  const box = $("spFindResult"),
    btn = $("spFind");
  btn.disabled = true;
  box.innerHTML = `<p class="muted" style="font-size:13px">查找中…（会查已有记录、AppsFlyer/Kochava、内部 report 和后台任务）</p>`;
  try {
    const r = await mustTool("find_direct_spend", { click_url_id: id, spend_date: day });
    const f = r.data,
      pill = { ready: "ok", partial: "warn", not_found: "err", exists: "idle", source_error: "err" }[f.status] || "err",
      label =
        {
          ready: "找到了",
          partial: "只找到一部分",
          not_found: "没找到",
          exists: "已有记录",
          source_error: "数据源出错",
        }[f.status] || esc(f.status);
    const fill = f.status === "ready" || f.status === "partial";
    const side = (name, s) =>
      `<tr><td>${name}</td><td class="num">${esc(s.value ?? "—")}</td><td>${esc(s.how)}</td></tr>`;
    box.innerHTML = `<div class="confirm" style="border-color:var(--line);background:var(--sunk)">
      <p><span class="pill ${pill}">${label}</span> ${esc(f.advice)}</p>
      ${!fill ? "" : `<div class="tbl-wrap"><table><thead><tr><th></th><th class="num">金额</th><th>怎么来的</th></tr></thead><tbody>${side("Gross", f.gross)}${side("Net", f.net)}</tbody></table></div>`}
      ${f.job ? `<p class="muted" style="font-size:12.5px">后台任务 ${esc(f.job.name)}：gross 来自“${esc(f.job.gross_source)}”，net 来自“${esc(f.job.net_source)}”</p>` : ""}
      ${f.rate ? `<p class="muted" style="font-size:12.5px">当天单价：net CPI ${f.rate.net_cpi === -1 ? "动态" : esc(f.rate.net_cpi)} / gross CPI ${f.rate.gross_cpi === -1 ? "动态" : esc(f.rate.gross_cpi)} / margin ${esc(f.rate.margin ?? "动态")}${f.rate.margin == null ? "" : "%"}，计费方式 ${esc(f.rate.client_paid_action || "")} / ${esc(f.rate.vendor_paid_action || "")}</p>` : ""}</div>`;
    if (f.gross.value !== null && fill) get("gross_spend").value = f.gross.value;
    if (f.net.value !== null && fill) get("net_spend").value = f.net.value;
    if (f.proposal?.installs_count !== undefined) get("installs_count").value = f.proposal.installs_count;
    if (fill) {
      if (!get("audit_comment").value.trim())
        get("audit_comment").value = `自动查找：gross = ${f.gross.how}；net = ${f.net.how}`.slice(0, 480);
      toast(f.status === "ready" ? "已填好金额，核对后点“预览”" : "只填了一项，另一项需要你补上");
    }
  } catch (e) {
    box.innerHTML = `<p style="color:var(--err);font-size:13px">${esc(e.message)}</p>`;
  } finally {
    btn.disabled = false;
  }
});

/* ---- historical price editor (table of inputs) ---- */
const pcRows = $("pcRows"),
  yday = daysAgo(1);
$("pcStart").value = daysAgo(7);
$("pcEnd").value = yday;
$("pcStart").max = $("pcEnd").max = yday;
const normRate = (v) => (/^n\/a$/i.test(String(v).trim()) ? "N/A" : String(v).trim());
const rateFromApi = (v) => (v === null || v === undefined || Number(v) === -1 ? "N/A" : String(v));
function syncPcEmpty() {
  $("pcEmpty").hidden = pcRows.children.length > 0;
}
function addPriceRow(v = {}) {
  const tr = document.createElement("tr");
  tr.innerHTML = `<td><input type="date" class="pc-date" max="${yday}" value="${esc(v.date || "")}" aria-label="日期"></td>
    <td><input class="pc-net" inputmode="decimal" placeholder="1.1 或 N/A" value="${esc(v.net ?? "")}" aria-label="Net CPI"></td>
    <td><input class="pc-gross" inputmode="decimal" placeholder="3 或 N/A" value="${esc(v.gross ?? "")}" aria-label="Gross CPI"></td>
    <td><input class="pc-margin" inputmode="decimal" placeholder="63 或 N/A" value="${esc(v.margin ?? "")}" aria-label="Margin %"></td>
    <td><button type="button" aria-label="删除这一行">删除</button></td>`;
  tr.querySelector("button").onclick = () => {
    tr.remove();
    syncPcEmpty();
  };
  pcRows.appendChild(tr);
  syncPcEmpty();
  return tr;
}
const eachDay = (start, end) => {
  const out = [];
  for (let t = Date.parse(start); t <= Date.parse(end) && out.length <= 370; t += 86400000)
    out.push(isoDay(new Date(t)));
  return out;
};
const rowFor = (date) => [...pcRows.children].find((tr) => tr.querySelector(".pc-date").value === date);
function upsertRow(date, v) {
  const tr = rowFor(date) || addPriceRow({ date });
  tr.querySelector(".pc-net").value = v.net;
  tr.querySelector(".pc-gross").value = v.gross;
  tr.querySelector(".pc-margin").value = v.margin;
}
function rangeOrToast() {
  const s = $("pcStart").value,
    e = $("pcEnd").value;
  if (!s || !e || s > e) {
    toast("请先选好开始和结束日期");
    return null;
  }
  if (e > yday) {
    toast("结束日期必须是今天之前");
    return null;
  }
  const days = eachDay(s, e);
  if (days.length > 370) {
    toast("一次最多 370 天");
    return null;
  }
  return days;
}
$("pcAdd").onclick = () => addPriceRow();
$("pcClear").onclick = () => {
  pcRows.innerHTML = "";
  syncPcEmpty();
};
$("pcFill").onclick = () => {
  const days = rangeOrToast();
  if (!days) return;
  const v = {
    net: normRate($("pcFillNet").value),
    gross: normRate($("pcFillGross").value),
    margin: normRate($("pcFillMargin").value),
  };
  if (!v.net || !v.gross || !v.margin) {
    toast("请把 Net CPI、Gross CPI、Margin 都填上");
    return;
  }
  days.forEach((d) => upsertRow(d, v));
  toast(`已填充 ${days.length} 天`);
};
$("pcLoad").onclick = async () => {
  const id = Number($("w-prices").querySelector("[name=click_url_id]").value.trim());
  if (!Number.isInteger(id) || id <= 0) {
    toast("请先填 Click URL ID");
    return;
  }
  const days = rangeOrToast();
  if (!days) return;
  $("pcLoad").disabled = true;
  try {
    const r = await mustTool("get_click_url_histories", {
      click_url_ids: [id],
      start_date: days[0],
      end_date: days[days.length - 1],
    });
    if (!r.data.rows.length) {
      toast("这段时间没有单价记录");
      return;
    }
    pcRows.innerHTML = "";
    r.data.rows
      .sort((a, b) => a.date.localeCompare(b.date))
      .forEach((x) =>
        addPriceRow({
          date: x.date,
          net: rateFromApi(x.net_cpi),
          gross: rateFromApi(x.gross_cpi),
          margin: rateFromApi(x.margin),
        }),
      );
    toast(`已载入 ${r.data.rows.length} 天，改完点“预览”`);
  } catch (e) {
    toast(e.message);
  } finally {
    $("pcLoad").disabled = false;
  }
};
function priceArgs() {
  const id = Number($("w-prices").querySelector("[name=click_url_id]").value.trim());
  if (!Number.isInteger(id) || id <= 0) {
    toast("请填 Click URL ID");
    return null;
  }
  const trs = [...pcRows.children];
  if (!trs.length) {
    toast("请至少加一行");
    return null;
  }
  const seen = new Set(),
    prices = [];
  for (let i = 0; i < trs.length; i++) {
    const tr = trs[i],
      n = i + 1;
    const row = {
      spend_date: tr.querySelector(".pc-date").value,
      net_cpi: normRate(tr.querySelector(".pc-net").value),
      gross_cpi: normRate(tr.querySelector(".pc-gross").value),
      margin: normRate(tr.querySelector(".pc-margin").value),
    };
    if (!row.spend_date) {
      toast(`第 ${n} 行：请选日期`);
      return null;
    }
    if (row.spend_date > yday) {
      toast(`第 ${n} 行：日期必须是今天之前`);
      return null;
    }
    if (seen.has(row.spend_date)) {
      toast(`第 ${n} 行：日期 ${row.spend_date} 重复了`);
      return null;
    }
    seen.add(row.spend_date);
    for (const [k, label] of [
      ["net_cpi", "Net CPI"],
      ["gross_cpi", "Gross CPI"],
      ["margin", "Margin"],
    ]) {
      const v = row[k];
      if (v === "") {
        toast(`第 ${n} 行：${label} 没填（动态请填 N/A）`);
        return null;
      }
      if (v !== "N/A" && !/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(v)) {
        toast(`第 ${n} 行：${label} 不是数字`);
        return null;
      }
      if (k !== "margin" && v !== "N/A" && Number(v) < 0) {
        toast(`第 ${n} 行：${label} 不能为负数`);
        return null;
      }
    }
    prices.push(row);
  }
  return { click_url_id: id, prices };
}
const priceTable = (prices) =>
  `<div class="tbl-wrap"><table><thead><tr><th>日期</th><th class="num">Net CPI</th><th class="num">Gross CPI</th><th class="num">Margin %</th></tr></thead><tbody>${prices
    .map(
      (p) =>
        `<tr><td class="mono">${esc(p.spend_date)}</td><td class="num">${esc(p.net_cpi)}</td><td class="num">${esc(p.gross_cpi)}</td><td class="num">${esc(p.margin)}</td></tr>`,
    )
    .join("")}</tbody></table></div>`;
$("w-prices").addEventListener("submit", (e) => {
  e.preventDefault();
  const a = priceArgs();
  if (!a) return;
  renderConfirm(
    "update_click_url_prices",
    a,
    `<p style="font-size:13px">将修改 click URL <b>${a.click_url_id}</b> 的 <b>${a.prices.length}</b> 天单价：</p>${priceTable(a.prices)}`,
  );
});
syncPcEmpty();
