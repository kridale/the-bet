import { describe, expect, it } from "vitest";
import { secQuarters, ttmRevenue, type CompanyFacts } from "./secRevenue";

// Live smoke test against SEC companyfacts. Opt-in: LIVE_SEC=1 npm test
describe.runIf(process.env.LIVE_SEC === "1")("live SEC companyfacts", () => {
  it("computes a positive TTM with no gaps for SPCX", async () => {
    const res = await fetch("https://data.sec.gov/api/xbrl/companyfacts/CIK0001181412.json", {
      headers: { "User-Agent": "the-bet scoreboard (https://the-bet-ruddy.vercel.app)", Accept: "application/json" },
    });
    expect(res.ok).toBe(true);
    const quarters = secQuarters((await res.json()) as CompanyFacts);
    const ttm = ttmRevenue(quarters);
    console.log("live TTM", ttm, quarters.slice(-4));
    expect(ttm).toBeGreaterThanOrEqual(32_043_000_000);
  }, 20000);
});
