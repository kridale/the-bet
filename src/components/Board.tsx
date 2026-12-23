"use client";

import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import LiftoffHeroCanvas from "./LiftoffHeroCanvas";
import { SETTLEMENT_TARGET, SPCX } from "@/lib/contract";
import {
  formatCalendar,
  formatCompactUsd,
  formatEt,
  formatMultiple,
  formatNok,
  formatQuarterTick,
  formatShareCount,
  formatShort,
  formatSignedPct,
  formatSignedUsd,
  formatUsd,
  marketLabel,
  zonedTimeToUtc,
} from "@/lib/format";
import { settled } from "@/lib/settlement";
import type { SalesFundamentals, SpcxSnapshot } from "@/lib/types";

function BrandMark() {
  return (
    <svg className="mark-svg" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.5 19 15l-7-3.6L5 15z" fill="currentColor" />
      <path d="M12 15.2v6.3M8.6 17.4v2.4M15.4 17.4v2.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Aerospace reticle at the live price: broken ring, crosshair ticks, thrust chevron. */
function Reticle() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="22" fill="rgba(5,7,13,.72)" stroke="currentColor" strokeWidth="1.5" strokeDasharray="25.5 9.05" strokeDashoffset="12.75" />
      <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeOpacity=".32" strokeWidth="1" strokeDasharray="1.5 5.83" />
      <path d="M32 1v9M32 54v9M1 32h9M54 32h9" stroke="currentColor" strokeWidth="1.5" />
      <path d="M32 20.5 41 38l-9-4.4L23 38z" fill="#f6f3ee" />
      <path d="M27.4 41.5 32 39.2l4.6 2.3M28.8 45.6l3.2-1.6 3.2 1.6" fill="none" stroke="#ff8533" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Countdown() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const target = zonedTimeToUtc(
    SETTLEMENT_TARGET.year,
    SETTLEMENT_TARGET.month,
    SETTLEMENT_TARGET.day,
    SETTLEMENT_TARGET.hour,
    SETTLEMENT_TARGET.minute,
    SETTLEMENT_TARGET.timeZone
  );
  const remain = now == null ? null : Math.max(0, target - now);
  const parts = remain == null
    ? null
    : {
        d: Math.floor(remain / 86_400_000),
        h: Math.floor((remain % 86_400_000) / 3_600_000),
        m: Math.floor((remain % 3_600_000) / 60_000),
        s: Math.floor((remain % 60_000) / 1000),
      };
  const cell = (value: number | null, label: string) => (
    <div key={label}>
      <b>{value == null ? "––" : String(value).padStart(2, "0")}</b>
      <span>{label}</span>
    </div>
  );
  return (
    <div className="clock" aria-label="Countdown to the 19 November 2027 New York close">
      <i className="tminus" aria-hidden="true">T−</i>
      {cell(parts?.d ?? null, "Days")}
      {cell(parts?.h ?? null, "Hrs")}
      {cell(parts?.m ?? null, "Min")}
      {cell(parts?.s ?? null, "Sec")}
    </div>
  );
}

function aheadOf(price: number, strike: number) {
  const cents = Math.round(price * 100) - Math.round(strike * 100);
  if (cents < 0) return "wagon" as const;
  if (cents > 0) return "claw" as const;
  return "tie" as const;
}

function spreadLabels(items: { key: string; pct: number }[]) {
  const sorted = [...items].sort((a, b) => a.pct - b.pct).map((item) => ({ ...item }));
  const gap = 11;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].pct - sorted[i - 1].pct < gap) {
      const mid = (sorted[i].pct + sorted[i - 1].pct) / 2;
      sorted[i - 1].pct = mid - gap / 2;
      sorted[i].pct = mid + gap / 2;
    }
  }
  if (sorted.length && sorted[0].pct < 4) {
    const shift = 4 - sorted[0].pct;
    sorted.forEach((item) => { item.pct += shift; });
  }
  const last = sorted[sorted.length - 1];
  if (last && last.pct > 94) {
    const shift = last.pct - 94;
    sorted.forEach((item) => { item.pct -= shift; });
  }
  return Object.fromEntries(sorted.map((item) => [item.key, item.pct]));
}

