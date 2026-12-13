"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { short } from "../../../../lib/assets";
import { debtLimit, type MarketSnapshot } from "../../../../lib/market";
import { dateLocale, t as tr } from "../../../../lib/i18n";
import { TERMS } from "../../../../lib/installments";
import { Icon } from "../../icons";
import { percent, Sign } from "../../shell";
import { Amount, AmountInput, AssetChip, Chip, Empty, Gauge, GaugeLegend, Hero, ListRows, Mini, Notice, Progress, Row, Segmented, Sheet, Tech, Top } from "../../ui";
import { capOf, date, fmt, Flow, Gate, heldOf, money, num, owned, perUnit, units, usePlan, type Owned } from "../shared";
import "./loan.css";

const STATE = { healthy: ["Healthy", undefined], watch: ["Warning", "warn"], liquidatable: ["Liquidation", "bad"] } as const;
const ADD = "u-l-add";
const COLLATERAL = "/app/user/loan?view=collateral";

/** Loan: what is owed on one line and its suggested plan. With `?view=collateral`, the prototype's Collateral screen: the gauge, add collateral, the limit. */
export default function Loan() {
  return <Suspense><Screen /></Suspense>;
}

function Screen() {
  const collateral = useSearchParams().get("view") === "collateral";
  return (
    <>
      <Top back="/app/user" title={collateral ? tr("Collateral") : tr("Loan")} />
      <Gate>{(s) => <Body s={s} collateral={collateral} />}</Gate>
    </>
  );
}

function Body({ s, collateral }: { s: MarketSnapshot; collateral: boolean }) {
  const t = s.tokens.stable, mine = owned(s);
  const [id, setId] = useState(mine[0]?.line.id);
  const o = mine.find((x) => x.line.id === id) ?? mine[0];
  if (!o) {
    const cap = s.markets.reduce((a, m) => a + capOf(s, m).cap, 0n);
    return <><Empty title={tr("You have no loans")}>{tr("You can borrow up to {ticker} {amount}.", { ticker: t.ticker, amount: money(cap, t) })}</Empty><div className="l-pie"><Link className="l-btn" href="/app/user/borrow">{tr("Borrow")}</Link></div></>;
  }
  return (
    <>
      {mine.length > 1 && <Segmented label={tr("Which loan?")} options={mine.map((x) => ({ value: x.line.id, label: tr("With {name}", { name: x.m.name }) }))} value={o.line.id} onChange={setId} />}
      {collateral ? <CollateralBlock key={o.line.id} o={o} /> : <LineBlock key={o.line.id} o={o} />}
    </>
  );
}

/** The chip every loan card carries: where the collateral stands, opening the Collateral screen. */
function CollateralChip({ o }: { o: Owned }) {
  return <Chip tone={STATE[o.line.state][1]} href={COLLATERAL}><Icon name="loan" size={14} />{tr("Collateral at {n} %", { n: Math.round(Number(o.line.ltvBps) / 100) })}<span className="ch"><Icon name="chevron" size={14} /></span></Chip>;
}

