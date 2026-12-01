import { z } from "zod";

export const date = (what = "日期") => z.string().date().describe(`${what}，格式 YYYY-MM-DD`);
/** Amount >= 0: number or numeric string (e.g. "125.50"). */
export const amount = z.union([
  z.number().finite().nonnegative(),
  z
    .string()
    .trim()
    .regex(/^\+?(?:\d+(?:\.\d*)?|\.\d+)$/, "必须是 >= 0 的数字"),
]);
/** Integer >= 0: number or integer string. */
export const count = z.union([
  z.number().int().nonnegative(),
  z
    .string()
    .trim()
    .regex(/^\+?\d+$/, "必须是 >= 0 的整数"),
]);
/** Rate (net/gross CPI): >= 0 or "N/A" for dynamic. */
export const rate = z.union([amount, z.literal("N/A")]);
/** Margin %: any finite number (may be negative) or "N/A". */
export const margin = z.union([
  z.number().finite(),
  z
    .string()
    .trim()
    .regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/, "必须是数字"),
  z.literal("N/A"),
]);

export function assertRange(start: string, end: string, maxDays = 366) {
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000;
  if (days < 0) throw new Error("结束日期不能早于开始日期");
  if (days > maxDays) throw new Error(`日期范围不能超过 ${maxDays} 天`);
}

/** Integer cents, rounding half away from zero on the decimal value (1.005 → 101, not 100 as with naive float maths). */
export const toCents = (n: number) => Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toPrecision(15)));
/** Round to cents, half away from zero (round2(1.005) = 1.01). */
export const round2 = (n: number) => toCents(n) / 100;
/**
 * Two amounts match when their exact difference is at most `tolerance` (0.011 apart is a diff at 0.01).
 * The epsilon only absorbs binary float noise such as 12.01 − 12 = 0.009999999999999787.
 */
export const withinTolerance = (a: number, b: number, tolerance = 0.01) => Math.abs(a - b) <= tolerance + 1e-9;
/** Tolerance input shared by the reconciliation tools. */
export const tolerance = z
  .number()
  .finite()
  .nonnegative()
  .optional()
  .describe("Differences up to this amount count as a match (default 0.01)");

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Calendar date "today" in an IANA timezone (default REPORT_TIME_ZONE, else Asia/Shanghai). */
export const businessToday = (now = Date.now(), timeZone = process.env.REPORT_TIME_ZONE || "Asia/Shanghai") =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
/**
 * Spend and prices are only final for days that are over everywhere that matters: before today in UTC
 * (what the backend and MMP daily rows use) and before today in the business timezone. Takes the earlier one.
 */
export const firstOpenDay = (now = Date.now()) => [isoDay(now), businessToday(now)].sort()[0];
export function assertClosedDay(day: string, what = "日期", now = Date.now()) {
  const open = firstOpenDay(now);
  if (day >= open) throw new Error(`${what} ${day} 还没结束或在未来：只能处理 ${open} 之前的日期`);
}