function FlightPath({ price, strike, reference }: { price: number | null; strike: number; reference: number }) {
  const anchor = price ?? reference;
  const low = Math.min(anchor, reference, strike);
  const high = Math.max(anchor, reference, strike);
  const span = Math.max(high - low, 8);
  const min = low - span * 0.28;
  const max = high + span * 0.32;
  const pct = (value: number) => ((value - min) / (max - min)) * 100;
  const strikePct = pct(strike);
  const refPct = pct(reference);
  const pricePct = price == null ? null : pct(price);
  const labels = spreadLabels([
    { key: "strike", pct: strikePct },
    { key: "ref", pct: refPct },
    ...(pricePct == null ? [] : [{ key: "now", pct: pricePct }]),
  ]);

  const gap = price == null ? null : price - strike;
  const title = gap == null
    ? "No live fix"
    : gap < 0
      ? `${formatUsd(Math.abs(gap))} under the strike`
      : gap > 0
        ? `${formatUsd(gap)} over the strike`
        : "Sitting on the strike";

  const lead = (from: number, to: number) => `0,${100 - from} 30,${100 - from} 70,${100 - to} 100,${100 - to}`;

  return (
    <article className="panel flight" data-reveal>
      <p className="kicker">Flight path</p>
      <h2 className="track-title">{title}</h2>
      <p className="lede">
        {price == null
          ? "The gauge is waiting for a Yahoo quote. The strike stays $150.68. No price is filled in."
          : `${formatSignedPct((gap! / strike) * 100)} versus the ${formatUsd(strike)} strike. Cyan is under, flame is over.`}
      </p>
      <div className="gauge">
        <div className="zone over" style={{ bottom: `${strikePct}%` }} />
        <div className="zone under" style={{ height: `${strikePct}%` }} />
        <div className="ticks" />
        <div className="rail">
          <div className="rail-over" style={{ bottom: `${strikePct}%` }} />
          <div className="rail-under" style={{ height: `${strikePct}%` }} />
        </div>
        <svg className="leads" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline className="ref" points={lead(refPct, labels.ref)} vectorEffect="non-scaling-stroke" />
          <polyline className="strike" points={lead(strikePct, labels.strike)} vectorEffect="non-scaling-stroke" />
          {pricePct != null && <polyline className="now" points={lead(pricePct, labels.now)} vectorEffect="non-scaling-stroke" />}
        </svg>
        <div className="tick-ref" style={{ bottom: `${refPct}%` }} />
        <div className="beam" style={{ bottom: `${strikePct}%` }} />
        {pricePct != null && gap != null && (
          <div className={`reticle ${gap < 0 ? "under" : gap > 0 ? "over" : "level"}`} style={{ bottom: `${pricePct}%` }}>
            <Reticle />
          </div>
        )}
        <div className="tlabel ref" style={{ bottom: `${labels.ref}%` }}>
          <b>{formatUsd(reference)}</b>
          <span>Ref 18 Nov</span>
        </div>
        <div className="tlabel strike" style={{ bottom: `${labels.strike}%` }}>
          <b>{formatUsd(strike)}</b>
          <span>Strike</span>
        </div>
        {price != null && pricePct != null && (
          <div className="tlabel now" style={{ bottom: `${labels.now}%` }}>
            <b>{formatUsd(price)}</b>
            <span>Now</span>
          </div>
        )}
      </div>
    </article>
  );
}

