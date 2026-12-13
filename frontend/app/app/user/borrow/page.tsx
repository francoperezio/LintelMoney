"use client";

import Link from "next/link";
import { useState } from "react";

import { formatShort } from "../../../../lib/assets";
import { schedule, TERMS } from "../../../../lib/installments";
import type { MarketSnapshot } from "../../../../lib/market";
import { plan } from "../../../../lib/quote";
import { lineFor } from "../../../../lib/send";
import { Icon } from "../../icons";
import { DoneContext, percent, Sign } from "../../shell";
import { Amount, AssetChip, AssetPicker, BarPicker, BigAmount, Chips, Empty, Gauge, GaugeLegend, Hero, Keypad, ListRows, Mini, Progress, Sheet, StepTitle, Tech, Top, useToast } from "../../ui";
import { capOf, date, fmt, Flow, Gate, money, num, perUnit, saveTerm, targetBps } from "../shared";
import "../user.css";
import "./borrow.css";

type Step = 1 | 2 | 3 | 4;

/** Borrow in four steps on one route: the asset, the amount, the term, then review and sign (opens a line and draws the dollars). */
export default function Borrow() {
  const [step, setStep] = useState<Step>(1);
  return (
    <>
      {step === 1 ? <Top back="/app/user" title="Borrow" /> : (
        <header className="l-top sub">
          <button type="button" className="l-back u-b-back" aria-label="Back to the previous step" onClick={() => setStep((step - 1) as Step)}><Icon name="back" /></button>
          <div><h1 className="l-h1">Borrow</h1></div>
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
    const lined = caps.some((c) => c.reason?.startsWith("You already have"));
    return <Empty title="You cannot open a new line" action={lined ? <Link className="l-btn" href="/app/user/loan">Manage my line</Link> : <Link className="l-btn" href="/app/issuer/tools">Get test tokens</Link>}>{caps.map((c) => `${c.m.name}: ${c.reason ?? "too little free"}`).join(" · ")}. {lined ? "One line per asset: raise its limit or add collateral there." : "Get test tokens, or wait for a fresh price."}</Empty>;
  }
  const m = sel.m;
  const shown = text ?? String(Math.max(1, Math.floor(max / 2)));
  const amountWhole = Number(shown || 0);
  const low = amountWhole < 1, high = amountWhole > max, bad = low || high;
  const rate = Number(m.pool!.rateBpsYear);

  if (step === 1) return (
    <>
      <StepTitle step={1}>What do you lock?</StepTitle>
      <Hero label="You can borrow up to"><Amount value={money(sel.cap, t)} currency={t.ticker} /></Hero>
      <AssetPicker label="What do you lock?" selected={m.ticker} onPick={(id) => { setPick(id); setText(null); }} onBlocked={(r) => toast(r)}
        items={caps.map((c) => ({ id: c.m.ticker, ticker: c.m.ticker, name: c.m.name, sub: c.reason ? undefined : `Up to ${t.ticker} ${money(c.cap, t)}`, disabled: c.reason }))} />
      <p className="l-hint">One asset per line. It stays yours and comes back when you repay.</p>
      <div className="l-foot"><button type="button" className="l-btn" onClick={() => setStep(2)}>Continue</button></div>
    </>
  );

  if (step === 2) {
    const quick = [500, 1000].filter((v) => v < max);
    return (
      <>
        <StepTitle step={2}>How much do you need?</StepTitle>
        <div className="u-b-amount">
          <BigAmount text={shown} currency={t.ticker} error={bad && shown !== ""}
            hint={high ? `The most you can borrow is ${t.ticker} ${max.toLocaleString("en")}` : low ? `Type an amount from ${t.ticker} 1` : `Up to ${t.ticker} ${max.toLocaleString("en")} against your ${m.ticker}`} />
          <Progress value={amountWhole / max} label={`${t.ticker} ${amountWhole.toLocaleString("en")} of ${max.toLocaleString("en")} available`} />
          <Chips label="Quick amounts" value={amountWhole} onPick={(v) => setText(String(v))}
            options={[...quick.map((v) => ({ value: v, label: v.toLocaleString("en") })), { value: max, label: "Max" }]} />
        </div>
        <div className="u-b-kp"><Keypad value={shown} onChange={setText} decimals={0} label={`Amount in ${t.ticker}`} /></div>
        <div className="l-foot"><button type="button" className="l-btn" disabled={bad} onClick={() => setStep(3)}>Continue</button></div>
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
      <StepTitle step={3}>Over how many months?</StepTitle>
      <Hero label="You pay a month (suggested)">
        <Amount value={fmt(sched.payment)} currency={t.ticker} />
        <BarPicker label="Months" value={months} onPick={setMonths} options={TERMS.map((n, i) => ({ value: n, label: `${n}`, height: top > 0 ? pays[i] / top : 1 }))} />
      </Hero>
      <div className="l-two">
        <Mini icon="pay" label="Total to repay" value={`${t.ticker} ${fmt(sched.total)}`} />
        <Mini icon="price" label="Rate a year" value={percent(rate)} />
      </div>
      <p className="l-hint">A suggested plan: pay any time. The term sets the line's due date on-chain: repay in full by then, or the issuer may buy the gold back a week later.</p>
      <div className="l-foot"><button type="button" className="l-btn" onClick={() => { setFrozen({ mIx: m.ix, amt, qty: lock.qty, months, sched }); setStep(4); }}>Review</button></div>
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
      <StepTitle step={4}>Review and confirm</StepTitle>
      <Hero label="You get in your balance">
        <Amount value={money(amt, t)} currency={t.ticker} />
        <div className="u-b-lock"><AssetChip ticker={m.ticker} /><span className="l-label">{formatShort(qty, m.collateral.decimals, 4)} {m.ticker} locked</span></div>
      </Hero>
      <div className="l-two">
        <Mini icon="pay" label={`Payment × ${months} (suggested)`} value={`${t.ticker} ${fmt(sched.payment)}`} />
        <Mini icon="activity" label="First payment" value={sched.rows[0] ? date(sched.rows[0].due) : "—"} />
      </div>
      <Sheet className="u-b-gauge">
        <p className="l-label">Your collateral</p>
        <Gauge ratio={ratio} warnAt={warnAt} sellAt={sellAt}>{Math.round(ratio * 100)} %</Gauge>
        <GaugeLegend warnAt={warnAt} sellAt={sellAt} />
        <ListRows rows={[
          ["Due", `${date(Date.now() + months * 30 * 86_400_000)}: repay in full by then`],
          ["Total to repay", `${t.ticker} ${fmt(sched.total)}`], ["Interest", `${t.ticker} ${fmt(sched.interest)}`],
          ["You lock", `${formatShort(qty, m.collateral.decimals, 4)} ${m.ticker}`],
        ]} />
        <p className="l-hint">The collateral sits in a contract and comes back to you when you repay. Pay any time before the due date; if the debt is still open a week after it, or the gold falls past the sell line, the issuer buys it back and you keep the rest.</p>
      </Sheet>
      <Tech label="Loan terms" rows={[
        ["Rate", `${percent(Number(m.pool!.rateBpsYear))} a year, on what you owe`], ["Plan", "Equal monthly payments (suggested)"],
        ["Loan to value", `${percent(targetBps(m))} when you borrow`], ["Watch at", percent(cfg.maxLtvBps)], ["Sell at", `${percent(cfg.liquidationThresholdBps)}, ${percent(cfg.liquidationBonusBps)} discount`],
        ["Price", `USD ${money(perUnit(m), t)} per ${m.ticker}`], ["Market", m.ticker], ["Paying early", "No cost"],
      ]} />
      <Flow title={`You got ${t.ticker} ${money(amt, t)}`} subtitle="The dollars are in your balance." next={[{ label: "See my loan", href: "/app/user/loan" }]}>
        {!opened ? (
          <DoneContext.Provider value={(_, hash) => setOpened(hash)}>
            <p className="l-label">Step 1 of 2</p>
            <Sign need="holder" market={m.ix} label="Confirm and sign"
              summary={<>Locks {formatShort(qty, m.collateral.decimals, 4)} {m.ticker} and opens a line of {t.ticker} {money(limit, t)}.</>}
              build={(st) => st.openLine({ collateralQty: qty, creditLimit: limit, cards: [{ holder: { kind: "key", hash: me.keyHash }, limit }], termMs: BigInt(months) * 30n * 86_400_000n })} />
            <Tech rows={[["Action", "OpenLine"], ["Contract", `Market ${m.ticker} (Aiken)`], ["Vault", "CIP-113 address"], ["Signed with", "Lace"]]} />
          </DoneContext.Provider>
        ) : (
          <>
            <p className="l-label">Step 2 of 2</p>
            <Sign market={m.ix} label={`Receive ${t.ticker} ${money(amt, t)}`}
              summary="Draws the dollars from the pool into your wallet."
              build={async (st) => {
                const l = (await st.lines()).find((x) => x.ref.startsWith(`${opened}#`));
                if (!l) throw new Error("The line is not on-chain yet: try again in a moment");
                saveTerm(l.datum.id, months);
                return st.spend(l.utxo.input, 0, amt, me.address);
              }} />
          </>
        )}
      </Flow>
    </>
  );
}
