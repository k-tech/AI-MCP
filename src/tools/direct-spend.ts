// Direct spend for a set of click URLs over a date range, as the reconciliation tools need it.
import type { ToolContext } from "./registry.js";
import { completeRows, validateRows } from "./report-safety.js";
import type { SpendRow } from "./spend.js";

const BATCH = 50;

/**
 * Fetch direct spend in batches of 50 click URLs. Fails closed on pagination flags and invalid rows; rows the
 * upstream returned for other URLs or dates are counted in `ignored` and left out of `rows`.
 */
export async function scopedDirectSpends<T extends SpendRow = SpendRow>(
  ctx: ToolContext,
  ids: readonly number[],
  start: string,
  end: string,
  amountFields: string[],
): Promise<{ rows: T[]; ignored: number }> {
  const rows: T[] = [];
  let ignored = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH),
      inBatch = new Set(batch);
    const values = completeRows<T>(
      await ctx.api.get("/ai/api/direct_spends", { start_date: start, end_date: end, "click_url_ids[]": batch }),
      "direct spend",
    );
    validateRows(values, "direct spend", "date", amountFields);
    for (const row of values) {
      if (!inBatch.has(Number(row.click_url_id)) || row.date < start || row.date > end) ignored++;
      else rows.push(row);
    }
  }
  return { rows, ignored };
}
