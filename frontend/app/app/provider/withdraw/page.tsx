"use client";
// Withdraw: burn a part of the market's shares, up to what the pool holds in cash today.

import { useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { t as tr } from "../../../../lib/i18n";
import type { MarketSnapshot } from "../../../../lib/market";
import { withdrawalFor } from "../../../../lib/quote";
import { amount, Sign } from "../../shell";
import { AssetChip, Chips, Mini, Notice, Segmented, Tech, Top } from "../../ui";
import { Flow, pickMarket, position, shortName, usd, WithSnapshot } from "../shared";

const PARTS = [25, 50, 75, 100];

function Withdraw({ s }: { s: MarketSnapshot }) {
  const slug = useSearchParams().get("m");
  const [ix, setIx] = useState(() => pickMarket(s, slug ?? s.markets.find((m) => m.shares > 0n)?.ticker.toLowerCase() ?? null));
  const [part, setPart] = useState<number | null>(null);
  const sent = useRef(0n); // what was withdrawn: the reload after signing changes the options
  const t = s.tokens.stable;
  const m = s.markets.find((x) => x.ix === ix) ?? s.markets[0];
  const p = m?.pool;
  const { value, max } = position(m);
  // Each option burns that share of the wallet's shares; one the pool's cash cannot pay is left out.
  const options = p ? PARTS.map((pct) => {
    const shares = (m.shares * BigInt(pct)) / 100n;
    return { pct, shares, paid: shares > 0n ? withdrawalFor(shares, p.datum, p.cash) : 0n };
  }).filter((o) => o.paid > 0n && o.paid <= p.cash) : [];
  const pick = options.find((o) => o.pct === part) ?? options.at(-1);
  return (
    <Flow success={() => ({
      title: tr("You withdrew {amount}", { amount: amount(sent.current, t) }),
      subtitle: tr("From the {ticker} pool.", { ticker: m.ticker }),
      actions: [{ label: tr("Back to my deposits"), href: "/app/provider" }],
    })}>
      <Top back="/app/provider" title={tr("Withdraw")} />
      <h2 className="l-q">{tr("From where and how much?")}</h2>
      <Segmented label={tr("Market")} value={ix} onChange={(v) => { setIx(v); setPart(null); }} options={s.markets.map((x) => ({ value: x.ix, label: shortName(x) }))} />
      {!p ? <Notice title={tr("No pool yet")}>{tr("The operator has not created this market's pool.")}</Notice> : <>
        {options.length > 0 && <Chips label={tr("How much")} value={pick?.pct} onPick={setPart}
          options={options.map((o) => ({ value: o.pct, label: o.pct === 100 ? tr("All") : usd(o.paid, t) }))} />}
        <div className="l-two">
          <Mini icon={<AssetChip ticker={m.ticker} />} label={tr("You have")} value={`${t.ticker} ${usd(value, t)}`} />
          <Mini icon={<AssetChip ticker={t.ticker} />} label={tr("Free today")} value={`${t.ticker} ${usd(p.cash, t)}`} />
        </div>
        {value > p.cash && <p className="l-hint">{tr("Dollars lent to borrowers come back to the pool as they repay.")}</p>}
        <Tech rows={[
          [tr("You can withdraw up to"), `${t.ticker} ${usd(max, t)}`],
          [tr("Lent out"), tr("Comes back as borrowers repay")],
          [tr("Shares to burn"), pick ? `${usd(pick.shares, m.share)} ${m.share.ticker}` : "—"],
          [tr("Share value"), amount(p.shareValue, t)],
          [tr("Pool"), tr("{ticker} market", { ticker: m.ticker })],
          [tr("Action"), "Withdraw"],
        ]} />
        <div className="l-pie">
          <Sign label={pick ? tr("Withdraw {amount}", { amount: `${t.ticker} ${usd(pick.paid, t)}` }) : tr("Withdraw")} market={m.ix}
            problem={m.shares <= 0n ? tr("You hold no {ticker} deposit", { ticker: m.ticker }) : !pick ? tr("The pool has no free cash for that yet") : null}
            build={(st) => { sent.current = pick!.paid; return st.withdraw(pick!.shares); }} />
        </div>
      </>}
    </Flow>
  );
}

export default function Page() {
  return <Suspense><WithSnapshot>{(s) => <Withdraw s={s} />}</WithSnapshot></Suspense>;
}
