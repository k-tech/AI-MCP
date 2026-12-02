import { z } from "zod";

// Only recognize pagination signals; do not infer a pagination protocol.
/** True when a `{ data: [...] }` envelope carries a known "there is more" signal (has_more, next page, total > rows, …). */
export function hasPaginationSignal(o: Record<string, unknown>, rows: unknown[]): boolean {
  const meta = [o, o.meta, o.pagination].filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
  return meta.some(
    (m) =>
      m.truncated === true ||
      m.has_more === true ||
      m.has_next_page === true ||
      m.next_page ||
      m.next ||
      m.next_cursor ||
      (typeof m.total_rows === "number" && m.total_rows > rows.length) ||
      (typeof m.total === "number" && m.total > rows.length),
  );
}
export function completeRows<T>(value: unknown, source: string): T[] {
  if (Array.isArray(value)) return value as T[];
  if (!value || typeof value !== "object") throw new Error(`${source} 返回格式无效`);
  const o = value as Record<string, unknown>,
    rows = o.data;
  if (!Array.isArray(rows)) throw new Error(`${source} 返回格式无效`);
  if (o.error || hasPaginationSignal(o, rows)) throw new Error(`${source} 返回错误或已知分页/截断，无法安全统计`);
  return rows as T[];
}
export const completenessWarning = "上游裸数组或未识别的分页元数据无法证明结果完整，请核实上游。";
/** A finite number, or a plain decimal string ("12.50", "-3"); anything else is null. */
export function parseAmount(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim())) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
export function validAmount(v: unknown): boolean {
  return parseAmount(v) !== null;
}
/** A positive safe-integer click URL ID, as a number or digit string. */
export function isClickUrlId(v: unknown): boolean {
  return /^\d+$/.test(String(v)) && Number.isSafeInteger(Number(v)) && Number(v) > 0;
}
const asRecord = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" ? (v as Record<string, unknown>) : null;
export function validateRows(rows: readonly unknown[], source: string, dayField: string, amountFields: string[]) {
  const counts = { invalid_date: 0, invalid_id: 0, invalid_amount: 0 };
  for (const r of rows.map(asRecord)) {
    if (!r || !z.string().date().safeParse(r[dayField]).success) counts.invalid_date++;
    if (!r || !isClickUrlId(r.click_url_id)) counts.invalid_id++;
    if (!r || amountFields.some((f) => !validAmount(r[f]))) counts.invalid_amount++;
  }
  if (Object.values(counts).some(Boolean))
    throw new Error(`${source} 异常行计数 ${JSON.stringify(counts)}；停止统计，请检查原始数据`);
}
/** All amounts in the FeedMob system (Admin direct spend, client and partner reports) are US dollars. */
export const SYSTEM_CURRENCY = "USD";
/**
 * Currency of FeedMob system rows. Admin does not send a `currency` field because everything is USD,
 * so a missing field means USD. Only an explicit, different or malformed currency is reported.
 */
export function currencyInfo(rows: readonly unknown[]) {
  const currencies = new Set<string>();
  let invalid = 0;
  for (const r of rows) {
    const c = asRecord(r)?.currency;
    if (c === undefined || c === null || (typeof c === "string" && !c.trim())) currencies.add(SYSTEM_CURRENCY);
    else if (typeof c === "string" && /^[A-Za-z]{3}$/.test(c.trim())) currencies.add(c.trim().toUpperCase());
    else invalid++;
  }
  if (currencies.size > 1) throw new Error(`发现多种币种 ${[...currencies].join(", ")}，停止聚合；不进行自动换算`);
  return {
    currency: invalid ? null : ([...currencies][0] ?? SYSTEM_CURRENCY),
    unknown_currency_rows: invalid,
    warning: invalid ? `${invalid} 行的币种字段无效；金额比较仅供参考，请核实原始数据。` : null,
  };
}
