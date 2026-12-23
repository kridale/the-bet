import type { SalesFundamentals, SalesQuarter } from "./types";
import { fetchChart } from "./yahoo";
import { LAST_KNOWN_TTM, mergeQuarters, secQuarters, ttmRevenue as computeTtm, type Quarter } from "./secRevenue";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SEC_UA = "the-bet scoreboard (https://the-bet-ruddy.vercel.app)";
const CIK = "0001181412";
const TTL_MS = 60 * 60 * 1000;

let cache: { at: number; value: SalesFundamentals } | null = null;

async function yahooSession() {
  const seed = await fetch("https://fc.yahoo.com", {
    headers: { "User-Agent": UA },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const rows = typeof seed.headers.getSetCookie === "function" ? seed.headers.getSetCookie() : [];
  const cookie = rows.map((row) => row.split(";")[0]).filter(Boolean).join("; ");
  const crumbRes = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb", {
    headers: { "User-Agent": UA, Cookie: cookie, Accept: "text/plain" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!crumbRes.ok) throw new Error(`Yahoo crumb responded ${crumbRes.status}.`);
  const crumb = (await crumbRes.text()).trim();
  if (!crumb || crumb.includes("<")) throw new Error("Yahoo did not return a crumb.");
  return { cookie, crumb };
}

async function yahooJson(path: string, session: { cookie: string; crumb: string }) {
  const joiner = path.includes("?") ? "&" : "?";
  const url = `https://query1.finance.yahoo.com${path}${joiner}crumb=${encodeURIComponent(session.crumb)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json", Cookie: session.cookie },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Yahoo responded ${res.status}.`);
  return res.json();
}

async function secJson(url: string) {
  const res = await fetch(url, {
    headers: { "User-Agent": SEC_UA, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`SEC responded ${res.status}.`);
  return res.json();
}

function latestFilingUrl(submissions: {
  filings?: { recent?: { form?: string[]; accessionNumber?: string[]; primaryDocument?: string[] } };
}) {
  const recent = submissions.filings?.recent;
  const forms = recent?.form ?? [];
  const index = forms.findIndex((form) => form === "10-Q" || form === "10-K");
  if (index < 0) return null;
  const accession = (recent?.accessionNumber?.[index] ?? "").replace(/-/g, "");
  const doc = recent?.primaryDocument?.[index];
  if (!accession || !doc) return null;
  return `https://www.sec.gov/Archives/edgar/data/${Number(CIK)}/${accession}/${doc}`;
}

type TimedValue = { asOfDate?: string; periodType?: string; reportedValue?: { raw?: number } };

function readSeries(payload: { timeseries?: { result?: Array<Record<string, unknown>> } }, key: string) {
  const rows = payload.timeseries?.result?.flatMap((item) => {
    const series = item[key];
    return Array.isArray(series) ? series as TimedValue[] : [];
  }) ?? [];
  const values = new Map<string, number>();
  for (const row of rows) {
    const amount = row.reportedValue?.raw;
    if (!row.asOfDate || amount == null || !(amount > 0)) continue;
    if (key === "quarterlyTotalRevenue" && row.periodType !== "3M") continue;
    values.set(row.asOfDate, amount);
  }
  return values;
}

function yahooQuarters(revenues: Map<string, number>) {
  return [...revenues.entries()].map(([end, revenue]) => ({ end, revenue, source: "yahoo" as const }));
}

function sessionDate(unixSeconds: number) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unixSeconds * 1000));
}

function closesByDate(result: { timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }) {
  const stamps = result.timestamp ?? [];
  const closes = result.indicators?.quote?.[0]?.close ?? [];
  const byDate = new Map<string, number>();
  stamps.forEach((stamp, index) => {
    const close = closes[index];
    if (close == null || !(close > 0)) return;
    byDate.set(sessionDate(stamp), Number(close.toFixed(2)));
  });
  return byDate;
}

