"use client";

import Link from "next/link";
import { useState } from "react";

import { short } from "../../../../lib/assets";
import { cardsOf, debtLimit, scoped, type MarketSnapshot } from "../../../../lib/market";
import { TERMS } from "../../../../lib/installments";
import { percent, Sign } from "../../shell";
import { Amount, AmountInput, Empty, Hero, ListRows, Row, Segmented, Sheet, StatusChip, Tech, Top } from "../../ui";
import { PriceAxis } from "../../ui/drawings";
import { capOf, date, fmt, Flow, Gate, heldOf, ManageAllowances, money, num, owned, perUnit, units, usePlan, type Owned } from "../shared";
import "../user.css";

const STATE = { healthy: ["Calm", "ok"], watch: ["In watch", "warn"], liquidatable: ["Can be sold", "bad"] } as const;

/** Loan: what is owed, one block per line (status, price axis, fixes, suggested plan, allowances), and allowances given to you. */
export default function Loan() {
  return (
    <>
      <Top title="Your loan" />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const t = s.tokens.stable, mine = owned(s);
  const total = mine.reduce((a, o) => a + o.line.debt, 0n);
  const cap = s.markets.reduce((a, m) => a + capOf(s, m).cap, 0n);
  const given = s.markets.flatMap((m) => cardsOf(scoped(s, m), s.wallet!.keyHash).filter((c) => c.line.ownerKey !== s.wallet!.keyHash).map((c) => ({ ...c, m })));
  return (
    <div className="l-wide u-stack">
      {mine.length === 0 ? (
        <Empty title="You have no loan yet" action={<Link className="l-btn" href="/app/user/borrow">Simulate a loan</Link>}>You can borrow up to {t.ticker} {money(cap, t)} with your assets.</Empty>
      ) : (
        <Hero label={mine.length > 1 ? "You owe in total" : "You owe"} actions={[{ label: "Pay", icon: "pay", href: "/app/user/pay" }, { label: "Borrow more", icon: "borrow", href: "/app/user/borrow", primary: true }]}>
          <Amount value={money(total, t)} currency={t.ticker} size={44} />
        </Hero>
      )}
      {mine.map((o) => <LineBlock key={o.line.id} o={o} />)}
      {given.length > 0 && (
        <Sheet title="Allowances given to you">
          {given.map(({ line, ix, card, m }) => (
            <Row key={`${line.id}:${ix}`} name={`${m.name} line ${short(line.id, 6, 0)}`} sub={card.frozen ? "Frozen by the owner" : `${money(card.spentNow, t)} of ${money(card.limit, t)} spent this period`}
              value={`${money(card.available, t)} left`} href="/app/user/send" chevron />
          ))}
          <p className="l-hint">The line&apos;s owner pays for what you spend. Use Send to pay with it.</p>
        </Sheet>
      )}
    </div>
  );
}

function LineBlock({ o }: { o: Owned }) {
  const { m, line, sm } = o, t = sm.tokens.stable, c = m.collateral;
  const plan = usePlan(o);
  const [chip, tone] = STATE[line.state];
  const one = 10n ** BigInt(c.decimals);
  const price = (p: bigint) => num((p * one) / sm.settings.current.oracleScale, t);
  return (
    <Sheet className="u-line" title={<span className="u-h">Loan with {m.name} <StatusChip tone={tone}>{chip}</StatusChip></span>}>
      <div className="u-line-grid">
        <div>
          <ListRows rows={[
            ["You owe", `${t.ticker} ${money(line.debt, t)}`],
            plan && plan.payment > 0 && ["Suggested payment", `${t.ticker} ${fmt(plan.payment)} · ${plan.left} left`],
            ["Collateral", `${money(line.collateralQty, c)} ${m.ticker} · USD ${money(line.value, t)}`],
            ["Loan to value", percent(line.ltvBps)],
          ]} />
          <p className="l-p">{line.state === "healthy" ? "The price is well above the watch line. Nothing to do." : line.state === "watch" ? "The price fell under the watch line: spending is paused. Add collateral or pay part of the loan." : "The price is past the sell line: anyone can buy your collateral at a discount. Act now."}</p>
          {line.state !== "healthy" && <Fix o={o} />}
          {line.debt === 0n && <Close o={o} />}
        </div>
        {line.debt > 0n && m.price && (
          <PriceAxis width={420} today={num(perUnit(m), t)} warn={price(line.stopPrice)} sell={price(line.liquidationPrice)} label={`${m.ticker} price`} tone={tone} />
        )}
      </div>
      {plan && plan.rows.length > 0 && (
        <details className="l-tech">
          <summary>Suggested plan</summary>
          <Segmented label="Months" options={TERMS.map((n) => ({ value: n, label: `${n}` }))} value={plan.months} onChange={plan.setMonths} />
          <table className="u-table">
            <thead><tr><th>Payment</th><th>Due</th><th className="u-num">Amount</th></tr></thead>
            <tbody>{plan.rows.slice(0, 6).map((r) => <tr key={r.n}><td>{r.n} of {plan.rows.length}</td><td>{date(r.due)}</td><td className="u-num">{fmt(r.payment)}</td></tr>)}</tbody>
          </table>
          {plan.rows.length > 6 && <p className="l-hint">And {plan.rows.length - 6} more. Total {t.ticker} {fmt(plan.total)}.</p>}
          <p className="l-hint">Suggested only: pay any time, no fixed due date on-chain. Interest runs only on what you owe.</p>
        </details>
      )}
      <details className="l-tech">
        <summary>Allowances ({line.cards.length})</summary>
        <ManageAllowances o={o} />
      </details>
      <details className="l-tech">
        <summary>Credit limit, {o.sm.tokens.stable.ticker} {money(line.creditLimit, o.sm.tokens.stable)}</summary>
        <Limit o={o} />
      </details>
      <Tech rows={[["Rate", m.pool ? `${percent(m.pool.rateBpsYear)} a year` : "—"], ["Watch at", percent(sm.settings.current.maxLtvBps)], ["Sell at", percent(sm.settings.current.liquidationThresholdBps)], ["Line", short(line.id, 8, 6)]]} />
    </Sheet>
  );
}

/** The line's size: up to what the collateral allows at the max LTV, down to what is owed. A lower limit caps the risk. */
function Limit({ o }: { o: Owned }) {
  const { m, line } = o, t = o.sm.tokens.stable;
  const top = debtLimit(o.sm, line.collateralQty);
  const [text, setText] = useState("");
  const next = units(text, t);
  const problem = next <= 0n ? "Type the new limit" : next === line.creditLimit ? "That is the limit now"
    : next < line.debt ? `You owe ${t.ticker} ${money(line.debt, t)}: the limit cannot go under it`
    : next > top ? `Your collateral allows up to ${t.ticker} ${money(top, t)}: add collateral first` : null;
  return (
    <Flow title="Limit changed" next={[{ label: "Back to loan", href: "/app/user/loan" }]}>
      <ListRows rows={[
        ["Limit now", `${t.ticker} ${money(line.creditLimit, t)}`],
        ["You owe", `${t.ticker} ${money(line.debt, t)}`],
        ["Your collateral allows up to", `${t.ticker} ${money(top, t)}`],
      ]} />
      <AmountInput label="New limit" currency={t.ticker} value={text} onChange={setText} />
      <Sign market={m.ix} label="Change the limit" problem={problem} build={(st) => st.manageLine(line.out, { creditLimit: next })} />
    </Flow>
  );
}

/** Add collateral, or pay part: the two ways back to calm. */
function Fix({ o }: { o: Owned }) {
  const { m, line } = o, c = m.collateral;
  const free = heldOf(o.sm, m);
  const [text, setText] = useState("");
  const add = units(text, c);
  return (
    <Flow title="Collateral added" next={[{ label: "Back to loan", href: "/app/user/loan" }]}>
      <AmountInput label={`Add ${m.ticker}`} currency={m.ticker} value={text} onChange={setText} />
      <Sign need="holder" market={m.ix} label="Add collateral"
        problem={free === 0n ? `You have no free ${m.ticker}` : add <= 0n ? "Type a quantity" : add > free ? `You hold ${money(free, c)} ${m.ticker}` : null}
        build={(st) => st.addCollateral(line.out, add)} />
      <Link className="l-btn alt" href={`/app/user/pay?line=${line.id}`}>Pay part</Link>
    </Flow>
  );
}

function Close({ o }: { o: Owned }) {
  return (
    <Flow title="Line closed" subtitle={`Your ${o.m.ticker} is back in your wallet.`} next={[{ label: "Back home", href: "/app/user" }]}>
      <Sign market={o.m.ix} label="Close and get my collateral back" summary={`Nothing owed. Returns ${money(o.line.collateralQty, o.m.collateral)} ${o.m.ticker}.`}
        build={(st) => st.closeLine(o.line.out)} />
    </Flow>
  );
}
