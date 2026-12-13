"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { formatShort, short as shortId } from "../../../../lib/assets";
import type { MarketSnapshot } from "../../../../lib/market";
import { ltvBps } from "../../../../lib/quote";
import { Icon } from "../../icons";
import { Sign } from "../../shell";
import { Amount, AssetChip, Chip, Empty, Mini, Notice, Segmented, Tech, Top } from "../../ui";
import { date, Flow, Gate, fmt, money, num, owing, units, usePlan, type Owned } from "../shared";
import "../loan/loan.css";

/** Repay: pick the line, the suggested payment or everything, checked against the balance. */
export default function Pay() {
  return (
    <>
      <Top back="/app/user" title="Repay" />
      <Gate>{(s) => <Suspense><Body s={s} /></Suspense>}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const lines = owing(s), want = useSearchParams().get("line");
  const [id, setId] = useState(lines.find((o) => o.line.id === want)?.line.id ?? lines[0]?.line.id);
  const o = lines.find((x) => x.line.id === id) ?? lines[0];
  if (!o) return <Empty title="You owe nothing">When you borrow, you repay here.</Empty>;
  return (
    <>
      {lines.length > 1 && <Segmented label="Which loan?" options={lines.map((x) => ({ value: x.line.id, label: `With ${x.m.name}` }))} value={o.line.id} onChange={setId} />}
      <PayLine key={o.line.id} o={o} />
    </>
  );
}

function PayLine({ o }: { o: Owned }) {
  const { m, line, sm } = o, t = sm.tokens.stable, balance = sm.wallet!.stable;
  const plan = usePlan(o);
  const [all, setAll] = useState(false);
  // The installment, in base units, never more than what is owed.
  const inst = plan ? units(plan.payment.toFixed(t.decimals), t) : 0n;
  const pay = all || inst >= line.debt ? line.debt : inst;
  const short = pay > balance ? pay - balance : 0n;
  const full = pay === line.debt;
  // Where the loan lands after this payment, at today's price (the same formula the line's own figure uses).
  const after = m.price ? Number(ltvBps(line.debt - pay, line.collateralQty, m.price.price, sm.settings.current)) / 100 : null;
  return (
    <Flow title={`You repaid ${fmt(num(pay, t))} ${t.ticker}`} subtitle={full ? "Nothing owed. Close the line to get your collateral back." : "Paying early means less interest."}
      next={full ? [{ label: "Close and get my collateral", href: "/app/user/loan" }] : [{ label: "Back home", href: "/app/user" }]}>
      <section className="l-hero u-l-pay">
        <Segmented label="How much" options={[{ value: "one", label: "The installment" }, { value: "all", label: "All" }]} value={all ? "all" : "one"} onChange={(v) => setAll(v === "all")} />
        <p className="l-label">{full ? "You close the loan" : plan?.rows[0] ? `Due ${date(plan.rows[0].due)}` : "Suggested plan"}</p>
        <Amount value={fmt(num(pay, t))} currency={t.ticker} after />
        {after !== null && <div><Chip><Icon name="loan" size={14} />Your collateral ends at {after.toFixed(0)} %</Chip></div>}
      </section>
      <div className="l-two">
        <Mini icon={<AssetChip ticker={t.ticker} />} label="Your balance" value={`${t.ticker} ${formatShort(balance, t.decimals, 0)}`} />
        <Mini icon="coin" label="Left over" value={short ? "Not enough" : `${t.ticker} ${formatShort(balance - pay, t.decimals, 0)}`} />
      </div>
      {short > 0n && <Notice title={`You are ${t.ticker} ${money(short, t)} short`} action={<Link className="l-btn sm" href="/app/user/receive">Receive dollars</Link>} />}
      <Tech rows={[["On-chain action", "Repay"], ["Line", shortId(line.id, 8, 6)], ["Who can pay", "Anyone, in your name"], ["Paying early", "You pay less interest"]]} />
      <div className="l-pie">
        <Sign market={m.ix} label={`Repay ${fmt(num(pay, t))} ${t.ticker}`} problem={short ? "Not enough in your balance" : pay <= 0n ? "Nothing to pay" : null}
          build={(st) => st.repay(line.out, full ? "all" : pay)} />
      </div>
    </Flow>
  );
}
