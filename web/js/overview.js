import { $, esc, num, empty, api, toast, fmtUptime, state } from "./core.js";

/* ================= overview ================= */
const STAGES = [
  {
    n: "阶段 1",
    name: "骨架与登录鉴权",
    state: "已在 staging 验收",
    cls: "ok",
    items: ["@feedmob.com 才能使用", "key + secret 签名", "客户查询", "人工控制台"],
  },
  {
    n: "阶段 2",
    name: "Spend 与 Rate",
    state: "查询已验收，写入待验收",
    cls: "warn",
    items: ["每日 spend、单价历史", "新增 / 修改 spend", "修改历史单价（需确认）", "写入默认关闭"],
  },
  {
    n: "阶段 3",
    name: "Report 统计",
    state: "已在 staging 验证",
    cls: "ok",
    items: ["客户报表按天 / 渠道 / campaign", "渠道、campaign 统计", "和 direct spend 对数一致"],
  },
  {
    n: "阶段 4",
    name: "使用记录",
    state: "已完成",
    cls: "ok",
    items: ["每次调用记谁、哪个工具、耗时、成败", "个人 MCP 令牌", "本地 SQLite"],
  },
];
export async function loadOverview() {
  $("stages").innerHTML = STAGES.map(
    (s) => `<div class="stage${s.cls === "warn" ? " current" : ""}"><span class="n">${s.n}</span><h3>${esc(s.name)}</h3>
    <span class="pill ${s.cls}" style="justify-self:start">${esc(s.state)}</span><ul>${s.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`,
  ).join("");
  try {
    const s = (state.status = await api("/api/status"));
    $("tService").innerHTML = `<span class="pill ok">运行中</span>`;
    $("tServiceD").textContent = `v${s.version} · 已运行 ${fmtUptime(s.uptimeSec)} · 在线 ${s.activeSessions} 人`;
    const host = (u) => (u || "").replace(/^https?:\/\//, "");
    const isProd = (u) => /\/\/admin\.feedmob\.com/.test(u || "");
    $("tApi").innerHTML = s.mockApi
      ? `<span class="pill warn">Mock 数据</span>`
      : `<span class="pill ${isProd(s.readApiBase) ? "ok" : "warn"}">读：${isProd(s.readApiBase) ? "生产" : "测试"}</span> <span class="pill warn">写：${isProd(s.writeApiBase) ? "生产" : "测试"}</span>`;
    $("tApiD").textContent = `读 ${host(s.readApiBase)} · 写 ${host(s.writeApiBase)} · key ${s.apiKey}`;
    $("tTools").textContent = s.toolCount;
    $("tToolsD").textContent = s.writeEnabled ? "含写入工具" : `另有 ${s.hiddenWriteTools} 个写入工具未开启`;
    $("navFoot").textContent = `v${s.version}`;
  } catch (e) {
    $("tService").innerHTML = `<span class="pill err">异常</span>`;
    $("tServiceD").textContent = e.message;
  }
  api("/api/usage/summary?days=1")
    .then((u) => {
      $("tCalls").textContent = num(u.total);
      $("tCallsD").textContent = `${u.users} 人 · 失败 ${u.failed} 次`;
    })
    .catch(() => {
      $("tCalls").textContent = "—";
    });
  try {
    const { tools } = await api("/api/tools");
    $("toolRows").innerHTML = tools
      .map(
        (t) => `<tr><td><code>${esc(t.name)}</code></td><td>${esc(t.title)}</td><td>阶段 ${t.stage}</td>
      <td>${t.write ? '<span class="pill warn">写入</span>' : '<span class="pill ok">只读</span>'}</td>
      <td>${t.enabled ? '<span class="pill ok">可用</span>' : '<span class="pill idle">未开启</span>'}</td></tr>`,
      )
      .join("");
  } catch (e) {
    $("toolRows").innerHTML = empty(5, e.message, true);
  }
}
$("btnCheck").addEventListener("click", async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  b.textContent = "测试中…";
  try {
    const r = await api("/api/upstream-check");
    $("tApiD").textContent = r.ok ? `连接正常 · ${r.ms} ms` : `连接失败：${r.error}`;
    toast(r.ok ? "上游 API 连接正常" : "上游 API 连接失败");
  } catch (err) {
    toast(err.message);
  } finally {
    b.disabled = false;
    b.textContent = "测试连接";
  }
});
