import { $, esc, isoDay, empty, mustTool } from "./core.js";

/* ================= clients (stage 1) ================= */
let lastClients = [],
  lastQuery = "";
function renderClients() {
  const rows = $("hideTest").checked ? lastClients.filter((r) => !r.for_test) : lastClients;
  $("clientRows").innerHTML = rows.length
    ? rows
        .map(
          (r) => `<tr><td class="num mono">${esc(r.id)}</td><td>${esc(r.name)}</td>
    <td>${r.status ? `<span class="pill ${r.status === "normal" ? "ok" : "idle"}">${esc(r.status)}</span>` : ""}</td>
    <td>${esc(r.mmp_track_party ?? "")}</td><td>${r.for_test ? '<span class="pill warn">测试</span>' : ""}</td><td class="mono">${esc((r.created_at ?? "").slice(0, 10))}</td>
    <td style="white-space:nowrap"><a href="#spend:${esc(encodeURIComponent(r.id ?? ""))}">Spend</a> · <a href="#reports:${esc(encodeURIComponent(r.id ?? ""))}">Campaign</a></td></tr>`,
        )
        .join("")
    : empty(7, `没有匹配“${lastQuery}”的客户`);
  return { shown: rows.length, hidden: lastClients.length - rows.length };
}
async function queryClients() {
  const q = $("clientQ").value.trim(),
    btn = $("clientGo");
  btn.disabled = true;
  $("clientMeta").textContent = "查询中…";
  try {
    const r = await mustTool("get_clients", q ? { client_name: q } : {});
    lastClients = r.data;
    lastQuery = q;
    const { shown, hidden } = renderClients();
    $("clientMeta").textContent = `显示 ${shown} 条${hidden ? `（隐藏测试客户 ${hidden} 条）` : ""} · ${r.ms} ms`;
    $("clientCsv").disabled = !lastClients.length;
  } catch (e) {
    $("clientRows").innerHTML = empty(7, e.message, true);
    $("clientMeta").textContent = "查询失败";
  } finally {
    btn.disabled = false;
  }
}
$("clientForm").addEventListener("submit", (e) => {
  e.preventDefault();
  queryClients();
});
$("hideTest").addEventListener("change", () => {
  if (lastClients.length) renderClients();
});
$("clientCsv").addEventListener("click", () => downloadCsv(lastClients, "clients"));
function downloadCsv(rows, name) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v) =>
    `"${String(typeof v === "object" && v !== null ? JSON.stringify(v) : (v ?? "")).replace(/"/g, '""')}"`;
  const csv = [keys.map(cell).join(","), ...rows.map((r) => keys.map((k) => cell(r[k])).join(","))].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = `${name}_${isoDay(new Date())}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
