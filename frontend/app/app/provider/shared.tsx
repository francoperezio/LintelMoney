"use client";
// What the Lender screens share: the snapshot gate, the value of a market's shares and the done → Success switch.

import { useState, type ReactNode } from "react";
import { formatShort } from "../../../lib/assets";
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
  if (market.status === "error") return <Empty title="Could not read the markets">{market.reason}</Empty>;
  if (market.status !== "live") return <Empty title="Reading the markets">No market data yet.</Empty>;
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