async function loadSalesFundamentals(): Promise<SalesFundamentals> {
  // SEC is the primary source; Yahoo is optional (shares, market caps, revenue fallback).
  const yahoo = yahooSession().catch(() => null);
  const fromYahoo = (path: string) => yahoo.then((s) => (s ? yahooJson(path, s) : null)).catch(() => null);
  const [summary, series, facts, submissions, chart] = await Promise.all([
    fromYahoo("/v10/finance/quoteSummary/SPCX?modules=defaultKeyStatistics"),
    fromYahoo(
      "/ws/fundamentals-timeseries/v1/finance/timeseries/SPCX?symbol=SPCX&type=quarterlyTotalRevenue,quarterlyMarketCap&period1=1400000000&period2=1900000000"
    ),
    secJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${CIK}.json`).catch(() => null),
    secJson(`https://data.sec.gov/submissions/CIK${CIK}.json`).catch(() => null),
    fetchChart("SPCX", {
      period1: "1577836800",
      period2: String(Math.floor(Date.now() / 1000) + 86_400),
      interval: "1d",
    }).catch(() => null),
  ]);
  return buildSalesFundamentals({ summary, series, facts, submissions, chart });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Payload = any;

export function buildSalesFundamentals(input: {
  summary: Payload;
  series: Payload;
  facts: Payload;
  submissions: Payload;
  chart: Payload;
}): SalesFundamentals {
  const { summary, series, facts, submissions, chart } = input;
  const stats = summary?.quoteSummary?.result?.[0]?.defaultKeyStatistics ?? {};
  const implied = Number(stats.impliedSharesOutstanding?.raw);
  const basic = Number(stats.sharesOutstanding?.raw);
  let shares: number | null = implied > 0 ? implied : basic > 0 ? basic : null;
  let shareBasis: "implied" | "basic" | null = implied > 0 ? "implied" : basic > 0 ? "basic" : null;

  const sec = facts ? secQuarters(facts) : [];
  const revenues = series ? readSeries(series, "quarterlyTotalRevenue") : new Map<string, number>();
  const marketCaps = series ? readSeries(series, "quarterlyMarketCap") : new Map<string, number>();
  const merged: Quarter[] = mergeQuarters(sec, yahooQuarters(revenues));
  const closes = chart ? closesByDate(chart) : new Map<string, number>();
  const live = computeTtm(merged);
  const withMarket = (list: Quarter[]): SalesQuarter[] =>
    list.map((q) => ({ ...q, close: closes.get(q.end) ?? null, marketCap: marketCaps.get(q.end) ?? null }));
  const common = {
    secFilingUrl: submissions ? latestFilingUrl(submissions) : null,
    yahooUrl: "https://finance.yahoo.com/quote/SPCX/key-statistics/",
  };

  if (live == null) {
    // No usable live TTM window (e.g. SEC and Yahoo both down on a cold start):
    // serve the documented last-known TTM instead of rendering "—".
    if (shares == null) {
      shares = LAST_KNOWN_TTM.shares;
      shareBasis = "implied";
    }
    // Static figures fill only quarters live data lacks; live quarters always win.
    const known: Quarter[] = mergeQuarters(
      merged,
      LAST_KNOWN_TTM.quarters.map((q) => ({ ...q, source: "sec" as const, basis: "static" as const }))
    );
    // If live data already has a quarter newer than the static TTM, the static TTM is stale: show none.
    const newest = merged.length ? merged[merged.length - 1].end : "";
    const stale = newest > LAST_KNOWN_TTM.asOf;
    return {
      ok: true,
      shares,
      shareBasis,
      ttmRevenue: stale ? null : LAST_KNOWN_TTM.ttmRevenue,
      ttmBasis: "last-known",
      asOf: stale ? newest : LAST_KNOWN_TTM.asOf,
      quarters: withMarket(known),
      ...common,
    };
  }

  const quarters = withMarket(merged);
  return { ok: true, shares, shareBasis, ttmRevenue: live, ttmBasis: "live", asOf: quarters[quarters.length - 1].end, quarters, ...common };
}

export async function getSalesFundamentals(): Promise<SalesFundamentals> {
  if (cache && Date.now() - cache.at < TTL_MS && cache.value.ok) return cache.value;
  try {
    const value = await loadSalesFundamentals();
    // Never cache the static last-known fallback, so the next request retries live sources.
    if (value.ok && value.ttmBasis !== "last-known") cache = { at: Date.now(), value };
    else if (cache?.value.ok) return { ...cache.value, ttmBasis: "last-known" };
    return value;
  } catch (error) {
    if (cache?.value.ok) return { ...cache.value, ttmBasis: "last-known" };
    void error;
    return buildSalesFundamentals({ summary: null, series: null, facts: null, submissions: null, chart: null });
  }
}
