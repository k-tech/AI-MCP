// Match FeedMob's existing spend calculation: sum by day and Remerge campaign,
// adding country for geo reports. Admin currently returns amounts rounded to cents.
export function aggregateRemerge(rows: unknown[], geo = false): Record<string, unknown>[] {
  const groups = new Map<string, { row: Record<string, unknown>; cents: bigint; attributes: string }>();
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
    const country = geo ? String(row.country_code).toUpperCase() : undefined;
    const day = row.date.slice(0, 10);
    const key = JSON.stringify([day, row.remerge_campaign_name, country]);
    const normalized = { ...row, date: day, ...(geo ? { country_code: country } : {}) };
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
    else groups.set(key, { row: normalized, cents, attributes });
  }
  return [...groups.values()].map(({ row, cents }) => {
    if (cents > BigInt(Number.MAX_SAFE_INTEGER) || cents < -BigInt(Number.MAX_SAFE_INTEGER))
      throw new Error("Remerge 汇总金额超出安全范围");
    return { ...row, partner_net_spend: Number(cents) / 100 };
  });
}
