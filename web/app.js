// Console entry: one module per view (web/js/*.js), routed by location.hash.
import { $, api, state } from "./js/core.js";
import { loadOverview } from "./js/overview.js";
import "./js/clients.js";
import { querySpend } from "./js/spend.js";
import { loadReports, loadReportHealth, queryCampaigns, reportTabs } from "./js/reports.js";
import { loadUsage } from "./js/usage.js";
import { loadTokens } from "./js/tokens.js";
import { loadTools } from "./js/tools.js";

/* ================= router ================= */
const VIEWS = ["overview", "clients", "spend", "reports", "usage", "tokens", "tools"];
function show() {
  const [name, param] = location.hash.slice(1).split(":");
  const view = VIEWS.includes(name) ? name : "overview";
  VIEWS.forEach((v) => {
    $("view-" + v).hidden = v !== view;
  });
  document.querySelectorAll(".nav a").forEach((a) => {
    if (a.dataset.view === view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  const sec = $("view-" + view);
  $("viewTitle").textContent = sec.dataset.title;
  $("viewSub").textContent = sec.dataset.sub || "";
  document.title = `${sec.dataset.title} · Tally 控制台`;
  if (!state.loaded[view] && LOADERS[view]) {
    state.loaded[view] = true;
    LOADERS[view]();
  }
  if (param && PARAM_HANDLERS[view]) PARAM_HANDLERS[view](decodeURIComponent(param));
}
addEventListener("hashchange", show);

/* ================= boot ================= */
const LOADERS = {
  overview: loadOverview,
  reports: () => {
    loadReports();
    loadReportHealth();
  },
  usage: loadUsage,
  tokens: loadTokens,
  tools: loadTools,
};
const PARAM_HANDLERS = {
  spend: (id) => {
    $("spClient").value = id;
    $("spClick").value = "";
    querySpend();
  },
  reports: (id) => {
    reportTabs.querySelector('[data-tab="r-campaigns"]').click();
    $("cpClient").value = id;
    queryCampaigns();
  },
};
$("logout").addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST" });
  } catch (e) {}
  location.href = "/login";
});
api("/api/me")
  .then((me) => {
    $("meEmail").textContent = me.email;
    $("avatar").textContent = me.email[0].toUpperCase();
  })
  .catch(() => {});
api("/api/status")
  .then((s) => {
    state.status = s;
    $("writeState").innerHTML = s.writeEnabled
      ? '<span class="pill warn">写入已开启</span>'
      : '<span class="pill idle">写入未开启</span>';
    $("writeOff").hidden = s.writeEnabled;
  })
  .catch(() => {});
show();
