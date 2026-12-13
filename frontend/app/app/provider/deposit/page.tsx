"use client";
// Deposit: pick a market, an amount, see today's yield and the pool, then sign.

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { parseUnits } from "../../../../lib/assets";
import type { MarketSnapshot } from "../../../../lib/market";
import { sharesFor } from "../../../../lib/quote";
import { amount, percent, Sign } from "../../shell";
import { Amount, AmountInput, Chip, Chips, Hero, Notice, Segmented, Tech, Top } from "../../ui";
import { PartBar } from "../../ui/drawings";
import { Flow, pickMarket, position, usd, WithSnapshot } from "../shared";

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
  const num = (q: bigint) => Number(q) / 10 ** t.decimals;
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
      <Segmented label="Market" value={ix} onChange={setIx} options={s.markets.map((x) => ({ value: x.ix, label: x.ticker }))} />
      {!p ? <Notice title="No pool yet">The operator has not created this market&apos;s pool.</Notice> : <>
        <Chips label="Quick amounts" value={PRESETS.find((x) => x === text)} onPick={setText} options={PRESETS.map((x) => ({ value: x, label: Number(x).toLocaleString("en") }))} />
        <AmountInput label={`Or type how much ${t.ticker}`} value={text} onChange={setText} currency={t.ticker} />
        <Hero label="You would earn a month">
          <Amount value={usd(monthly, t)} currency={t.ticker} />
          <div><Chip>Yields {percent(p.supplyRateBps)} a year</Chip></div>
          <p className="l-hint">At today&apos;s use. It rises as more of the pool is lent.</p>
        </Hero>
        {!m.price?.fresh && <Notice title="Lending paused">No fresh price for {m.ticker}, so its lines cannot draw new dollars. Your deposit is safe and lending resumes when a price arrives.</Notice>}
        <Tech label={`The ${m.ticker} pool`}>
          <div className="p-draw"><PartBar width={560} total={num(p.cash + p.borrowed)} part={num(p.borrowed)} totalLabel="Pool" partLabel="Lent" restLabel="Free" /></div>
          <p className="l-hint">You can withdraw whatever is free, any time.</p>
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
        <div className="l-foot">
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
