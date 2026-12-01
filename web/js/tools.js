import { $, esc, api, callTool, toast } from "./core.js";

/* ================= tool console ================= */
let tools = [];
export async function loadTools() {
  try {
    ({ tools } = await api("/api/tools"));
    $("toolSel").innerHTML = tools
      .map(
        (t) =>
          `<option value="${esc(t.name)}">${esc(t.name)} · ${esc(t.title)}${t.enabled ? "" : "（未开启）"}</option>`,
      )
      .join("");
    renderToolForm();
  } catch (e) {
    $("toolDesc").textContent = e.message;
  }
}
const fieldKind = (p) =>
  p.type === "array" ? (p.items?.type === "object" ? "json" : "array") : p.type || (p.anyOf ? "text" : "text");
function renderToolForm() {
  const t = tools.find((x) => x.name === $("toolSel").value);
  if (!t) return;
  $("toolDesc").textContent = t.description || "";
  $("toolRun").disabled = !t.enabled;
  $("toolRun").textContent = t.enabled ? "调用" : "未开启";
  const props = t.inputSchema?.properties || {},
    req = new Set(t.inputSchema?.required || []);
  const keys = Object.keys(props);
  $("toolForm").innerHTML = keys.length
    ? keys
        .map((k) => {
          const p = props[k],
            kind = fieldKind(p),
            id = `arg-${esc(k)}`;
          const ph = esc(p.description || "");
          const input =
            kind === "boolean"
              ? `<select id="${id}" data-kind="boolean"><option value="">不填</option><option value="true">true</option><option value="false">false</option></select>`
              : kind === "json"
                ? `<textarea id="${id}" data-kind="json" rows="4" placeholder='${ph}（JSON 数组）'></textarea>`
                : `<input id="${id}" data-kind="${kind}" data-items="${esc(p.items?.type || "")}" placeholder="${ph}">`;
          return `<label for="${id}">${esc(k)}${req.has(k) ? " *" : ""}<span style="font-size:11.5px"> · ${kind === "array" ? "逗号分隔" : esc(kind)}</span>${input}</label>`;
        })
        .join("")
    : `<p class="muted" style="font-size:13px">这个工具没有参数。</p>`;
}
$("toolSel").addEventListener("change", renderToolForm);
$("toolRun").addEventListener("click", async (e) => {
  const name = $("toolSel").value,
    args = {};
  try {
    for (const el of $("toolForm").querySelectorAll("[data-kind]")) {
      const k = el.id.slice(4),
        v = el.value.trim();
      if (v === "") continue;
      const kind = el.dataset.kind;
      if (kind === "number" || kind === "integer") args[k] = Number(v);
      else if (kind === "boolean") args[k] = v === "true";
      else if (kind === "json") args[k] = JSON.parse(v);
      else if (kind === "array")
        args[k] = v
          .split(/[,，]/)
          .map((x) => x.trim())
          .filter(Boolean)
          .map((x) => (el.dataset.items === "number" || el.dataset.items === "integer" ? Number(x) : x));
      else args[k] = v;
    }
  } catch (err) {
    toast("参数格式不对：" + err.message);
    return;
  }
  const b = e.currentTarget;
  b.disabled = true;
  $("toolMeta").textContent = "调用中…";
  try {
    const r = await callTool(name, args);
    $("toolSummary").textContent = r.summary;
    $("toolOut").textContent = r.data === undefined ? "（没有数据）" : JSON.stringify(r.data, null, 2);
    $("toolMeta").innerHTML =
      `${r.ok ? '<span class="pill ok">成功</span>' : '<span class="pill err">出错</span>'}<span>${esc(name)} · ${r.ms} ms</span>`;
  } catch (err) {
    $("toolSummary").textContent = "";
    $("toolOut").textContent = err.message;
    $("toolMeta").innerHTML = '<span class="pill err">请求失败</span>';
  } finally {
    b.disabled = false;
  }
});
