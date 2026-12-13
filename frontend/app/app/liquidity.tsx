"use client";

import type { CardRef, Suggestion } from "../../lib/actions";
import { formatShort } from "../../lib/assets";
import type { MarketColumn, Token } from "../../lib/market";
import { withdrawalFor } from "../../lib/quote";
import { percent, useApp } from "./shell";

// The Liquidity screen: the balance with its "+" faucet, two pills, then one card per market.

type Task = Extract<Suggestion, { kind: "card" }>;
const short = (q: bigint, t: Token) => formatShort(q, t.decimals);

// ponytail: preprod still holds the markets under their first tickers; drop this when they are redeployed as lXAU, lXAG and lSPY.
const DEPLOYED_AS: Record<string, string> = { tXAU: "lXAU", tXAG: "lXAG" };

/** One small drawing per asset; the ticker beside it is the text, so it is decor. */
export function AssetArt({ ticker }: { ticker: string }) {
  const art: Record<string, React.ReactElement> = {
    lXAU: <>
      <path d="M8 46h48l-8-18H16z" fill="#e2b53e" stroke="#9a7412" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M16 28h32l-4-7H20z" fill="#f3d98a" stroke="#9a7412" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M22 38h14" stroke="#fbe9b3" strokeWidth="2" strokeLinecap="round" />
    </>,
    lXAG: <>
      {[42, 34, 26].map((y) => <g key={y}>
        <path d={`M14 ${y}v6c0 3.3 8 6 18 6s18-2.7 18-6v-6`} fill="#b4bac4" stroke="#6f7682" strokeWidth="1.5" />
        <ellipse cx="32" cy={y} rx="18" ry="6" fill="#dde1e7" stroke="#6f7682" strokeWidth="1.5" />
      </g>)}
    </>,
    lSPY: <>
      <rect x="10" y="12" width="44" height="40" rx="3" fill="#e8edf7" stroke="#3f5a8c" strokeWidth="1.5" />
      {[[16, 40, 8], [26, 34, 14], [36, 28, 20]].map(([x, y, h]) => <rect key={x} x={x} y={y} width="6" height={h} fill="#9fb3d9" />)}
      <path d="M15 38l10-7 9 3 15-14" fill="none" stroke="#3f5a8c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </>,
  };
  return (
    <svg className="art" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
      {art[ticker] ?? art[DEPLOYED_AS[ticker] ?? ""] ?? <>
        <circle cx="32" cy="32" r="20" fill="#f3f3f3" stroke="#c9cdd9" strokeWidth="1.5" />
        <circle cx="32" cy="32" r="12" fill="none" stroke="#c9cdd9" strokeWidth="1.5" />
      </>}
    </svg>
  );
}

function MarketCard({ m, t }: { m: MarketColumn; t: Token }) {
  const p = m.pool;
  return (
    <section className="card market" aria-label={`${m.ticker} market`}>
      <AssetArt ticker={m.ticker} />
      <h3>{m.ticker} <span className="hint">{m.name}</span></h3>
      {!p ? <p className="hint">No pool yet</p> : <>
        <p className="hero">{percent(p.supplyRateBps)}<small>Deposit APY</small></p>
        <p className="hint">Borrow {percent(p.rateBpsYear)}</p>
        <div className="chart" role="img" aria-label={`${percent(p.utilizationBps)} lent`}><div className="track thin"><i className="accent" style={{ width: `${Number(p.utilizationBps) / 100}%` }} /></div></div>
        <small className="hint">{Math.round(Number(p.utilizationBps) / 100)}% lent · {short(p.cash, t)} available</small>
        {m.shares > 0n && <p className="mine">You have {short(withdrawalFor(m.shares, p.datum, p.cash), t)} {t.ticker}</p>}
      </>}
    </section>
  );
}

/** `children`: drawn in place of the pills; with no wallet, the connect call to action and no task at all. */
export function Liquidity({ list, open, on, children }: { list: Suggestion[]; open: (ref: CardRef, said: string) => void; on?: string; children?: React.ReactNode }) {
  const { market } = useApp();
  const s = market.status === "live" ? market.snapshot : null;
  const tasks = list.filter((x): x is Task => x.kind === "card");
  const faucet = tasks.find((x) => x.quiet);
  const pills = tasks.filter((x) => !x.quiet);
  const button = (x: Task, cls: string, body: React.ReactNode = x.label, label?: string) => (
    <button key={x.id} className={`${cls} ${on === x.label ? "on" : ""}`} onClick={() => open(x.ref, x.label)} disabled={Boolean(x.disabled)} title={x.disabled ?? label} aria-label={label}>{body}</button>
  );
  if (!s) return null;
  const t = s.tokens.stable, me = s.wallet;
  const why = pills.filter((x) => x.disabled);
  return (
    <section className="liquidity" aria-label="Liquidity">
      <header>
        <h1>Liquidity</h1>
        <p className="balance hint">
          {me ? `${short(me.stable, t)} ${t.ticker} in your wallet` : " "}
          {faucet && button(faucet, "plus", <span aria-hidden="true">+</span>, faucet.label)}
        </p>
      </header>
      {children ?? <div className="pills">{pills.map((x) => button(x, x.primary ? "primary" : ""))}</div>}
      {why.length > 0 && <p className="hint why">{why.map((x) => `${x.label}: ${x.disabled}`).join(" · ")}</p>}
      <div className="trio">{s.markets.map((m) => <MarketCard key={m.ticker} m={m} t={t} />)}</div>
    </section>
  );
}
