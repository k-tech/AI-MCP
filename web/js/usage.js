import { $, esc, num, pct, empty, api, toast, bars, localTime } from "./core.js";

/* ================= usage (stage 4) ================= */
export async function loadUsage() {
  const days = $("usDays").value;
  try {
    const s = await api(`/api/usage/summary?days=${days}`);
    $("usTotal").textContent = num(s.total);
    $("usUsers").textContent = num(s.users);
    $("usFail").textContent = s.total ? pct((s.failed / s.total) * 100) : "—";
    $("usFailD").textContent = `${s.failed} 次失败`;
    $("usAvg").textContent = s.total ? `${num(s.avgMs)} ms` : "—";
    bars(
      $("usByTool"),
      s.byTool.map((r) => ({
        label: r.tool,
        value: r.n,
        display: `${r.n}${r.failed ? ` / ${r.failed} 失败` : ""}`,
        err: r.failed > 0 && r.failed === r.n,
      })),
    );
    bars(
      $("usByCaller"),
      s.byCaller.map((r) => ({ label: r.caller, value: r.n })),
    );
    bars(
      $("usByDay"),
      s.byDay.map((r) => ({ label: r.day, value: r.n })),
    );
    bars(
      $("usBySource"),
      s.bySource.map((r) => ({ label: r.source, value: r.n })),
    );
    const keep = (el, vals) => {
      const cur = el.value;
      el.innerHTML =
        `<option value="">全部</option>` +
        vals.map((v) => `<option${v === cur ? " selected" : ""}>${esc(v)}</option>`).join("");
    };
    keep(
      $("usCaller"),
      s.byCaller.map((r) => r.caller),
    );
    keep(
      $("usTool"),
      s.byTool.map((r) => r.tool),
    );
  } catch (e) {
    toast(e.message);
  }
  loadCalls();
}
async function loadCalls() {
  const q = new URLSearchParams({ days: $("usDays").value, limit: "200" });
  if ($("usCaller").value) q.set("caller", $("usCaller").value);
  if ($("usTool").value) q.set("tool", $("usTool").value);
  try {
    const { calls } = await api(`/api/usage/calls?${q}`);
    $("usRows").innerHTML = calls.length
      ? calls
          .map(
            (
              c,
            ) => `<tr><td class="mono" style="white-space:nowrap">${esc(localTime(c.ts))}</td><td>${esc(c.caller)}</td><td>${esc(c.source)}</td>
      <td><code>${esc(c.tool)}</code></td><td class="mono" style="max-width:260px;overflow-wrap:anywhere;font-size:12px">${esc(c.args === "{}" ? "" : c.args)}</td>
      <td class="num">${num(c.duration_ms)} ms</td><td>${c.ok ? '<span class="pill ok">成功</span>' : `<span class="pill err" title="${esc(c.error)}">失败</span>`}</td></tr>`,
          )
          .join("")
      : empty(7, "这段时间还没有调用记录");
  } catch (e) {
    $("usRows").innerHTML = empty(7, e.message, true);
  }
}
$("usDays").addEventListener("change", loadUsage);
$("usRefresh").addEventListener("click", loadUsage);
$("usCaller").addEventListener("change", loadCalls);
$("usTool").addEventListener("change", loadCalls);
