import { $, esc, empty, api, toast, copy, localTime } from "./core.js";

/* ================= personal tokens ================= */
/* ---- connect snippets for any agent ---- */
let connToken = "",
  connKind = "claude-code";
const PLACEHOLDER = "<你的个人令牌>";
const CLIENTS = [
  {
    id: "claude-code",
    label: "Claude Code",
    note: "在终端执行，然后重启 Claude Code。",
    snippet: (U, T) => `claude mcp add --transport http tally ${U} \\\n  --header "Authorization: Bearer ${T}"`,
  },
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    note: "写进 claude_desktop_config.json 的 mcpServers 里（需要装有 Node.js），然后完全退出再重开 Claude Desktop。Windows 把 npx 改成 npx.cmd。",
    snippet: (U, T) =>
      JSON.stringify(
        {
          mcpServers: {
            tally: { command: "npx", args: ["-y", "mcp-remote@latest", U, "--header", `Authorization: Bearer ${T}`] },
          },
        },
        null,
        2,
      ),
  },
  {
    id: "codex",
    label: "Codex",
    note: "令牌放在环境变量里，Codex 从变量读取，不写进配置文件。",
    snippet: (U, T) => `export TALLY_TOKEN="${T}"\ncodex mcp add tally --url ${U} --bearer-token-env-var TALLY_TOKEN`,
  },
  {
    id: "opencode",
    label: "OpenCode",
    note: "合并进 ~/.config/opencode/opencode.json。",
    snippet: (U, T) =>
      JSON.stringify(
        { mcp: { tally: { type: "remote", url: U, enabled: true, headers: { Authorization: `Bearer ${T}` } } } },
        null,
        2,
      ),
  },
  {
    id: "cursor",
    label: "Cursor / 其他",
    note: "Cursor 写进 ~/.cursor/mcp.json；Windsurf、Cline、Continue 等支持“远程 / HTTP MCP + 自定义请求头”的，字段名大同小异。",
    snippet: (U, T) =>
      JSON.stringify({ mcpServers: { tally: { url: U, headers: { Authorization: `Bearer ${T}` } } } }, null, 2),
  },
  {
    id: "http",
    label: "自己写的 Agent / curl",
    note: "标准 JSON-RPC over HTTP：先 initialize，再 tools/list、tools/call。用 MCP 官方 SDK 的 Streamable HTTP 客户端也行，把请求头设成下面这个。",
    snippet: (U, T) =>
      `curl -s ${U} \\\n  -H "Authorization: Bearer ${T}" \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
  },
];
function renderConn() {
  const U = `${location.origin}/mcp`,
    c = CLIENTS.find((x) => x.id === connKind) || CLIENTS[0];
  $("connTabs").innerHTML = CLIENTS.map(
    (x) =>
      `<button type="button" role="tab" aria-selected="${x.id === c.id}" data-conn="${x.id}">${esc(x.label)}</button>`,
  ).join("");
  $("connTabs")
    .querySelectorAll("[data-conn]")
    .forEach((b) =>
      b.addEventListener("click", () => {
        connKind = b.dataset.conn;
        renderConn();
      }),
    );
  $("connNote").textContent = c.note;
  $("mcpCmd").textContent = c.snippet(U, connToken || PLACEHOLDER);
  $("connUrl").textContent = U;
  $("connTokenState").textContent = connToken ? "已填入刚生成的令牌" : "令牌位置是占位符，先在上面生成一个";
}
$("copyCmd").addEventListener("click", () => copy($("mcpCmd").textContent));

export async function loadTokens() {
  renderConn();
  try {
    const { tokens } = await api("/api/tokens");
    $("tkRows").innerHTML = tokens.length
      ? tokens
          .map(
            (
              t,
            ) => `<tr><td>${esc(t.label)}</td><td class="mono">${esc(t.prefix)}…</td><td>${esc(localTime(t.created_at))}</td>
      <td>${esc(t.last_used_at ? localTime(t.last_used_at) : "从未")}</td><td>${t.revoked_at ? '<span class="pill idle">已吊销</span>' : '<span class="pill ok">有效</span>'}</td>
      <td>${t.revoked_at ? "" : `<button type="button" data-revoke="${esc(t.id)}">吊销</button>`}</td></tr>`,
          )
          .join("")
      : empty(6, "还没有令牌");
    $("tkRows")
      .querySelectorAll("[data-revoke]")
      .forEach((b) =>
        b.addEventListener("click", async () => {
          if (b.dataset.armed !== "1") {
            b.dataset.armed = "1";
            b.textContent = "确认吊销？";
            return;
          }
          try {
            await api("/api/tokens/revoke", { method: "POST", body: JSON.stringify({ id: Number(b.dataset.revoke) }) });
            toast("已吊销");
            loadTokens();
          } catch (e) {
            toast(e.message);
          }
        }),
      );
  } catch (e) {
    $("tkRows").innerHTML = empty(6, e.message, true);
  }
}
$("tkForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const { token } = await api("/api/tokens", {
      method: "POST",
      body: JSON.stringify({ label: $("tkLabel").value.trim() }),
    });
    $("tkNew").innerHTML =
      `<p class="notice info">新令牌只显示这一次，请马上复制保存：</p><div class="secret" id="tkSecret">${esc(token)}</div>
      <button type="button" id="tkCopy" style="justify-self:start">复制令牌</button>`;
    $("tkCopy").onclick = () => copy(token);
    connToken = token;
    renderConn();
    $("tkLabel").value = "";
    loadTokens();
  } catch (err) {
    toast(err.message);
  }
});
