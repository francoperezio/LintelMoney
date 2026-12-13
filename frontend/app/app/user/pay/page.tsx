"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { formatShort, short as shortId } from "../../../../lib/assets";
import type { MarketSnapshot } from "../../../../lib/market";
import { t as tr } from "../../../../lib/i18n";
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
      <Top back="/app/user" title={tr("Repay")} />
      <Gate>{(s) => <Suspense><Body s={s} /></Suspense>}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const lines = owing(s), want = useSearchParams().get("line");
  const [id, setId] = useState(lines.find((o) => o.line.id === want)?.line.id ?? lines[0]?.line.id);
  const o = lines.find((x) => x.line.id === id) ?? lines[0];
  if (!o) return <Empty title={tr("You owe nothing")}>{tr("When you borrow, you repay here.")}</Empty>;
  return (
    <>
      {lines.length > 1 && <Segmented label={tr("Which loan?")} options={lines.map((x) => ({ value: x.line.id, label: tr("With {name}", { name: x.m.name }) }))} value={o.line.id} onChange={setId} />}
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
    <Flow title={tr("You repaid {amount} {ticker}", { amount: fmt(num(pay, t)), ticker: t.ticker })} subtitle={full ? tr("Nothing owed. Close the line to get your collateral back.") : tr("Paying early means less interest.")}
      next={full ? [{ label: tr("Close and get my collateral"), href: "/app/user/loan" }] : [{ label: tr("Back home"), href: "/app/user" }]}>
      <section className="l-hero u-l-pay">
        <Segmented label={tr("How much")} options={[{ value: "one", label: tr("The installment") }, { value: "all", label: tr("All") }]} value={all ? "all" : "one"} onChange={(v) => setAll(v === "all")} />
        <p className="l-label">{full ? tr("You close the loan") : plan?.rows[0] ? tr("Due {date}", { date: date(plan.rows[0].due) }) : tr("Suggested plan")}</p>
        <Amount value={fmt(num(pay, t))} currency={t.ticker} after />
        {after !== null && <div><Chip><Icon name="loan" size={14} />{tr("Your collateral ends at {n} %", { n: after.toFixed(0) })}</Chip></div>}
      </section>
      <div className="l-two">
        <Mini icon={<AssetChip ticker={t.ticker} />} label={tr("Your balance")} value={`${t.ticker} ${formatShort(balance, t.decimals, 0)}`} />
        <Mini icon="coin" label={tr("Left over")} value={short ? tr("Not enough") : `${t.ticker} ${formatShort(balance - pay, t.decimals, 0)}`} />
      </div>
      {short > 0n && <Notice title={tr("You are {ticker} {amount} short", { ticker: t.ticker, amount: money(short, t) })} action={<Link className="l-btn sm" href="/app/user/receive">{tr("Receive dollars")}</Link>} />}
      <Tech rows={[[tr("On-chain action"), "Repay"], [tr("Line"), shortId(line.id, 8, 6)], [tr("Who can pay"), tr("Anyone, in your name")], [tr("Paying early"), tr("You pay less interest")]]} />
      <div className="l-pie">
        <Sign market={m.ix} label={tr("Repay {amount} {ticker}", { amount: fmt(num(pay, t)), ticker: t.ticker })} problem={short ? tr("Not enough in your balance") : pay <= 0n ? tr("Nothing to pay") : null}
          build={(st) => st.repay(line.out, full ? "all" : pay)} />
      </div>
    </Flow>
  );
}
