// Shared helpers for the console views.
export const $ = (id) => document.getElementById(id);
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
export const money = (n) =>
  n == null || n === ""
    ? "—"
    : Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const num = (n) => (n == null ? "—" : Number(n).toLocaleString("en-US"));
export const pct = (n) => (n == null ? "—" : `${Number(n).toFixed(1)}%`);
export const isoDay = (d) => d.toISOString().slice(0, 10);
export const daysAgo = (n) => isoDay(new Date(Date.now() - n * 86400000));
export const empty = (cols, text, err) =>
  `<tr><td colspan="${cols}" class="empty"${err ? ' style="color:var(--err)"' : ""}>${esc(text)}</td></tr>`;
/** Shared console state: last /api/status answer and which views have loaded. */
export const state = { status: {}, loaded: {} };

export async function api(path, opts = {}) {
  const r = await fetch(path, {
    credentials: "same-origin",
    ...opts,
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  if (r.status === 401) {
    location.href = "/login";
    throw new Error("未登录");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `请求失败（${r.status}）`);
  return data;
}
/** Calls a tool; resolves to { ok, summary, data, ms, isError }. */
export const callTool = (name, args = {}) =>
  api("/api/tools/call", { method: "POST", body: JSON.stringify({ name, arguments: args }) });
export async function mustTool(name, args) {
  const r = await callTool(name, args);
  if (!r.ok) throw new Error(r.summary);
  return r;
}

let toastTimer;
export function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}
export function copy(text) {
  navigator.clipboard?.writeText(text).then(
    () => toast("已复制"),
    () => toast("复制失败，请手动选中"),
  );
}
export function bars(el, items, fmt = num) {
  const max = Math.max(...items.map((i) => i.value), 0) || 1;
  el.innerHTML = items.length
    ? items
        .map(
          (i) => `<div class="bar" title="${esc(i.label)}"><span class="label">${esc(i.label)}</span>
    <span class="track"><span class="fill${i.err ? " err" : ""}" style="width:${(i.value / max) * 100}%"></span></span><span class="val">${esc(i.display ?? fmt(i.value))}</span></div>`,
        )
        .join("")
    : `<p class="muted" style="font-size:13px">没有数据</p>`;
}
export function tabs(container) {
  const btns = container.querySelectorAll("[data-tab]");
  btns.forEach((b) =>
    b.addEventListener("click", () => {
      btns.forEach((x) => {
        x.setAttribute("aria-selected", String(x === b));
        $(x.dataset.tab).hidden = x !== b;
      });
      container.dispatchEvent(new CustomEvent("tab", { detail: b.dataset.tab }));
    }),
  );
}
export const fmtUptime = (s) =>
  s < 60
    ? `${s} 秒`
    : s < 3600
      ? `${Math.floor(s / 60)} 分钟`
      : s < 86400
        ? `${Math.floor(s / 3600)} 小时 ${Math.floor((s % 3600) / 60)} 分`
        : `${Math.floor(s / 86400)} 天`;
export const localTime = (ts) => (ts ? new Date(ts).toLocaleString() : "—");
