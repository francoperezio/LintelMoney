"use client";

import Link from "next/link";
import { useState } from "react";

import { formatShort } from "../../../../lib/assets";
import { schedule, TERMS } from "../../../../lib/installments";
import type { MarketSnapshot } from "../../../../lib/market";
import { plan } from "../../../../lib/quote";
import { t as tr } from "../../../../lib/i18n";
import { lineFor } from "../../../../lib/send";
import { Icon } from "../../icons";
import { DoneContext, percent, Sign } from "../../shell";
import { Amount, assetColor, AssetChip, BarPicker, BigAmount, Chips, Empty, Gauge, GaugeLegend, Hero, Keypad, Knob, Mini, Progress, Sheet, Split, StepTitle, Tech, Top, useToast } from "../../ui";
import { capOf, date, fmt, Flow, Gate, heldOf, money, num, perUnit, saveTerm, targetBps } from "../shared";
import "../user.css";
import "./borrow.css";

type Step = 1 | 2 | 3 | 4;

/** Borrow in four steps on one route: the asset, the amount, the term, then review and sign (opens a line and draws the dollars). */
export default function Borrow() {
  const [step, setStep] = useState<Step>(1);
  return (
    <>
      {step === 1 ? <Top back="/app/user" title={tr("Borrow")} /> : (
        <header className="l-top sub">
          <button type="button" className="l-back u-b-back" aria-label={tr("Back to the previous step")} onClick={() => setStep((step - 1) as Step)}><Icon name="back" /></button>
          <div><h1 className="l-h1">{tr("Borrow")}</h1></div>
        </header>
      )}
      <Gate>{(s) => <Body s={s} step={step} setStep={setStep} />}</Gate>
    </>
  );
}

