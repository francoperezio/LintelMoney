"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { formatShort } from "../../../../lib/assets";
import type { MarketSnapshot } from "../../../../lib/market";
import { ltvBps } from "../../../../lib/quote";
import { Icon } from "../../icons";
import { Sign } from "../../shell";
import { Amount, Chip, Empty, Hero, Mini, Notice, Segmented, Tech, Top } from "../../ui";
import { date, Flow, Gate, fmt, money, num, owing, units, usePlan, type Owned } from "../shared";
import "../loan/loan.css";

/** Pay: pick the line, the suggested installment or everything, checked against the balance. */
export default function Pay() {
  return (
    <>
      <Top back="/app/user/loan" title="Pay" />
      <Gate>{(s) => <Suspense><Body s={s} /></Suspense>}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const lines = owing(s), want = useSearchParams().get("line");
  const [id, setId] = useState(lines.find((o) => o.line.id === want)?.line.id ?? lines[0]?.line.id);
  const o = lines.find((x) => x.line.id === id) ?? lines[0];
  if (!o) return <Empty title="You owe nothing" action={<Link className="l-btn" href="/app/user">Back home</Link>} />;
  return (
    <div className="u-l-stack">
      {lines.length > 1 && <Segmented label="Which loan?" options={lines.map((x) => ({ value: x.line.id, label: `With ${x.m.name}` }))} value={o.line.id} onChange={setId} />}
      <PayLine key={o.line.id} o={o} />
    </div>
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
    <Flow title={`You paid ${t.ticker} ${money(pay, t)}`} subtitle={full ? "Nothing owed. Close the line to get your collateral back." : "Paying early means less interest."}
      next={full ? [{ label: "Close and get my collateral", href: "/app/user/loan" }] : [{ label: "Back home", href: "/app/user" }]}>
      <div className="u-l-stack u-l-pay">
        <Hero>
          <Segmented label="How much" options={[{ value: "one", label: "The payment" }, { value: "all", label: "All" }]} value={all ? "all" : "one"} onChange={(v) => setAll(v === "all")} />
          <p className="l-label">{full ? `You close the loan and get your ${m.ticker} back` : plan?.rows[0] ? `Suggested for ${date(plan.rows[0].due)}` : "Suggested plan"}</p>
          <Amount value={fmt(num(pay, t))} currency={t.ticker} after />
          {after !== null && <div className="u-l-chips"><Chip><Icon name="loan" size={14} />Your loan ends at {after.toFixed(0)} % of collateral</Chip></div>}
        </Hero>
        <div className="l-two">
          <Mini icon="assets" label="Your balance" value={`${t.ticker} ${formatShort(balance, t.decimals, 0)}`} />
          <Mini icon="pay" label="You keep" value={short ? "Not enough" : `${t.ticker} ${formatShort(balance - pay, t.decimals, 0)}`} />
        </div>
        {short > 0n && <Notice title={`You are ${t.ticker} ${money(short, t)} short`} action={<Link className="l-btn sm" href="/app/user/receive">Receive dollars</Link>} />}
        <Tech rows={[["Action", "Repay"], ["Who can pay", "Anyone"], ["Oracle", "Not needed"], ["Interest", "Read again when it builds, so “everything” pays it all"]]} />
        <div className="l-foot u-l-foot">
          <Sign market={m.ix} label={`Pay ${t.ticker} ${fmt(num(pay, t))}`} problem={short ? "Not enough in your balance" : pay <= 0n ? "Nothing to pay" : null}
            build={(st) => st.repay(line.out, full ? "all" : pay)} />
        </div>
      </div>
    </Flow>
  );
}
