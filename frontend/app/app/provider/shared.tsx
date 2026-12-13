"use client";
// What the Lender screens share: the snapshot gate, the value of a market's shares and the done → Success switch.

import { useState, type ReactNode } from "react";
import { formatShort } from "../../../lib/assets";
import { t as tr } from "../../../lib/i18n";
import type { MarketColumn, MarketSnapshot, Token } from "../../../lib/market";
import { withdrawalFor } from "../../../lib/quote";
import { DoneContext, useApp } from "../shell";
import { Empty, Success, type Action } from "../ui";
import "./provider.css";

export const usd = (q: bigint, t: Token) => formatShort(q, t.decimals);

/** What the wallet's shares of `m` are worth now (the pool's share value), and what it can take out today (capped by pool cash). */
export function position(m: MarketColumn) {
  const p = m.pool;
  if (!p || m.shares <= 0n) return { value: 0n, max: 0n };
  const value = withdrawalFor(m.shares, p.datum, p.cash);
  return { value, max: value < p.cash ? value : p.cash };
}

/** Renders `children` with the live snapshot, or the reason there is none. Read-only data renders without a wallet. */
export function WithSnapshot({ children }: { children: (s: MarketSnapshot) => ReactNode }) {
  const { market } = useApp();
  if (market.status === "error") return <Empty title={tr("Could not read the markets")}>{market.reason}</Empty>;
  if (market.status !== "live") return <Empty title={tr("Reading the markets")}>{tr("No market data yet.")}</Empty>;
  return <>{children(market.snapshot)}</>;
}

/** A form that turns into the Success screen once its `Sign` lands on-chain. */
export function Flow({ success, children }: { success: (hash: string) => { title: string; subtitle?: ReactNode; actions: Action[] }; children: ReactNode }) {
  const [hash, setHash] = useState<string | null>(null);
  if (hash) return <Success {...success(hash)} hash={hash} />;
  return <DoneContext.Provider value={(_, h) => setHash(h)}>{children}</DoneContext.Provider>;
}

/** `?m=<slug>` picks the market; else the first with a pool. */
export const pickMarket = (s: MarketSnapshot, slug: string | null) =>
  s.markets.find((m) => m.ticker.toLowerCase() === slug)?.ix ?? s.markets.find((m) => m.pool)?.ix ?? 0;

/** The pool as a ring: how much of it is lent, with the three figures beside it. Figures are already formatted. */
export function PoolRing({ used, total, lent, free, currency }: { used: number; total: string; lent: string; free: string; currency: string }) {
  const u = Math.min(1, Math.max(0, used)), R = 44, C = 2 * Math.PI * R;
  return (
    <div className="p-pool" role="img" aria-label={tr("Lent {lent} of the {currency} {total} pool, {free} free", { lent, currency, total, free })}>
      <div className="p-ring">
        <svg viewBox="0 0 112 112" aria-hidden="true">
          <circle className="fo" cx="56" cy="56" r={R} />
          {u > 0 && <circle className="us" cx="56" cy="56" r={R} strokeDasharray={`${(C * u).toFixed(1)} ${C.toFixed(1)}`} transform="rotate(-90 56 56)" />}
        </svg>
        <span className="c"><b>{Math.round(u * 100)} %</b><small>{tr("in use")}</small></span>
      </div>
      <div className="p-ley">
        <p className="t"><span>{tr("Pool")}</span><b>{currency} {total}</b></p>
        <p><i className="us" /><span>{tr("Lent")}</span><b>{lent}</b></p>
        <p><i className="fo" /><span>{tr("Free")}</span><b>{free}</b></p>
      </div>
    </div>
  );
}

/** ponytail: the market's short name for a segmented control is the first word of its name (Gold, Silver, Berkshire); add a field to the market if a name ever needs more. */
export const shortName = (m: MarketColumn) => tr(m.name.split(" ")[0]) || m.ticker;
