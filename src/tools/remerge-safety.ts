// Match FeedMob's existing spend calculation: sum mapped rows by day and Remerge campaign,
// adding country for geo reports; unmapped rows are returned one by one. Admin currently returns amounts rounded to cents.
//
// Admin's `partner_net_spend` for Remerge is the spend before FeedMob's reward rate:
// direct net spend = summed spend × `reward_rate` (e.g. Binance 0.9, DiDi 1). The output's
// `partner_net_spend` is that adjusted net, so every consumer that reads it as "net" is right;
// the unadjusted sum is kept as `spend_before_reward_rate`.
const RATE_SCALE = 1_000_000n;

function parseRate(value: unknown): bigint {
  const str =
    typeof value === "number" && Number.isFinite(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(str);
  if (!match) throw new Error("Remerge 报表缺少有效的 reward_rate，无法换算 net spend");
  const rate = BigInt(match[1]) * RATE_SCALE + BigInt((match[2] ?? "").padEnd(6, "0"));
  if (rate <= 0n || rate > RATE_SCALE)
    throw new Error(`Remerge reward_rate ${str} 超出 (0, 1] 范围，无法换算 net spend`);
  return rate;
}

/** cents × rate, rounded half away from zero to whole cents. */
function applyRate(cents: bigint, rate: bigint): bigint {
  const scaled = cents * rate;
  const abs = scaled < 0n ? -scaled : scaled;
  const rounded = (abs + RATE_SCALE / 2n) / RATE_SCALE;
  return scaled < 0n ? -rounded : rounded;
}

const toAmount = (cents: bigint) => {
  if (cents > BigInt(Number.MAX_SAFE_INTEGER) || cents < -BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("Remerge 汇总金额超出安全范围");
  return Number(cents) / 100;
};

export function aggregateRemerge(rows: unknown[], geo = false): Record<string, unknown>[] {
  const groups = new Map<string, { row: Record<string, unknown>; cents: bigint; rate: bigint; attributes: string }>();
  for (const item of rows) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Remerge 报表行格式无效");
    const row = item as Record<string, unknown>;
    if (
      typeof row.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}(?:$|[T ])/.test(row.date) ||
      typeof row.remerge_campaign_name !== "string" ||
      !row.remerge_campaign_name.trim()
    )
      throw new Error("Remerge 报表缺少日期或 campaign 名称，无法汇总");
    if (geo && (typeof row.country_code !== "string" || !row.country_code.trim()))
      throw new Error("Remerge 国家报表缺少国家，无法汇总");
    const amount = row.partner_net_spend;
    const str =
      typeof amount === "number" && Number.isFinite(amount)
        ? String(amount)
        : typeof amount === "string"
          ? amount.trim()
          : "";
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(str);
    if (!match) throw new Error("Remerge 金额无效或超过两位小数，无法汇总");
    const cents = (BigInt(match[2]) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"))) * (match[1] ? -1n : 1n);
    const rate = parseRate(row.reward_rate);
    const country = geo ? String(row.country_code).toUpperCase() : undefined;
    const day = row.date.slice(0, 10);
    // Only rows mapped to a click URL are summed: the click URL is the spend unit. Admin returns no app field,
    // so unmapped rows sharing a campaign name may be different apps (DiDi 11-29: Android 120.46 + iOS 105.79)
    // and must stay separate.
    const mapped = row.click_url_id !== null && row.click_url_id !== undefined;
    const key = mapped ? JSON.stringify([day, row.remerge_campaign_name, country]) : `unmapped:${groups.size}`;
    const normalized = { ...row, date: day, ...(geo ? { country_code: country } : {}) };
    // reward_rate is part of the attributes: rows of one group must share it.
    const attributes = JSON.stringify(
      Object.fromEntries(
        Object.entries(normalized)
          .filter(([k]) => k !== "partner_net_spend")
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
    );
    const existing = groups.get(key);
    if (existing && existing.attributes !== attributes)
      throw new Error(`Remerge campaign ${row.remerge_campaign_name} 的映射或其他字段不一致，无法安全汇总`);
    if (existing) existing.cents += cents;
    else groups.set(key, { row: normalized, cents, rate, attributes });
  }
  return [...groups.values()].map(({ row, cents, rate }) => ({
    ...row,
    spend_before_reward_rate: toAmount(cents),
    partner_net_spend: toAmount(applyRate(cents, rate)),
  }));
}
