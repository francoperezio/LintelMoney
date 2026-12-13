"use client";
// Deposit: pick a market, an amount, see today's yield and the pool, then sign.

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { parseUnits } from "../../../../lib/assets";
import type { MarketSnapshot } from "../../../../lib/market";
import { sharesFor } from "../../../../lib/quote";
import { amount, percent, Sign } from "../../shell";
import { Amount, Chip, Chips, Hero, Notice, Segmented, Tech, Top } from "../../ui";
import { Flow, pickMarket, PoolRing, position, shortName, usd, WithSnapshot } from "../shared";

const PRESETS = ["1000", "10000", "50000"];

function Deposit({ s }: { s: MarketSnapshot }) {
  const slug = useSearchParams().get("m");
  const [ix, setIx] = useState(() => pickMarket(s, slug));
  const [text, setText] = useState("10000");
  const t = s.tokens.stable, me = s.wallet;
  const m = s.markets.find((x) => x.ix === ix) ?? s.markets[0];
  const p = m?.pool;
  const qty = parseUnits(text, t.decimals) ?? 0n;
  const shares = p && qty > 0n ? sharesFor(qty, p.datum, p.cash) : 0n;
  // ponytail: a display estimate at today's APY; the real yield moves with the pool's use.
  const monthly = p ? (qty * p.supplyRateBps) / 10_000n / 12n : 0n;
  return (
    <Flow success={() => ({
      title: `You deposited ${amount(qty, t)}`,
      subtitle: `In the ${m.ticker} pool, earning ${p ? percent(p.supplyRateBps) : "—"} a year at today's use.`,
      actions: [{ label: "Back to my deposits", href: "/app/provider" }],
    })}>
      <Top back="/app/provider" title="Deposit" />
      <h2 className="l-q">Where and how much?</h2>
      <Segmented label="Market" value={ix} onChange={setIx} options={s.markets.map((x) => ({ value: x.ix, label: shortName(x) }))} />
      {!p ? <Notice title="No pool yet">The operator has not created this market&apos;s pool.</Notice> : <>
        <div className="p-pick">
          <Chips label="Quick amounts" value={PRESETS.find((x) => x === text)} onPick={setText} options={PRESETS.map((x) => ({ value: x, label: Number(x).toLocaleString("en") }))} />
          <input className="p-other" inputMode="decimal" placeholder="Other" aria-label={`Or type how much ${t.ticker}`}
            value={PRESETS.includes(text) ? "" : text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Hero label="You would earn a month">
          <Amount value={usd(monthly, t)} currency={t.ticker} />
          <div><Chip>Yields {percent(p.supplyRateBps)} a year</Chip></div>
        </Hero>
        {!m.price?.fresh && <Notice title="Lending paused">No fresh price for {m.ticker}, so its lines cannot draw new dollars. Your deposit is safe and lending resumes when a price arrives.</Notice>}
        <Tech label="How the pool is doing">
          <PoolRing used={Number(p.utilizationBps) / 10_000} total={usd(p.cash + p.borrowed, t)} lent={usd(p.borrowed, t)} free={usd(p.cash, t)} currency={t.ticker} />
          <p className="l-hint">The yield is at today&apos;s use and rises as more of the pool is lent. You can withdraw whatever is free, any time.</p>
        </Tech>
        <Tech rows={[
          ["Open lines", String(m.lines.length)],
          ["Borrow limit (max LTV)", percent(m.settings.current.maxLtvBps)],
          ["Liquidation threshold", percent(m.settings.current.liquidationThresholdBps)],
          ["Protocol fee, of interest", percent(p.feeBps)],
          ["Share value", amount(p.shareValue, t)],
          ["You receive", `about ${usd(shares, m.share)} ${m.share.ticker}`],
          ["You hold now", amount(position(m).value, t)],
          ["Action", "Deposit"],
        ]} />
        <div className="l-pie">
          <Sign label={`Deposit ${t.ticker} ${usd(qty, t)}`} market={m.ix}
            problem={qty <= 0n ? "Type an amount" : me && qty > me.stable ? `You hold ${amount(me.stable, t)}` : shares <= 0n ? "Too small to buy a share" : null}
            build={(st) => st.deposit(qty)} />
        </div>
      </>}
    </Flow>
  );
}

export default function Page() {
  return <Suspense><WithSnapshot>{(s) => <Deposit s={s} />}</WithSnapshot></Suspense>;
}