/** Where the price sits around the strike. The strike is the centre, the ends are 5% either side. */
function TugOfWar({ price, strike }: { price: number | null; strike: number }) {
  const lean = price == null ? 0 : Math.max(-1, Math.min(1, (price - strike) / strike / 0.05));
  const at = 50 + lean * 46;
  return (
    <div
      className="tug"
      role="img"
      aria-label={price == null ? "No live price to place around the strike" : `${formatUsd(price)}, ${formatSignedUsd(price - strike)} from the ${formatUsd(strike)} strike`}
    >
      <div className="tug-track">
        {price != null && (
          <>
            <div className={lean < 0 ? "tug-fill under" : "tug-fill over"} style={{ left: `${Math.min(50, at)}%`, width: `${Math.abs(at - 50)}%` }} />
            <div className="tug-now" style={{ left: `${at}%` }} />
          </>
        )}
        <div className="tug-strike" />
      </div>
      <div className="tug-labels">
        <span>Under</span>
        <b>{formatUsd(strike)}</b>
        <span>Over</span>
      </div>
    </div>
  );
}

function PriceChart({ points, strike, reference }: { points: { date: string; close: number }[]; strike: number; reference: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const areaFill = `${useId().replace(/:/g, "")}-area`;
  const geometry = useMemo(() => {
    if (!points.length) return null;
    const values = points.map((point) => point.close).concat(strike, reference);
    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const span = Math.max(maxV - minV, 1);
    const lo = minV - span * 0.18;
    const hi = maxV + span * 0.32;
    const y = (value: number) => ((hi - value) / (hi - lo)) * 100;
    const x = (index: number) => (points.length === 1 ? 50 : (index / (points.length - 1)) * 100);
    return { lo, hi, y, x };
  }, [points, strike, reference]);

  if (!points.length || !geometry) {
    return <p className="missing">Daily closes since 18 Nov 2026 are unavailable. No line was invented.</p>;
  }

  const { lo, hi, y, x } = geometry;
  const active = hover ?? points.length - 1;
  const line = points.map((point, index) => `${x(index)},${y(point.close)}`).join(" ");
  const area = `0,100 ${points.map((point, index) => `${x(index)},${y(point.close)}`).join(" ")} 100,100`;
  const showDots = points.length <= 24;
  const labelIndexes = points.length <= 5
    ? points.map((_, index) => index)
    : [0, Math.floor((points.length - 1) / 2), points.length - 1];
  const ticks = [hi, (hi + lo) / 2, lo];

  return (
    <>
      <p className="readout">
        <b>{formatUsd(points[active].close)}</b> · {formatCalendar(points[active].date)}
      </p>
      <div className="legend">
        <span><i className="swatch" /> Close</span>
        <span><i className="swatch strike" /> Strike {formatUsd(strike)}</span>
        <span><i className="swatch ref" /> Ref {formatUsd(reference)}</span>
      </div>
      <div className="chart-body">
        <div className="ylabels">
          {ticks.map((tick) => {
            const top = y(tick);
            const style = top < 12
              ? { top: 0, transform: "none" }
              : top > 88
                ? { top: "auto", bottom: 0, transform: "none" }
                : { top: `${top}%` };
            return <span key={tick} style={style}>${Math.round(tick)}</span>;
          })}
        </div>
        <div
          className="plot"
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const ratio = (event.clientX - rect.left) / rect.width;
            const index = points.length === 1
              ? 0
              : Math.round(Math.min(1, Math.max(0, ratio)) * (points.length - 1));
            setHover(index);
          }}
          onPointerLeave={() => setHover(null)}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`SPCX daily closes from ${points[0].date} to ${points[points.length - 1].date}. Latest ${formatUsd(points[points.length - 1].close)}. Strike ${formatUsd(strike)}.`}>
            <defs>
              <linearGradient id={areaFill} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#ff8533" stopOpacity="0.42" />
                <stop offset="0.42" stopColor="#c84bff" stopOpacity="0.24" />
                <stop offset="0.78" stopColor="#38d9ff" stopOpacity="0.14" />
                <stop offset="1" stopColor="#38d9ff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <polygon points={area} fill={`url(#${areaFill})`} />
            <polyline className="line-glow" points={line} vectorEffect="non-scaling-stroke" />
            <polyline className="line" points={line} vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="hline ref" style={{ top: `${y(reference)}%` }} />
          <div className="hline strike" style={{ top: `${y(strike)}%` }} />
          {hover != null && <div className="cursor" style={{ left: `${x(active)}%` }} />}
          <div className="beacon" style={{ left: `${x(points.length - 1)}%`, top: `${y(points[points.length - 1].close)}%` }} />
          {points.map((point, index) => (
            (showDots || index === active) ? (
              <button
                key={point.date}
                type="button"
                className={index === active ? "dot active" : "dot"}
                style={{ left: `${x(index)}%`, top: `${y(point.close)}%` }}
                aria-label={`${formatCalendar(point.date)} ${formatUsd(point.close)}`}
                onClick={() => setHover(index)}
              />
            ) : null
          ))}
        </div>
      </div>
      <div className="xlabels">
        <span />
        <div className="xrow">
          {labelIndexes.map((index) => {
            const align = index === 0 ? "start" : index === points.length - 1 ? "end" : "mid";
            return (
              <span key={points[index].date} data-align={align} style={{ left: `${x(index)}%` }}>
                {formatShort(points[index].date)}
              </span>
            );
          })}
        </div>
      </div>
    </>
  );
}