function LineBlock({ o }: { o: Owned }) {
  const { m, line, sm } = o, t = sm.tokens.stable, set = sm.settings.current;
  const plan = usePlan(o);
  const owes = line.debt > 0n, payHref = `/app/user/pay?line=${line.id}`;
  const paid = plan ? plan.months - plan.left : 0;
  return (
    <>
      <Hero label={tr("You owe")} actions={[
        { label: tr("Borrow"), icon: "borrow", href: "/app/user/borrow", primary: true },
        ...(owes ? [{ label: tr("Repay"), icon: "repay", href: payHref }] : []),
        { label: tr("Collateral"), icon: "loan", href: COLLATERAL },
      ]}>
        <Amount value={fmt(num(line.debt, t))} currency={t.ticker} after />
        <div><CollateralChip o={o} /></div>
      </Hero>
      {owes && (
        <div className="l-two">
          <Mini icon="activity" label={tr("Next installment")} value={plan && plan.payment > 0 ? `${t.ticker} ${fmt(plan.payment)}` : "—"} href={payHref} />
          <Mini icon="calendar" label={tr("Due")} value={new Date(Number(line.due)).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric" })} />
        </div>
      )}
      {plan && plan.rows.length > 0 && (
        <Sheet>
          <div className="l-between"><p className="l-label">{tr("Installments")}</p><p className="l-label"><b>{paid}</b> {tr("of")} {plan.months}</p></div>
          <Progress value={Math.max(0.03, paid / plan.months)} label={tr("Month {paid} of {months} of the suggested plan", { paid, months: plan.months })} />
          <ul className="u-l-cal">
            {plan.rows.slice(0, 3).map((r) => (
              <li key={r.n}><span className="l-ficha"><Icon name="calendar" size={16} /></span><span className="t"><span className="n">{date(r.due)}</span><span className="s">{tr("Installment {n}", { n: paid + r.n })}</span></span><span className="v">{t.ticker} {fmt(r.payment)}</span></li>
            ))}
          </ul>
          <Tech label={tr("Change the term")}>
            <Segmented label={tr("Months")} options={TERMS.map((n) => ({ value: n, label: `${n}` }))} value={plan.months} onChange={plan.setMonths} />
            <p className="l-hint">{tr("Suggested only: pay any time before the due date. Interest runs only on what you owe.")}</p>
          </Tech>
        </Sheet>
      )}
      {!owes && <Close o={o} />}
      <Tech rows={[[tr("Rate a year"), m.pool ? percent(m.pool.rateBpsYear) : "—"], [tr("Watch from"), percent(set.maxLtvBps)], [tr("Sell from"), tr("{threshold}, {bonus} discount", { threshold: percent(set.liquidationThresholdBps), bonus: percent(set.liquidationBonusBps) })],
        [tr("Interest"), tr("Only on what you owe")], [tr("Paying early"), tr("No cost")], [tr("On-chain"), short(line.id, 8, 6)]]} />
    </>
  );
}

/** The prototype's Collateral screen for one line: the gauge as the protagonist, what is locked, then the two signed actions the app needs. */
function CollateralBlock({ o }: { o: Owned }) {
  const { m, line, sm } = o, t = sm.tokens.stable, c = m.collateral, set = sm.settings.current;
  const [state, tone] = STATE[line.state];
  const one = 10n ** BigInt(c.decimals);
  const price = (p: bigint) => `${t.ticker} ${fmt(num((p * one) / set.oracleScale, t))}`;
  const ratio = Number(line.ltvBps) / 10_000, warnAt = Number(set.maxLtvBps) / 10_000, sellAt = Number(set.liquidationThresholdBps) / 10_000;
  const owes = line.debt > 0n;
  return (
    <>
      <Hero actions={[
        { label: tr("Add"), icon: "loan", onClick: () => document.getElementById(ADD)?.scrollIntoView({ behavior: "smooth", block: "center" }) },
        ...(owes ? [{ label: tr("Repay"), icon: "repay", href: `/app/user/pay?line=${line.id}` }] : []),
      ]}>
        <div className="l-between"><p className="l-label">{tr("Your collateral is at")}</p><Chip tone={tone}>{tr(state)}</Chip></div>
        <Gauge ratio={ratio} warnAt={warnAt} sellAt={sellAt}>{Math.round(ratio * 100)}<small>%</small></Gauge>
        <GaugeLegend warnAt={warnAt} sellAt={sellAt} />
      </Hero>
      <div className="l-two">
        <Mini icon={<AssetChip ticker={t.ticker} />} label={tr("You owe")} value={`${t.ticker} ${money(line.debt, t)}`} />
        <Mini icon="assets" label={tr("As collateral")} value={`USD ${money(line.value, t)}`} />
      </div>
      {line.state !== "healthy" && <Notice tone={line.state === "watch" ? "warn" : "bad"}>{line.state === "watch" ? tr("The price fell under the watch line: spending is paused. Add collateral or pay part of the loan.") : line.defaulted ? tr("The loan is past its due date: your issuer can buy back part of your collateral to pay it. Repay now to keep it all.") : tr("The price is past the sell line: your issuer can buy back part of your collateral to pay the debt, and you keep the rest. Act now.")}</Notice>}
      <div className="l-sech"><h2 className="l-h2">{tr("What you pledge")}</h2></div>
      <div className="l-sheet lst"><Row chip={<AssetChip ticker={m.ticker} />} name={m.name} sub={tr("{qty} {ticker} · up to {pct}", { qty: money(line.collateralQty, c), ticker: m.ticker, pct: percent(set.maxLtvBps) })} value={`USD ${money(line.value, t)}`} /></div>
      {owes ? <Fix o={o} /> : <Close o={o} />}
      <Sheet><Tech label={tr("Credit limit, {ticker} {amount}", { ticker: t.ticker, amount: money(line.creditLimit, t) })}><Limit o={o} /></Tech></Sheet>
      <Tech rows={[[tr("Watch from"), percent(set.maxLtvBps)], [tr("Sell from"), tr("{threshold}, {bonus} discount", { threshold: percent(set.liquidationThresholdBps), bonus: percent(set.liquidationBonusBps) })],
        ...(m.price ? [[tr("{ticker} price", { ticker: m.ticker }), `${t.ticker} ${fmt(num(perUnit(m), t))}`]] as [string, string][] : []),
        ...(owes && m.price ? [[tr("Watch price"), price(line.stopPrice)], [tr("Sell price"), price(line.liquidationPrice)]] as [string, string][] : []), [tr("Collateral"), tr("Vault at a CIP-113 address")]]} />
    </>
  );
}

/** The line's size: up to what the collateral allows at the max LTV, down to what is owed. A lower limit caps the risk. */
function Limit({ o }: { o: Owned }) {
  const { m, line } = o, t = o.sm.tokens.stable;
  const top = debtLimit(o.sm, line.collateralQty);
  const [text, setText] = useState("");
  const next = units(text, t);
  const problem = next <= 0n ? tr("Type the new limit") : next === line.creditLimit ? tr("That is the limit now")
    : next < line.debt ? tr("You owe {ticker} {amount}: the limit cannot go under it", { ticker: t.ticker, amount: money(line.debt, t) })
    : next > top ? tr("Your collateral allows up to {ticker} {amount}: add collateral first", { ticker: t.ticker, amount: money(top, t) }) : null;
  return (
    <Flow title={tr("Limit changed")} next={[{ label: tr("Back to collateral"), href: COLLATERAL }]}>
      <ListRows rows={[
        [tr("Limit now"), `${t.ticker} ${money(line.creditLimit, t)}`],
        [tr("You owe"), `${t.ticker} ${money(line.debt, t)}`],
        [tr("Your collateral allows up to"), `${t.ticker} ${money(top, t)}`],
      ]} />
      <AmountInput label={tr("New limit")} currency={t.ticker} value={text} onChange={setText} />
      <Sign market={m.ix} label={tr("Change the limit")} problem={problem} build={(st) => st.manageLine(line.out, { creditLimit: next })} />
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
      <h2 className="l-h2">{tr("Add collateral")}</h2>
      <p className="l-hint">{tr("More {ticker} in the line, more room before the watch line. You hold {free} {ticker} free.", { ticker: m.ticker, free: money(free, c) })}</p>
      <Flow title={tr("Collateral added")} next={[{ label: tr("Back to collateral"), href: COLLATERAL }]}>
        <AmountInput label={tr("Add {ticker}", { ticker: m.ticker })} currency={m.ticker} value={text} onChange={setText} />
        <Sign need="holder" market={m.ix} label={tr("Add collateral")}
          problem={free === 0n ? tr("You have no free {ticker}", { ticker: m.ticker }) : add <= 0n ? tr("Type a quantity") : add > free ? tr("You hold {qty} {ticker}", { qty: money(free, c), ticker: m.ticker }) : null}
          build={(st) => st.addCollateral(line.out, add)} />
              </Flow>
    </section>
  );
}

function Close({ o }: { o: Owned }) {
  return (
    <section className="l-sheet u-l-act">
      <h2 className="l-h2">{tr("Close the line")}</h2>
      <Flow title={tr("Line closed")} subtitle={tr("Your {ticker} is back in your wallet.", { ticker: o.m.ticker })} next={[{ label: tr("Back home"), href: "/app/user" }]}>
        <Sign market={o.m.ix} label={tr("Close and get my collateral back")} summary={tr("Nothing owed. Returns {qty} {ticker}.", { qty: money(o.line.collateralQty, o.m.collateral), ticker: o.m.ticker })}
          build={(st) => st.closeLine(o.line.out)} />
      </Flow>
    </section>
  );
}
