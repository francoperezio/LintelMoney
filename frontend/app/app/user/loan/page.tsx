"use client";

import Link from "next/link";
import { useState } from "react";

import { short } from "../../../../lib/assets";
import { debtLimit, type MarketSnapshot } from "../../../../lib/market";
import { TERMS } from "../../../../lib/installments";
import { Icon } from "../../icons";
import { percent, Sign } from "../../shell";
import { Amount, AmountInput, Chip, Empty, Gauge, GaugeLegend, Hero, ListRows, Mini, Progress, Segmented, Sheet, Tech, Top } from "../../ui";
import { capOf, date, fmt, Flow, Gate, heldOf, money, num, owned, perUnit, units, usePlan, type Owned } from "../shared";
import "./loan.css";

const STATE = { healthy: ["Calm", undefined], watch: ["In watch", "warn"], liquidatable: ["Can be sold", "bad"] } as const;
const ADD = "u-l-add";

/** Loan: what is owed on one line (the gauge, the suggested plan, add collateral, close, credit limit); a picker when the wallet has several. */
export default function Loan() {
  return (
    <>
      <Top back="/app/user" title="Your loan" />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const t = s.tokens.stable, mine = owned(s);
  const [id, setId] = useState(mine[0]?.line.id);
  const o = mine.find((x) => x.line.id === id) ?? mine[0];
  if (!o) {
    const cap = s.markets.reduce((a, m) => a + capOf(s, m).cap, 0n);
    return <Empty title="You have no loan yet" action={<Link className="l-btn" href="/app/user/borrow">Simulate a loan</Link>}>You can borrow up to {t.ticker} {money(cap, t)} with your assets.</Empty>;
  }
  const total = mine.reduce((a, x) => a + x.line.debt, 0n);
  return (
    <div className="l-wide u-l-stack">
      {mine.length > 1 && <Segmented label="Which loan?" options={mine.map((x) => ({ value: x.line.id, label: `With ${x.m.name}` }))} value={o.line.id} onChange={setId} />}
      <LineBlock key={o.line.id} o={o} total={mine.length > 1 ? total : undefined} />
    </div>
  );
}

function LineBlock({ o, total }: { o: Owned; total?: bigint }) {
  const { m, line, sm } = o, t = sm.tokens.stable, c = m.collateral, set = sm.settings.current;
  const plan = usePlan(o);
  const [state, tone] = STATE[line.state];
  const one = 10n ** BigInt(c.decimals);
  const price = (p: bigint) => `${t.ticker} ${fmt(num((p * one) / set.oracleScale, t))}`;
  const ratio = Number(line.ltvBps) / 10_000, warnAt = Number(set.maxLtvBps) / 10_000, sellAt = Number(set.liquidationThresholdBps) / 10_000;
  const owes = line.debt > 0n, payHref = `/app/user/pay?line=${line.id}`;
  const paid = plan ? plan.months - plan.left : 0;
  return (
    <div className="l-dg2">
      <div className="u-l-stack">
        <Hero label="You owe" actions={[
          { label: "Borrow", icon: "borrow", href: "/app/user/borrow", primary: true },
          ...(owes ? [{ label: "Pay", icon: "pay", href: payHref }, { label: "Add collateral", icon: "loan", onClick: () => document.getElementById(ADD)?.scrollIntoView({ behavior: "smooth", block: "center" }) }] : []),
        ]}>
          <Amount value={money(line.debt, t)} currency={t.ticker} after />
          <div className="u-l-chips">
            <Chip tone={tone}><Icon name="loan" size={14} />Loan at {Math.round(ratio * 100)} % of collateral</Chip>
            {total !== undefined && <Chip>{t.ticker} {money(total, t)} in all your loans</Chip>}
          </div>
        </Hero>
        <Sheet className="u-l-gauge">
          <div className="u-l-top"><p className="l-label">Your loan with {m.name} is at</p><Chip tone={tone}>{state}</Chip></div>
          <Gauge ratio={ratio} warnAt={warnAt} sellAt={sellAt}>{Math.round(ratio * 100)}<small>%</small></Gauge>
          <GaugeLegend warnAt={warnAt} sellAt={sellAt} />
          <p className="l-p">{line.state === "healthy" ? "The price is well above the watch line. Nothing to do." : line.state === "watch" ? "The price fell under the watch line: spending is paused. Add collateral or pay part of the loan." : line.defaulted ? "The loan is past its due date: your issuer can buy back part of your collateral to pay it. Repay now to keep it all." : "The price is past the sell line: your issuer can buy back part of your collateral to pay the debt, and you keep the rest. Act now."}</p>
          <ListRows rows={[
            ["Collateral", `${money(line.collateralQty, c)} ${m.ticker} · USD ${money(line.value, t)}`],
            m.price && [`${m.ticker} price`, `${t.ticker} ${fmt(num(perUnit(m), t))}`],
          ]} />
        </Sheet>
      </div>
      <div className="u-l-stack">
        {owes && (
          <div className="l-two">
            <Mini icon="pay" label="Next suggested payment" value={plan && plan.payment > 0 ? `${t.ticker} ${fmt(plan.payment)}` : "—"} href={payHref} />
            <Mini icon="activity" label="Due" value={new Date(Number(line.due)).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })} />
          </div>
        )}
        {plan && plan.rows.length > 0 && (
          <Sheet>
            <div className="u-l-top"><p className="l-label">Suggested plan</p><p className="l-label"><b>{plan.left}</b> of {plan.months} left</p></div>
            <Progress value={Math.max(0.03, paid / plan.months)} label={`Month ${paid} of ${plan.months} of the suggested plan`} />
            <ul className="u-l-cal">
              {plan.rows.slice(0, 3).map((r) => (
                <li key={r.n}><span className="l-ficha"><Icon name="pay" size={16} /></span><span className="t"><span className="n">{date(r.due)}</span><span className="s">Payment {r.n} of {plan.rows.length}</span></span><span className="v">{t.ticker} {fmt(r.payment)}</span></li>
              ))}
            </ul>
            <p className="l-hint">{plan.rows.length > 3 ? `And ${plan.rows.length - 3} more. ` : ""}Total {t.ticker} {fmt(plan.total)}.</p>
            <Tech label="Change the term">
              <Segmented label="Months" options={TERMS.map((n) => ({ value: n, label: `${n}` }))} value={plan.months} onChange={plan.setMonths} />
              <p className="l-hint">Suggested only: pay any time before the due date. Interest runs only on what you owe.</p>
            </Tech>
          </Sheet>
        )}
        {owes ? <Fix o={o} /> : <Close o={o} />}
        <Sheet>
          <Tech label={`Credit limit, ${t.ticker} ${money(line.creditLimit, t)}`}><Limit o={o} /></Tech>
        </Sheet>
        <Tech rows={[["Rate", m.pool ? `${percent(m.pool.rateBpsYear)} a year` : "—"], ["Loan to value", percent(line.ltvBps)], ["Watch at", percent(set.maxLtvBps)], ["Sell at", percent(set.liquidationThresholdBps)],
          ...(owes && m.price ? [["Watch price", price(line.stopPrice)], ["Sell price", price(line.liquidationPrice)]] as [string, string][] : []), ["Line", short(line.id, 8, 6)]]} />
      </div>
    </div>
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
    <section className="l-sheet u-l-act" id={ADD}>
      <h2 className="l-h2">Add collateral</h2>
      <p className="l-hint">More {m.ticker} in the line, more room before the watch line. You hold {money(free, c)} {m.ticker} free.</p>
      <Flow title="Collateral added" next={[{ label: "Back to loan", href: "/app/user/loan" }]}>
        <AmountInput label={`Add ${m.ticker}`} currency={m.ticker} value={text} onChange={setText} />
        <Sign need="holder" market={m.ix} label="Add collateral"
          problem={free === 0n ? `You have no free ${m.ticker}` : add <= 0n ? "Type a quantity" : add > free ? `You hold ${money(free, c)} ${m.ticker}` : null}
          build={(st) => st.addCollateral(line.out, add)} />
        <Link className="l-btn alt" href={`/app/user/pay?line=${line.id}`}>Pay part</Link>
      </Flow>
    </section>
  );
}

function Close({ o }: { o: Owned }) {
  return (
    <section className="l-sheet u-l-act">
      <h2 className="l-h2">Close the line</h2>
      <Flow title="Line closed" subtitle={`Your ${o.m.ticker} is back in your wallet.`} next={[{ label: "Back home", href: "/app/user" }]}>
        <Sign market={o.m.ix} label="Close and get my collateral back" summary={`Nothing owed. Returns ${money(o.line.collateralQty, o.m.collateral)} ${o.m.ticker}.`}
          build={(st) => st.closeLine(o.line.out)} />
      </Flow>
    </section>
  );
}