function ratio(price: number | null, base: number | null) {
  if (price == null || base == null || !(price > 0) || !(base > 0)) return null;
  return price / base;
}

function quarterGap(start: string, end: string) {
  return (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000;
}

function RevenueBars({ quarters }: { quarters: Extract<SalesFundamentals, { ok: true }>["quarters"] }) {
  const maxRevenue = Math.max(...quarters.map((quarter) => quarter.revenue));
  const rated = quarters.flatMap((quarter, index) => (
    quarter.marketCap != null && quarter.close != null ? [{ index, multiple: quarter.marketCap / (quarter.revenue * 4) }] : []
  ));
  const maxMultiple = rated.length ? Math.max(...rated.map((point) => point.multiple)) : 0;
  const x = (index: number) => ((index + 0.5) / quarters.length) * 100;
  const y = (multiple: number) => 8 + (1 - multiple / (maxMultiple * 1.2)) * 84;
  const line = rated.map((point, index) => `${index === 0 ? "M" : "L"}${x(point.index).toFixed(2)},${y(point.multiple).toFixed(2)}`).join(" ");

  return (
    <div className="bars" role="img" aria-label="Quarterly revenue with quarter-on-quarter growth">
      {rated.length > 1 && (
        <svg className="ps-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={line} fill="none" stroke="#f5d08a" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      {quarters.map((quarter, index) => {
        const previous = index > 0 ? quarters[index - 1] : null;
        const consecutive = previous != null && quarterGap(previous.end, quarter.end) >= 80 && quarterGap(previous.end, quarter.end) <= 100;
        const growth = consecutive ? (quarter.revenue - previous.revenue) / previous.revenue * 100 : null;
        const latest = index === quarters.length - 1;
        const point = rated.find((item) => item.index === index);
        return (
          <div className="bar-col" key={quarter.end}>
            <div className={growth == null ? "qoq" : growth >= 0 ? "qoq up" : "qoq down"}>
              {growth == null ? "" : formatSignedPct(growth, 0)}
            </div>
            <div className="bar-track">
              <div className={latest ? "bar latest" : "bar"} style={{ height: `${(quarter.revenue / maxRevenue) * 100}%` }} />
            </div>
            <div className="bar-label">{formatQuarterTick(quarter.end)}</div>
            <div className="bar-rev">{formatCompactUsd(quarter.revenue)}</div>
            {rated.length > 1 && <div className="bar-rate">{point ? formatMultiple(point.multiple) : "\u00a0"}</div>}
          </div>
        );
      })}
    </div>
  );
}