function Body({ s, step, setStep }: { s: MarketSnapshot; step: Step; setStep: (v: Step) => void }) {
  const t = s.tokens.stable, toast = useToast();
  const caps = s.markets.map((m) => ({ m, ...capOf(s, m) }));
  const firstOk = caps.find((c) => !c.reason);
  const [pick, setPick] = useState<string | null>(firstOk?.m.ticker ?? null);
  const sel = caps.find((c) => c.m.ticker === pick && !c.reason) ?? firstOk;
  const one = 10n ** BigInt(t.decimals);
  const max = sel ? Number(sel.cap / one) : 0;
  // The typed amount, whole dollars; null until touched: half the cap.
  const [text, setText] = useState<string | null>(null);
  const [months, setMonths] = useState<number>(12);
  // What Continue agreed to, frozen: the reload after step 1 shrinks the free collateral and would change the amount and market.
  const [frozen, setFrozen] = useState<{ mIx: number; amt: bigint; qty: bigint; months: number; sched: ReturnType<typeof schedule> } | null>(null);
  if (step === 4 && frozen) return <Confirm s={s} {...frozen} />;
  if (!sel || max < 1) {
    const lined = caps.some((c) => c.lined);
    return <><Empty title={tr("You cannot open a new line")}>{caps.map((c) => `${c.m.name}: ${c.reason ?? tr("too little free")}`).join(" · ")}. {lined ? tr("One line per asset: raise its limit or add collateral there.") : tr("Get test tokens, or wait for a fresh price.")}</Empty>
      <div className="l-pie">{lined ? <Link className="l-btn" href="/app/user/loan?view=collateral">{tr("Manage my line")}</Link> : <Link className="l-btn" href="/app/issuer/tools">{tr("Get test tokens")}</Link>}</div></>;
  }
  const m = sel.m;
  const shown = text ?? String(Math.max(1, Math.floor(max / 2)));
  const amountWhole = Number(shown || 0);
  const low = amountWhole < 1, high = amountWhole > max, bad = low || high;
  const rate = Number(m.pool!.rateBpsYear);

  if (step === 1) return (
    <>
      <StepTitle step={1}>{tr("What do you pledge as collateral?")}</StepTitle>
      <Hero label={tr("You can borrow up to")}>
        <Amount value={formatShort(sel.cap, t.decimals, 0)} currency={t.ticker} after />
        <Split label={tr("What each asset would let you borrow")} parts={caps.filter((c) => c.cap > 0n).map((c) => ({ label: c.m.name.split(" ")[0], value: num(c.cap, t), color: assetColor(c.m.ticker) }))} />
      </Hero>
      {/* One asset per line: the switches work as a radio. */}
      <div className="l-sheet lst" role="group" aria-label={tr("What do you pledge?")}>
        {caps.map((c) => (
          <button key={c.m.ticker} type="button" className="l-row" role="switch" aria-checked={c.m.ticker === m.ticker} aria-disabled={Boolean(c.reason)}
            onClick={() => { if (c.reason) toast(c.reason); else { setPick(c.m.ticker); setText(null); } }}>
            <AssetChip ticker={c.m.ticker} />
            <span><b>{c.m.name}</b><small>{c.reason ?? tr("USD {value} · up to {pct}", { value: formatShort((heldOf(s, c.m) * perUnit(c.m)) / 10n ** BigInt(c.m.collateral.decimals), t.decimals, 0), pct: percent(targetBps(c.m)) })}</small></span>
            <Knob />
          </button>
        ))}
      </div>
      <div className="l-pie"><button type="button" className="l-btn" onClick={() => setStep(2)}>{tr("Continue")}</button></div>
    </>
  );

  if (step === 2) {
    const quick = [500, 1000].filter((v) => v < max);
    return (
      <>
        <StepTitle step={2}>{tr("How much do you need?")}</StepTitle>
        <div className="u-b-amount">
          <BigAmount text={shown} currency={t.ticker} error={bad && shown !== ""}
            hint={high ? tr("The most you can borrow is {ticker} {max}", { ticker: t.ticker, max: max.toLocaleString("en") }) : low ? tr("Type an amount from {ticker} 1", { ticker: t.ticker }) : tr("Up to {ticker} {max}", { ticker: t.ticker, max: max.toLocaleString("en") })} />
          <Progress value={amountWhole / max} label={tr("{ticker} {amount} of {max} available", { ticker: t.ticker, amount: amountWhole.toLocaleString("en"), max: max.toLocaleString("en") })} />
          <Chips label={tr("Quick amounts")} value={amountWhole} onPick={(v) => setText(String(v))}
            options={[...quick.map((v) => ({ value: v, label: v.toLocaleString("en") })), { value: max, label: tr("Max") }]} />
        </div>
        <div className="l-pie u-b-kp">
          <Keypad value={shown} onChange={setText} decimals={0} label={tr("Amount in {ticker}", { ticker: t.ticker })} />
          <button type="button" className="l-btn" disabled={bad} onClick={() => setStep(3)}>{tr("Continue")}</button>
        </div>
      </>
    );
  }

  // Step 3 (also where step 4 lands if nothing was frozen). An amount out of range falls back into it.
  const whole = Math.min(Math.max(amountWhole, 1), max);
  const amt = BigInt(whole) * one;
  const sched = schedule(whole, rate, months);
  const lock = plan(amt, m.price!.price, m.settings.current, targetBps(m));
  const pays = TERMS.map((n) => schedule(whole, rate, n).payment), top = Math.max(...pays);
  return (
    <>
      <StepTitle step={3}>{tr("Over how many months?")}</StepTitle>
      <Hero label={tr("You pay per month")}>
        <Amount value={fmt(sched.payment)} currency={t.ticker} after />
        <BarPicker label={tr("Months")} value={months} onPick={setMonths} options={TERMS.map((n, i) => ({ value: n, label: `${n}`, height: top > 0 ? pays[i] / top : 1 }))} />
      </Hero>
      <div className="l-two">
        <Mini icon={<AssetChip ticker={t.ticker} />} label={tr("Total to repay")} value={`${t.ticker} ${fmt(sched.total)}`} />
        <Mini icon="coin" label={tr("Annual rate")} value={percent(rate)} />
      </div>
      <p className="l-hint u-b-note">{tr("A suggested plan: pay any time. The term sets the line's due date on-chain: repay in full by then, or the issuer may buy your {ticker} back a week later.", { ticker: m.ticker })}</p>
      <div className="l-pie"><button type="button" className="l-btn" onClick={() => { setFrozen({ mIx: m.ix, amt, qty: lock.qty, months, sched }); setStep(4); }}>{tr("Review")}</button></div>
    </>
  );
}

