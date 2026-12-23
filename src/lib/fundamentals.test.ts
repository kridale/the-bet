import { describe, expect, it, vi, afterEach } from "vitest";
import fixture from "./__fixtures__/spcx-companyfacts-revenue.json";
import { LAST_KNOWN_TTM, S1_FY2025, mergeQuarters, secQuarters, trailingFour, ttmRevenue, type CompanyFacts, type XbrlRow } from "./secRevenue";
import { buildSalesFundamentals, getSalesFundamentals } from "./fundamentals";

const M = 1_000_000;
const facts = (rows: XbrlRow[]): CompanyFacts => ({
  facts: { "us-gaap": { RevenueFromContractWithCustomerExcludingAssessedTax: { units: { USD: rows } } } },
});
const q = (start: string, end: string, val: number, form = "10-Q", filed = "2026-08-01"): XbrlRow => ({ start, end, val: val * M, form, filed });
const byEnd = (list: ReturnType<typeof secQuarters>) => Object.fromEntries(list.map((x) => [x.end, [x.revenue / M, x.basis] as [number, string | undefined]]));

describe("cumulative quarter derivation", () => {
  it("derives Q1 = 6M − Q2", () => {
    const out = byEnd(secQuarters(facts([q("2026-01-01", "2026-06-30", 12508), q("2026-04-01", "2026-06-30", 7814)]), { s1Fallback: false }));
    expect(out["2026-03-31"]).toEqual([4694, "derived"]);
    expect(out["2026-06-30"]).toEqual([7814, "reported"]);
  });
  it("derives Q3 = 9M − 6M when Q3 is not reported", () => {
    const out = byEnd(secQuarters(facts([q("2026-01-01", "2026-06-30", 12508), q("2026-01-01", "2026-09-30", 27083)]), { s1Fallback: false }));
    expect(out["2026-09-30"]).toEqual([14575, "derived"]);
  });
  it("derives Q4 = FY(10-K) − 9M", () => {
    const out = byEnd(secQuarters(facts([q("2025-01-01", "2025-09-30", 13714), q("2025-01-01", "2025-12-31", 19000, "10-K", "2027-02-20")])));
    expect(out["2025-12-31"]).toEqual([5286, "derived"]);
  });
  it("derived quarters are consistent with the reported 9M total (real SEC data)", () => {
    const out = byEnd(secQuarters(fixture as CompanyFacts));
    const nineMonths = out["2026-03-31"][0] + out["2026-06-30"][0] + out["2026-09-30"][0];
    expect(nineMonths).toBe(27083);
  });
  it("prefers reported discrete quarters over derived ones and ignores non-10-Q/10-K forms", () => {
    const out = byEnd(secQuarters(facts([q("2026-01-01", "2026-06-30", 12508), q("2026-01-01", "2026-03-31", 4694), q("2026-04-01", "2026-06-30", 9999, "8-K")]), { s1Fallback: false }));
    expect(out["2026-03-31"]).toEqual([4694, "reported"]);
    expect(out["2026-06-30"]).toEqual([7814, "derived"]);
  });
});

describe("S-1 FY 2025 fallback", () => {
  it("uses S-1 FY 2025 when no 10-K fact exists", () => {
    const out = byEnd(secQuarters(fixture as CompanyFacts));
    expect(S1_FY2025.val).toBe(18_674 * M);
    expect(out["2025-12-31"]).toEqual([18674 - 13714, "s1"]);
  });
  it("is superseded automatically once a 10-K FY 2025 fact is present", () => {
    const rows = [...(fixture as CompanyFacts).facts!["us-gaap"]!.RevenueFromContractWithCustomerExcludingAssessedTax.units!.USD, q("2025-01-01", "2025-12-31", 18700, "10-K", "2027-02-20")];
    const out = byEnd(secQuarters(facts(rows)));
    expect(out["2025-12-31"]).toEqual([18700 - 13714, "derived"]);
  });
});

describe("TTM window", () => {
  it("returns null with a gap in the last four quarters (the old bug)", () => {
    const sec = secQuarters(fixture as CompanyFacts, { s1Fallback: false }).filter((x) => x.basis === "reported");
    expect(trailingFour(sec)).toBeNull();
  });
  it("SEC wins over Yahoo per quarter, Yahoo fills gaps", () => {
    const merged = mergeQuarters([{ end: "2026-06-30", revenue: 1, source: "sec" }], [{ end: "2026-06-30", revenue: 2, source: "yahoo" }, { end: "2026-03-31", revenue: 3, source: "yahoo" }]);
    expect(merged.map((x) => [x.end, x.source])).toEqual([["2026-03-31", "yahoo"], ["2026-06-30", "sec"]]);
  });
});