function SalesCard({
  price,
  strike,
  referencePrice,
  sales,
}: {
  price: number | null;
  strike: number;
  referencePrice: number;
  sales: SalesFundamentals | null;
}) {
  const book = sales?.ok ? sales : null;
  const latest = book?.quarters[book.quarters.length - 1] ?? null;
  const annualized = latest ? latest.revenue * 4 : null;
  const shares = book?.shares ?? null;
  const cap = price != null && shares != null ? price * shares : null;
  const runRate = ratio(cap, annualized);
  const ttm = ratio(price != null && shares != null ? price * shares : null, book?.ttmRevenue ?? null);
  const strikeRate = ratio(shares != null ? strike * shares : null, annualized);
  const referenceRate = ratio(shares != null ? referencePrice * shares : null, annualized);
  const ttmWindow = book?.quarters.slice(-4) ?? [];
  const hasLine = (book?.quarters.filter((quarter) => quarter.close != null && quarter.marketCap != null).length ?? 0) > 1;

  return (
    <section className="panel sales" data-reveal>
      <p className="kicker">Last quarter ×4</p>
      <h2 className="track-title">P/S, run-rate</h2>
      <p className={runRate == null ? "ps missing" : "ps"}>{runRate == null ? "—" : formatMultiple(runRate)}</p>
      <p className="lede">
        {latest && annualized
          ? `Quarter ended ${formatCalendar(latest.end)}. ${formatCompactUsd(latest.revenue)} × 4 = ${formatCompactUsd(annualized)}.`
          : "Run-rate P/S is unavailable. The latest quarter or the share count did not come back, so nothing here is filled in."}
      </p>
      {book && (
        <>
          <div className="contextgrid triples">
            <div>
              <span>TTM P/S</span>
              <strong>{ttm == null ? "—" : formatMultiple(ttm)}</strong>
            </div>
            <div>
              <span>At {formatUsd(strike)}</span>
              <strong>{strikeRate == null ? "—" : formatMultiple(strikeRate)}</strong>
            </div>
            <div>
              <span>At {formatUsd(referencePrice)}</span>
              <strong>{referenceRate == null ? "—" : formatMultiple(referenceRate)}</strong>
            </div>
          </div>
          <RevenueBars quarters={book.quarters} />
          {hasLine && <p className="fine">The line is run-rate P/S at that quarter’s close, using Yahoo’s market cap on the quarter-end date. Earlier quarters have no listed close.</p>}
          <div className="statgrid">
            <div>
              <span>Market cap</span>
              <strong>{cap == null ? "—" : formatCompactUsd(cap)}</strong>
            </div>
            <div>
              <span>Last quarter</span>
              <strong>{latest ? formatCompactUsd(latest.revenue) : "—"}</strong>
            </div>
            <div>
              <span>TTM revenue</span>
              <strong>{book.ttmRevenue == null ? "—" : formatCompactUsd(book.ttmRevenue)}</strong>
            </div>
            <div>
              <span>{book.shareBasis === "implied" ? "Implied shares" : "Shares"}</span>
              <strong>{shares == null ? "—" : formatShareCount(shares)}</strong>
            </div>
          </div>
          <p className="fine">
            The strike and 18 Nov 2026 multiples use today’s share count and the latest quarter’s run-rate, not the multiple printed on those dates.
            SEC quarters replace Yahoo when the filing reports that quarter.
          </p>
          {book.ttmRevenue != null && (
            <p className="fine">
              {book.ttmBasis === "last-known"
                ? `TTM revenue is the last verified figure, four quarters to ${formatCalendar(book.asOf)}. A fresh SEC or Yahoo read did not come back, so it may be out of date.`
                : `TTM revenue is the four quarters to ${formatCalendar(book.asOf)}.${ttmWindow.some((q) => q.basis === "derived" || q.basis === "s1") ? " Quarters SEC reports only as year-to-date totals are derived from them." : ""}${ttmWindow.some((q) => q.basis === "s1") ? " FY 2025 comes from the S-1 until the 10-K is filed." : ""}`}
            </p>
          )}
          <p className="fine">
            <a href={book.yahooUrl} target="_blank" rel="noreferrer">Yahoo key statistics</a>
            {book.secFilingUrl && (
              <>
                {" · "}
                <a href={book.secFilingUrl} target="_blank" rel="noreferrer">SEC filing</a>
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}

/** Panels are always fully opaque. Those still below the viewport only slide up a few pixels as they arrive. */
function useReveal(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const host = root.current;
    if (!host || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let waiting = [...host.querySelectorAll<HTMLElement>("[data-reveal]")];
    const show = (panel: HTMLElement) => {
      panel.dataset.visible = "true";
      observer.unobserve(panel);
    };
    const observer = new IntersectionObserver((entries) => {
      entries.filter((entry) => entry.isIntersecting).forEach((entry) => show(entry.target as HTMLElement));
    }, { rootMargin: "160px 0px 80px 0px", threshold: 0.01 });
    // Also catches panels a fast scroll jumped straight past, which never intersect.
    const sweep = () => {
      waiting = waiting.filter((panel) => {
        if (panel.dataset.visible) return false;
        if (panel.getBoundingClientRect().top >= window.innerHeight + 160) return true;
        show(panel);
        return false;
      });
      if (!waiting.length) window.removeEventListener("scroll", sweep);
    };
    waiting.forEach((panel) => observer.observe(panel));
    window.addEventListener("scroll", sweep, { passive: true });
    sweep();
    host.classList.add("reveal-ready");
    return () => {
      window.removeEventListener("scroll", sweep);
      observer.disconnect();
      host.classList.remove("reveal-ready");
    };
  }, [root]);
}

function money(amount: number, currency: "USD" | "NOK") {
  return currency === "USD" ? formatUsd(amount) : formatNok(amount);
}

export default function Board({ initial }: { initial: SpcxSnapshot }) {
  const [snap, setSnap] = useState(initial);
  const [stale, setStale] = useState(false);
  const deck = useRef<HTMLDivElement>(null);
  useReveal(deck);

  useEffect(() => {
    let cancel = false;
    const pull = async () => {
      try {
        const res = await fetch("/api/spcx", { cache: "no-store" });
        const data = (await res.json()) as SpcxSnapshot;
        if (cancel) return;
        if (data?.ok) {
          setSnap(data);
          setStale(false);
        } else {
          setStale(true);
        }
      } catch {
        if (!cancel) setStale(true);
      }
    };
    if (!initial.ok) pull();
    const id = window.setInterval(pull, 60_000);
    return () => {
      cancel = true;
      window.clearInterval(id);
    };
  }, [initial.ok]);

  const live = snap.ok ? snap : null;
  const strike = live?.strike ?? SPCX.strike;
  const leader = live ? aheadOf(live.price, strike) : null;
  const distance = live ? live.price - strike : null;
  const splitNote = live && live.splits.length
    ? `Strike adjusted for ${live.splits.map((split) => `${split.numerator}-for-${split.denominator} on ${formatCalendar(split.date)}`).join(", ")}. Contract strike was ${formatUsd(live.contractStrike)}.`
    : null;

  return (
    <main data-leader={leader ?? "none"}>
      <LiftoffHeroCanvas>
        <div className="hero-inner">
          <header className="top">
            <span className="brand"><BrandMark />The Bet</span>
            <span className="feed"><i className={live?.marketState === "OPEN" ? "dot on" : "dot"} />SPCX · Nasdaq</span>
          </header>

          <div className="intro">
            <p className="kicker">Active bet</p>
            <h1>SpaceX</h1>
            <p className="matchup"><b className="wagon">G-WAGON</b> <i>vs</i> <b className="claw">THE CLAW</b></p>
            <p className="company">{live?.name ?? "Space Exploration Technologies"} · SPCX</p>
          </div>

          <div className="hud">
            <div className="price-row">
              {live ? (
                <p className="price" aria-live="polite"><span>$</span>{live.price.toFixed(2)}</p>
              ) : (
                <p className="price missing">—</p>
              )}
              {live?.changePercent != null && (
                <p className={live.changePercent >= 0 ? "pill up" : "pill down"}>
                  {formatSignedPct(live.changePercent)} {live.marketState === "OPEN" ? "today" : "on the day"}
                </p>
              )}
            </div>
            {live ? (
              <p className="asof"><b>{marketLabel(live.marketState)}</b> · {formatEt(live.asOf)}</p>
            ) : (
              <p className="asof missing-quote">Quote unavailable. The server could not reach Yahoo Finance.</p>
            )}
            <div className="metrics">
              <div className="metric strike">
                <span>Strike</span>
                <strong>{formatUsd(strike)}</strong>
              </div>
              <div className={`metric ${distance == null ? "flat" : distance < 0 ? "under" : distance > 0 ? "over" : "flat"}`}>
                <span>Distance</span>
                <strong>{distance == null ? "—" : `${formatSignedUsd(distance)}`}</strong>
              </div>
            </div>
            <div className={`lead-row ${leader ?? "none"}`}>
              <p className="call">
                {leader === "wagon" && "G-WAGON leads"}
                {leader === "claw" && "THE CLAW leads"}
                {leader === "tie" && "Level with the strike"}
                {leader == null && "Waiting on a price"}
              </p>
              {distance != null && (
                <p className="ref-line">{formatSignedPct((distance / strike) * 100)} from the strike. Under is G-WAGON. Over is THE CLAW.</p>
              )}
            </div>
            <Countdown />
            <p className="ref-line settle">
              Settles on the <strong>19 Nov 2027</strong> close, 16:00 New York.
              Reference <strong>{formatUsd(SPCX.referenceClose)}</strong> on 18 Nov 2026 × 1.05 = <strong>{formatUsd(SPCX.strike)}</strong>.
            </p>
            {splitNote && <p className="stale">{splitNote}</p>}
            {stale && live && <p className="stale">Live refresh missed. Showing the last quote.</p>}
          </div>
        </div>
        <div className="scroll-hint" aria-hidden="true">
          Scroll
          <svg viewBox="0 0 24 10"><path d="m2 2 10 6 10-6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </div>
      </LiftoffHeroCanvas>

      <div className="deck" ref={deck}>
        <div className="instruments">
          <FlightPath price={live?.price ?? null} strike={strike} reference={SPCX.referenceClose} />
          <div className="face" data-reveal>
            <article className={`side wagon ${leader === "wagon" ? "lead" : leader ? "trail" : ""}`}>
              <p className="role">Under</p>
              <h2>G-WAGON</h2>
              <p className="need">Wins if SPCX closes under {formatUsd(strike)}.</p>
              <p className="status">{leader === "wagon" ? "Leading" : leader === "tie" ? "On the strike" : leader === "claw" ? "Trailing" : "No quote"}</p>
            </article>
            <TugOfWar price={live?.price ?? null} strike={strike} />
            <article className={`side claw ${leader === "claw" ? "lead" : leader ? "trail" : ""}`}>
              <p className="role">Over</p>
              <h2>THE CLAW</h2>
              <p className="need">Wins if SPCX closes over {formatUsd(strike)}.</p>
              <p className="status">{leader === "claw" ? "Leading" : leader === "tie" ? "On the strike" : leader === "wagon" ? "Trailing" : "No quote"}</p>
            </article>
          </div>
        </div>

        <SalesCard
          price={live?.price ?? null}
          strike={strike}
          referencePrice={live?.referencePrice ?? SPCX.referenceClose}
          sales={live?.sales ?? null}
        />

        <section className="panel" data-reveal>
          <p className="kicker">Tape</p>
          <h2 className="track-title">Since 18 Nov</h2>
          <p className="lede">Daily SPCX closes from the reference session. The orange line is the strike.</p>
          <PriceChart points={live?.history ?? []} strike={strike} reference={SPCX.referenceClose} />
        </section>

        <div className="bottom">
          <article className="panel dinner" data-reveal>
            <p className="kicker">The stakes</p>
            <h2 className="dinner-name">Antoinetta</h2>
            <p className="dinner-line">Loser pays dinner.</p>
            <p className="dinner-sub">One table. Whoever is on the wrong side of the strike picks up the bill.</p>
          </article>
          <article className="panel terms" data-reveal>
            <p className="kicker">Ground rules</p>
            <h2 className="track-title">Fine print</h2>
            <ol>
              <li><strong>Settlement.</strong> SPCX’s official close on 19 November 2027, 16:00 America/New_York. G-WAGON is under. THE CLAW is over.</li>
              <li><strong>Strike.</strong> The 18 November 2026 close was $143.50. Five percent on top is $150.675, which rounds to $150.68.</li>
              <li><strong>A deal.</strong> If SPCX is exchanged for Tesla shares, or the company is acquired, the bet follows the consideration. In a share exchange the strike is divided by the exchange ratio (strike / ratio) and settlement moves to that new share’s close on 19 November 2027. In a cash takeover, the cash per share decides when the deal completes.</li>
              <li><strong>Splits.</strong> Splits and reverse splits adjust the strike by the same ratio. A 2-for-1 turns $150.68 into $75.34. Dividends do not move the strike.</li>
              <li><strong>A dead heat.</strong> A close printed exactly at the strike was not given a winner.</li>
            </ol>
          </article>
        </div>

        <section className="panel hall" data-reveal>
          <p className="kicker">Hall of fame</p>
          <h2 className="track-title">Settled bets</h2>
          <p className="hall-flag">Finished · {formatCalendar(settled.nvda.settlement.date)}</p>
          <p className="bet-name">NVDA vs NHY</p>
          <p className="lede">Total return, dividends included. Each leg in its own currency — FX held constant. Struck {formatCalendar(settled.nvda.strike.date)}.</p>
          <div className="legs">
            {[settled.nvda, settled.nhy].map((leg) => {
              const won = settled.winner?.side === leg.side;
              return (
                <article key={leg.ticker} className={`leg ${leg.ticker === "NVDA" ? "claw" : "wagon"}${won ? " win" : ""}`}>
                  <p className="tag">{leg.ticker} · {leg.exchange}</p>
                  <h3>{leg.side}</h3>
                  <p className="ret">{formatSignedPct(leg.totalReturn)}</p>
                  <p className="lede">Total return</p>
                  {won ? <span className="chip">Winner</span> : <span className="chip pay">Pays</span>}
                  <div className="facts">
                    <div><span>Strike</span><strong>{money(leg.strike.close, leg.currency)}</strong></div>
                    <div><span>Close</span><strong>{money(leg.settlement.close, leg.currency)}</strong></div>
                    <div><span>Dividends</span><strong>{money(leg.dividendsTotal, leg.currency)}</strong></div>
                    <div><span>Price only</span><strong>{formatSignedPct(leg.priceReturn)}</strong></div>
                  </div>
                  <ul className="divs">
                    {leg.dividends.map((dividend) => (
                      <li key={dividend.exDate}>
                        Ex {formatCalendar(dividend.exDate)} · {money(dividend.amount, leg.currency)}
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
          <p className="verdict">
            <strong>{settled.winner?.side} wins</strong> by {Math.abs(settled.margin).toFixed(2)} percentage points. {settled.pays}.
          </p>
          <p className="fine">
            The original clock ran to 21 Nov 2026, 16:00 New York, a Saturday. These closes are the Friday 20 Nov 2026 prints, the last session on or before that instant. Unadjusted Yahoo closes, plus every dividend Yahoo lists with an ex-date inside the window.
          </p>
        </section>

        <footer>
          <p>
            Live SPCX quotes are read on the server from Yahoo Finance, then shown here, so the phone never calls Yahoo itself.
            {live ? ` Last print ${formatEt(live.asOf)}.` : ""}
          </p>
          <p>
            <a href="https://finance.yahoo.com/quote/SPCX/" target="_blank" rel="noreferrer">Yahoo: SPCX</a>
            {" · "}
            <a href="https://finance.yahoo.com/quote/NVDA/" target="_blank" rel="noreferrer">Yahoo: NVDA</a>
            {" · "}
            <a href="https://finance.yahoo.com/quote/NHY.OL/" target="_blank" rel="noreferrer">Yahoo: NHY</a>
          </p>
        </footer>
      </div>
    </main>
  );
}