/** Review: the plan, then two signatures: open the line, then receive the dollars. */
function Confirm({ s, mIx, amt, qty, months, sched }: { s: MarketSnapshot; mIx: number; amt: bigint; qty: bigint; months: number; sched: ReturnType<typeof schedule> }) {
  const m = s.markets.find((x) => x.ix === mIx)!, t = s.tokens.stable, me = s.wallet!;
  const [opened, setOpened] = useState<string | null>(null);
  const limit = lineFor(amt, amt, t.decimals);
  const cfg = m.settings.current, warnAt = Number(cfg.maxLtvBps) / 10_000, sellAt = Number(cfg.liquidationThresholdBps) / 10_000;
  const value = num((qty * perUnit(m)) / 10n ** BigInt(m.collateral.decimals), t);
  // The loan over what is locked, at today's price; the plan's target while there is no price.
  const ratio = value > 0 ? num(amt, t) / value : Number(targetBps(m)) / 10_000;
  return (
    <>
      <StepTitle step={4}>{tr("Review and confirm")}</StepTitle>
      <Hero label={tr("You receive instantly")}>
        <Amount value={fmt(num(amt, t))} currency={t.ticker} after />
        <div className="u-b-lock"><AssetChip ticker={m.ticker} /><span className="l-label">{tr("{qty} {ticker} as collateral", { qty: formatShort(qty, m.collateral.decimals, 4), ticker: m.ticker })}</span></div>
      </Hero>
      <div className="l-two">
        <Mini icon={<AssetChip ticker={t.ticker} />} label={tr("Installment × {months}", { months })} value={`${t.ticker} ${fmt(sched.payment)}`} />
        <Mini icon="calendar" label={tr("First installment")} value={sched.rows[0] ? date(sched.rows[0].due) : "—"} />
      </div>
      <Sheet className="u-b-gauge">
        <div className="l-between"><p className="l-label">{tr("Your collateral")}</p><p className="l-label"><b>0 %</b> → <b>{Math.round(ratio * 100)} %</b></p></div>
        <Gauge ratio={0} next={ratio} warnAt={warnAt} sellAt={sellAt} />
        <GaugeLegend warnAt={warnAt} sellAt={sellAt} />
      </Sheet>
      <Tech rows={[
        [tr("Total to repay"), `${t.ticker} ${fmt(sched.total)}`], [tr("Interest"), `${t.ticker} ${fmt(sched.interest)}`],
        [tr("You lock"), `${formatShort(qty, m.collateral.decimals, 4)} ${m.ticker}`],
        [tr("Rate"), tr("{pct} a year, on what you owe", { pct: percent(Number(m.pool!.rateBpsYear)) })], [tr("Plan"), tr("Equal monthly payments (suggested)")],
        [tr("Loan to value"), tr("{pct} when you borrow", { pct: percent(targetBps(m)) })], [tr("Watch at"), percent(cfg.maxLtvBps)], [tr("Sell at"), tr("{threshold}, {bonus} discount", { threshold: percent(cfg.liquidationThresholdBps), bonus: percent(cfg.liquidationBonusBps) })],
        [tr("Price"), tr("USD {price} per {ticker}", { price: money(perUnit(m), t), ticker: m.ticker })], [tr("Market"), m.ticker], [tr("Paying early"), tr("No cost")],
        [tr("Action"), "OpenLine"], [tr("Contract"), tr("Market {ticker} (Aiken)", { ticker: m.ticker })], [tr("Vault"), tr("CIP-113 address")], [tr("Signed with"), "Lace"],
      ]} />
      <p className="l-hint u-b-note">{tr("Due {date}: pay any time before. If the debt is still open a week after it, or the price falls past the sell line, the issuer buys your {ticker} back and you keep the rest.", { date: date(Date.now() + months * 30 * 86_400_000), ticker: m.ticker })}</p>
      <div className="l-pie u-b-sign">
      <Flow title={tr("Done, you now have {amount} {ticker}", { amount: money(amt, t), ticker: t.ticker })} subtitle={sched.rows[0] ? tr("First installment: {date}.", { date: date(sched.rows[0].due) }) : tr("The dollars are in your balance.")} next={[{ label: tr("Back to home"), href: "/app/user" }]}>
        {!opened ? (
          <DoneContext.Provider value={(_, hash) => setOpened(hash)}>
            <p className="l-label">{tr("Step {n} of {of}", { n: 1, of: 2 })}</p>
            <Sign need="holder" market={m.ix} label={tr("Confirm and sign")}
              summary={tr("Locks {qty} {ticker} and opens a line of {stable} {limit}.", { qty: formatShort(qty, m.collateral.decimals, 4), ticker: m.ticker, stable: t.ticker, limit: money(limit, t) })}
              build={(st) => st.openLine({ collateralQty: qty, creditLimit: limit, cards: [{ holder: { kind: "key", hash: me.keyHash }, limit }], termMs: BigInt(months) * 30n * 86_400_000n })} />
          </DoneContext.Provider>
        ) : (
          <>
            <p className="l-label">{tr("Step {n} of {of}", { n: 2, of: 2 })}</p>
            <Sign market={m.ix} label={tr("Receive {ticker} {amount}", { ticker: t.ticker, amount: money(amt, t) })}
              summary={tr("Draws the dollars from the pool into your wallet.")}
              build={async (st) => {
                const l = (await st.lines()).find((x) => x.ref.startsWith(`${opened}#`));
                if (!l) throw new Error(tr("The line is not on-chain yet: try again in a moment"));
                saveTerm(l.datum.id, months);
                return st.spend(l.utxo.input, 0, amt, me.address);
              }} />
          </>
        )}
      </Flow>
      </div>
    </>
  );
}