describe("buildSalesFundamentals", () => {
  const summary = { quoteSummary: { result: [{ defaultKeyStatistics: { impliedSharesOutstanding: { raw: 13_581_063_709 } } }] } };
  const yahooSeries = (rows: Array<[string, number]>) => ({ timeseries: { result: [{ quarterlyTotalRevenue: rows.map(([d, v]) => ({ asOfDate: d, periodType: "3M", reportedValue: { raw: v * M } })) }] } });

  it("real SEC data: TTM = 32,043 MUSD and P/S ≈ 65.27x at $154", () => {
    const r = buildSalesFundamentals({ summary, series: null, facts: fixture, submissions: null, chart: null });
    if (!r.ok) throw new Error("not ok");
    expect(r.ttmRevenue).toBe(32_043 * M);
    expect(r.ttmBasis).toBe("live");
    expect(r.asOf).toBe("2026-09-30");
    const ps = (154 * r.shares!) / r.ttmRevenue!;
    expect(ps).toBeCloseTo(65.27, 2);
  });
  it("falls back to Yahoo quarters when SEC is down", () => {
    const r = buildSalesFundamentals({ summary, series: yahooSeries([["2025-12-31", 1], ["2026-03-31", 2], ["2026-06-30", 3], ["2026-09-30", 4]]), facts: null, submissions: null, chart: null });
    if (!r.ok) throw new Error("not ok");
    expect(r.ttmRevenue).toBe(10 * M);
    expect(r.ttmBasis).toBe("live");
  });
  it("uses the static last-known TTM when every upstream fails", () => {
    const r = buildSalesFundamentals({ summary: null, series: null, facts: null, submissions: null, chart: null });
    if (!r.ok) throw new Error("not ok");
    expect(r.ttmRevenue).toBe(LAST_KNOWN_TTM.ttmRevenue);
    expect(r.ttmBasis).toBe("last-known");
    expect(r.shares).toBe(LAST_KNOWN_TTM.shares);
    expect(LAST_KNOWN_TTM.quarters.reduce((s, x) => s + x.revenue, 0)).toBe(LAST_KNOWN_TTM.ttmRevenue);
  });
  it("last-known matches what live SEC data computes", () => {
    expect(ttmRevenue(secQuarters(fixture as CompanyFacts))).toBe(LAST_KNOWN_TTM.ttmRevenue);
  });
});

describe("last-known fallback does not pose as current", () => {
  const summary = { quoteSummary: { result: [{ defaultKeyStatistics: { impliedSharesOutstanding: { raw: 13_581_063_709 } } }] } };
  it("shows no TTM when live data has a quarter newer than the static TTM but no full window", () => {
    const f = facts([q("2026-10-01", "2026-12-31", 20000, "10-K", "2027-02-20")]);
    const r = buildSalesFundamentals({ summary, series: null, facts: f, submissions: null, chart: null });
    if (!r.ok) throw new Error("not ok");
    expect(r.ttmRevenue).toBeNull();
    expect(r.ttmBasis).toBe("last-known");
    expect(r.asOf).toBe("2026-12-31");
  });
  it("keeps live quarters and fills only gaps with static ones", () => {
    const f = facts([q("2026-07-01", "2026-09-30", 14575)]);
    const r = buildSalesFundamentals({ summary, series: null, facts: f, submissions: null, chart: null });
    if (!r.ok) throw new Error("not ok");
    expect(r.ttmRevenue).toBe(LAST_KNOWN_TTM.ttmRevenue);
    expect(r.quarters.reduce((s, x) => s + x.revenue, 0)).toBe(LAST_KNOWN_TTM.ttmRevenue);
    expect(r.quarters.find((x) => x.end === "2026-09-30")?.basis).toBe("reported");
  });
});

describe("getSalesFundamentals with network down", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("returns last-known TTM instead of an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const r = await getSalesFundamentals();
    expect(r.ok && r.ttmRevenue).toBe(LAST_KNOWN_TTM.ttmRevenue);
  });
});
