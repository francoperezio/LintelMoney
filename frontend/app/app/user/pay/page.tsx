"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import type { MarketSnapshot } from "../../../../lib/market";
import { Sign } from "../../shell";
import { Empty, ListRows, Notice, OptionCard, Segmented, Sheet, Tech, Top } from "../../ui";
import { date, fmt, Flow, Gate, money, num, owing, units, usePlan, type Owned } from "../shared";
import "../user.css";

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
    <div className="u-stack">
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
  return (
    <Flow title={`You paid ${t.ticker} ${money(pay, t)}`} subtitle={full ? "Nothing owed. Close the line to get your collateral back." : "Paying early means less interest."}
      next={full ? [{ label: "Close and get my collateral", href: "/app/user/loan" }] : [{ label: "Back home", href: "/app/user" }]}>
      <OptionCard selected={!all} onSelect={() => setAll(false)} title="The installment"
        sub={plan?.rows[0] ? `Suggested for ${date(plan.rows[0].due)}` : "Suggested plan"} right={`${t.ticker} ${plan ? fmt(Math.min(plan.payment, num(line.debt, t))) : "—"}`} />
      <OptionCard selected={all} onSelect={() => setAll(true)} title="Everything you owe" sub={`You get your ${m.ticker} back`} right={`${t.ticker} ${money(line.debt, t)}`} />
      <Sheet>
        <ListRows rows={[["From your balance", `${t.ticker} ${money(balance, t)}`], ["Left after", short ? "Not enough" : `${t.ticker} ${money(balance - pay, t)}`]]} />
      </Sheet>
      {short > 0n
        ? <Notice title={`You are ${t.ticker} ${money(short, t)} short`} action={<Link className="l-btn sm" href="/app/user/receive">Receive dollars</Link>} />
        : <p className="l-hint">Pay any time: paying earlier means less interest.</p>}
      <Sign market={m.ix} label={`Pay ${t.ticker} ${money(pay, t)}`} problem={short ? "Not enough in your balance" : pay <= 0n ? "Nothing to pay" : null}
        build={(st) => st.repay(line.out, full ? "all" : pay)} />
      <Tech rows={[["Action", "Repay"], ["Who can pay", "Anyone"], ["Oracle", "Not needed"], ["Interest", "Read again when it builds, so “everything” pays it all"]]} />
    </Flow>
  );
}
