// Pure revenue logic for SPCX: SEC XBRL quarters, cumulative-period derivation,
// trailing-four-quarter (TTM) selection. No network access here so it is unit-testable.

export type RevenueSource = "sec" | "yahoo";
export type RevenueBasis = "reported" | "derived" | "s1" | "static";

export type Quarter = {
  end: string;
  revenue: number;
  source: RevenueSource;
  /** How the number was obtained: reported discrete quarter, derived from cumulative XBRL facts, etc. */
  basis?: RevenueBasis;
};

export type XbrlRow = { start?: string; end?: string; val?: number; form?: string; filed?: string };
export type CompanyFacts = {
  facts?: { "us-gaap"?: Record<string, { units?: Record<string, XbrlRow[]> }> };
};

export const REVENUE_CONCEPT = "RevenueFromContractWithCustomerExcludingAssessedTax";

/**
 * FY 2025 consolidated revenue from SpaceX's Form S-1 ("In 2025, we generated revenue on a
 * consolidated basis of $18,674 million"). Used ONLY while companyfacts has no 10-K fact for
 * 2025-01-01..2025-12-31; a real 10-K fact automatically supersedes it.
 * Source: https://www.sec.gov/Archives/edgar/data/1181412/000162828026036936/spaceexplorationtechnologi.htm
 */
export const S1_FY2025 = {
  start: "2025-01-01",
  end: "2025-12-31",
  val: 18_674_000_000,
  url: "https://www.sec.gov/Archives/edgar/data/1181412/000162828026036936/spaceexplorationtechnologi.htm",
} as const;

/**
 * Last known-good TTM (Q4'25..Q3'26) for cold starts when SEC and Yahoo both fail.
 * Q4'25 4,960 (S-1 FY 18,674 − 9M'25 13,714) + Q1'26 4,694 (6M 12,508 − Q2 7,814)
 * + Q2'26 7,814 + Q3'26 14,575 = 32,043 MUSD. Verified against SEC companyfacts 2026-12-18.
 */
export const LAST_KNOWN_TTM = {
  ttmRevenue: 32_043_000_000,
  asOf: "2026-09-30",
  shares: 13_581_063_709,
  verifiedOn: "2026-12-18",
  quarters: [
    { end: "2025-12-31", revenue: 4_960_000_000 },
    { end: "2026-03-31", revenue: 4_694_000_000 },
    { end: "2026-06-30", revenue: 7_814_000_000 },
    { end: "2026-09-30", revenue: 14_575_000_000 },
  ],
} as const;

export function daysBetween(start: string, end: string) {
  return (Date.parse(start + "T00:00:00Z") - Date.parse(end + "T00:00:00Z")) / -86_400_000;
}

function dayBefore(date: string) {
  return new Date(Date.parse(date + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10);
}

const isQuarterSpan = (start: string, end: string) => {
  const span = daysBetween(start, end);
  return span >= 80 && span <= 100;
};

/**
 * Discrete quarters from SEC companyfacts, filling gaps from cumulative (YTD/FY) facts within
 * the same fiscal year: Q1 = 6M − Q2, Q3 = 9M − 6M, Q4 = FY − 9M, etc.
 * If no 10-K FY 2025 fact exists, the S-1 FY 2025 figure is used as the FY anchor.
 */
export function secQuarters(facts: CompanyFacts | null | undefined, opts: { s1Fallback?: boolean } = {}): Quarter[] {
  const raw = facts?.facts?.["us-gaap"]?.[REVENUE_CONCEPT]?.units?.USD ?? [];
  // Dedupe by period, keeping the latest-filed value (amendments/restatements win).
  const byPeriod = new Map<string, { start: string; end: string; val: number; filed: string; s1?: boolean }>();
  for (const row of raw) {
    if (!row.start || !row.end || row.val == null || !(row.val > 0)) continue;
    if (row.form !== "10-Q" && row.form !== "10-K" && row.form !== "10-Q/A" && row.form !== "10-K/A") continue;
    const key = row.start + "|" + row.end;
    const prev = byPeriod.get(key);
    const filed = row.filed ?? "";
    if (!prev || filed >= prev.filed) byPeriod.set(key, { start: row.start, end: row.end, val: row.val, filed });
  }
  if (opts.s1Fallback !== false) {
    const key = S1_FY2025.start + "|" + S1_FY2025.end;
    if (!byPeriod.has(key)) byPeriod.set(key, { start: S1_FY2025.start, end: S1_FY2025.end, val: S1_FY2025.val, filed: "", s1: true });
  }
  const rows = [...byPeriod.values()];
  const discrete = rows.filter((r) => isQuarterSpan(r.start, r.end));
  const fyStarts = [...new Set(rows.filter((r) => daysBetween(r.start, r.end) > 100).map((r) => r.start))];

  const out = new Map<string, Quarter>();
  for (const q of discrete) out.set(q.end, { end: q.end, revenue: q.val, source: "sec", basis: "reported" });

  for (const fy of fyStarts) {
    const fyEnd = new Date(Date.parse(fy + "T00:00:00Z") + 366 * 86_400_000).toISOString().slice(0, 10);
    // cumulative revenue from fy start to a given end date
    const cum = new Map<string, { val: number; s1: boolean }>();
    for (const r of rows) if (r.start === fy) cum.set(r.end, { val: r.val, s1: !!r.s1 });
    const inYear = discrete.filter((q) => q.start >= fy && q.end <= fyEnd);
    for (let pass = 0; pass < 4; pass++) {
      for (const q of inYear) {
        const prevEnd = dayBefore(q.start);
        const prev = q.start === fy ? { val: 0, s1: false } : cum.get(prevEnd);
        const cur = cum.get(q.end);
        if (cur && !prev && q.start !== fy) cum.set(prevEnd, { val: cur.val - q.val, s1: cur.s1 });
        if (prev && !cur) cum.set(q.end, { val: prev.val + q.val, s1: prev.s1 });
      }
    }
    const points = [...cum.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    let prevEnd = dayBefore(fy);
    let prevVal = { val: 0, s1: false };
    for (const [end, c] of points) {
      const start = new Date(Date.parse(prevEnd + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
      const val = c.val - prevVal.val;
      if (isQuarterSpan(start, end) && val > 0 && !out.has(end)) {
        out.set(end, { end, revenue: val, source: "sec", basis: c.s1 || prevVal.s1 ? "s1" : "derived" });
      }
      prevEnd = end;
      prevVal = c;
    }
  }
  return [...out.values()].sort((a, b) => a.end.localeCompare(b.end));
}

/** SEC wins per quarter-end; Yahoo only fills quarters SEC lacks. */
export function mergeQuarters(sec: Quarter[], yahoo: Quarter[]) {
  const byEnd = new Map<string, Quarter>();
  for (const q of yahoo) byEnd.set(q.end, q);
  for (const q of sec) byEnd.set(q.end, q);
  return [...byEnd.values()].sort((a, b) => a.end.localeCompare(b.end));
}

export function trailingFour(quarters: Quarter[]) {
  if (quarters.length < 4) return null;
  const last = quarters.slice(-4);
  for (let i = 1; i < last.length; i++) {
    const gap = daysBetween(last[i - 1].end, last[i].end);
    if (gap < 80 || gap > 100) return null;
  }
  return last;
}

export function ttmRevenue(quarters: Quarter[]) {
  const window = trailingFour(quarters);
  const sum = window ? window.reduce((s, q) => s + q.revenue, 0) : 0;
  return sum > 0 ? sum : null;
}
