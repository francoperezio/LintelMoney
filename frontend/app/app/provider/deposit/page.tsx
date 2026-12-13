"use client";
// Deposit: pick a market, an amount, see today's yield and the pool, then sign.

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { parseUnits } from "../../../../lib/assets";
import { t as tr } from "../../../../lib/i18n";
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
      title: tr("You deposited {amount}", { amount: amount(qty, t) }),
      subtitle: tr("In the {ticker} pool, earning {rate} a year at today's use.", { ticker: m.ticker, rate: p ? percent(p.supplyRateBps) : "—" }),
      actions: [{ label: tr("Back to my deposits"), href: "/app/provider" }],
    })}>
      <Top back="/app/provider" title={tr("Deposit")} />
      <h2 className="l-q">{tr("Where and how much?")}</h2>
      <Segmented label={tr("Market")} value={ix} onChange={setIx} options={s.markets.map((x) => ({ value: x.ix, label: shortName(x) }))} />
      {!p ? <Notice title={tr("No pool yet")}>{tr("The operator has not created this market's pool.")}</Notice> : <>
        <div className="p-pick">
          <Chips label={tr("Quick amounts")} value={PRESETS.find((x) => x === text)} onPick={setText} options={PRESETS.map((x) => ({ value: x, label: Number(x).toLocaleString("en") }))} />
          <input className="p-other" inputMode="decimal" placeholder={tr("Other")} aria-label={tr("Or type how much {ticker}", { ticker: t.ticker })}
            value={PRESETS.includes(text) ? "" : text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Hero label={tr("You would earn a month")}>
          <Amount value={usd(monthly, t)} currency={t.ticker} />
          <div><Chip>{tr("Yields {rate} a year", { rate: percent(p.supplyRateBps) })}</Chip></div>
        </Hero>
        {!m.price?.fresh && <Notice title={tr("Lending paused")}>{tr("No fresh price for {ticker}, so its lines cannot draw new dollars. Your deposit is safe and lending resumes when a price arrives.", { ticker: m.ticker })}</Notice>}
        <Tech label={tr("How the pool is doing")}>
          <PoolRing used={Number(p.utilizationBps) / 10_000} total={usd(p.cash + p.borrowed, t)} lent={usd(p.borrowed, t)} free={usd(p.cash, t)} currency={t.ticker} />
          <p className="l-hint">{tr("The yield is at today's use and rises as more of the pool is lent. You can withdraw whatever is free, any time.")}</p>
        </Tech>
        <Tech rows={[
          [tr("Open lines"), String(m.lines.length)],
          [tr("Borrow limit (max LTV)"), percent(m.settings.current.maxLtvBps)],
          [tr("Liquidation threshold"), percent(m.settings.current.liquidationThresholdBps)],
          [tr("Protocol fee, of interest"), percent(p.feeBps)],
          [tr("Share value"), amount(p.shareValue, t)],
          [tr("You receive"), tr("about {amount}", { amount: `${usd(shares, m.share)} ${m.share.ticker}` })],
          [tr("You hold now"), amount(position(m).value, t)],
          [tr("Action"), "Deposit"],
        ]} />
        <div className="l-pie">
          <Sign label={tr("Deposit {amount}", { amount: `${t.ticker} ${usd(qty, t)}` })} market={m.ix}
            problem={qty <= 0n ? tr("Type an amount") : me && qty > me.stable ? tr("You hold {amount}", { amount: amount(me.stable, t) }) : shares <= 0n ? tr("Too small to buy a share") : null}
            build={(st) => st.deposit(qty)} />
        </div>
      </>}
    </Flow>
  );
}

export default function Page() {
  return <Suspense><WithSnapshot>{(s) => <Deposit s={s} />}</WithSnapshot></Suspense>;
}
