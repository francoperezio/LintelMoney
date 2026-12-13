"use client";

import Link from "next/link";
import { useState } from "react";

import { formatShort } from "../../../../lib/assets";
import { schedule, TERMS } from "../../../../lib/installments";
import type { LineCard, MarketSnapshot } from "../../../../lib/market";
import { plan } from "../../../../lib/quote";
import { lineFor, MAX_CARDS } from "../../../../lib/send";
import { DoneContext, percent, Sign } from "../../shell";
import { Amount, AssetPicker, Empty, ListRows, Segmented, Sheet, Tech, Top, useToast } from "../../ui";
import { CollateralBand } from "../../ui/drawings";
import { capOf, date, fmt, Flow, Gate, money, newCards, num, perUnit, rowsProblem, saveTerm, targetBps, AllowanceRows, type AllowanceRow } from "../shared";
import "../user.css";

/** Borrow: pick the asset, the amount and a term (simulator), then review and sign (opens a line and draws the dollars). */
export default function Borrow() {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <Top back={confirm ? undefined : "/app/user"} title={confirm ? "Review the loan" : "Borrow"} right={confirm ? <button type="button" className="l-btn sm alt" onClick={() => setConfirm(false)}>Edit</button> : undefined} />
      <Gate>{(s) => <Body s={s} confirm={confirm} setConfirm={setConfirm} />}</Gate>
    </>
  );
}

function Body({ s, confirm, setConfirm }: { s: MarketSnapshot; confirm: boolean; setConfirm: (v: boolean) => void }) {
  const t = s.tokens.stable, toast = useToast();
  const caps = s.markets.map((m) => ({ m, ...capOf(s, m) }));
  const firstOk = caps.find((c) => !c.reason);
  const [pick, setPick] = useState<string | null>(firstOk?.m.ticker ?? null);
  const sel = caps.find((c) => c.m.ticker === pick && !c.reason) ?? firstOk;
  const one = 10n ** BigInt(t.decimals);
  const max = sel ? Number(sel.cap / one) : 0;
  const [whole, setWhole] = useState<number | null>(null);
  const [months, setMonths] = useState<number>(12);
  // What Continue agreed to, frozen: the reload after step 1 shrinks the free collateral and would change the amount and market.
  const [frozen, setFrozen] = useState<{ mIx: number; amt: bigint; qty: bigint; months: number; sched: ReturnType<typeof schedule> } | null>(null);
  if (confirm && frozen) return <Confirm s={s} {...frozen} />;
  if (!sel || max < 1) {
    const lined = caps.some((c) => c.reason?.startsWith("You already have"));
    return <Empty title="You cannot open a new line" action={lined ? <Link className="l-btn" href="/app/user/loan">Manage my line</Link> : <Link className="l-btn" href="/app/issuer/tools">Get test tokens</Link>}>{caps.map((c) => `${c.m.name}: ${c.reason ?? "too little free"}`).join(" · ")}. {lined ? "One line per asset: raise its limit, add collateral or an allowance there." : "Get test tokens, or wait for a fresh price."}</Empty>;
  }
  const m = sel.m;
  const amountWhole = Math.min(whole ?? Math.max(1, Math.floor(max / 2)), max);
  const amt = BigInt(amountWhole) * one;
  const rate = Number(m.pool!.rateBpsYear);
  const sched = schedule(amountWhole, rate, months);
  const lock = plan(amt, m.price!.price, m.settings.current, targetBps(m));
  const value = num((lock.qty * perUnit(m)) / 10n ** BigInt(m.collateral.decimals), t);
  const cfg = m.settings.current;
  const picker = (
    <AssetPicker label="What do you lock?" selected={m.ticker} onPick={setPick} onBlocked={(r) => toast(r)}
      items={caps.map((c) => ({ id: c.m.ticker, ticker: c.m.ticker, name: c.m.name, sub: c.reason ? undefined : `Up to ${t.ticker} ${money(c.cap, t)}`, disabled: c.reason }))} />
  );
  const result = (
    <Sheet className="u-result">
      <p className="l-label">You pay a month (suggested)</p>
      <Amount value={fmt(sched.payment)} currency={t.ticker} size={36} />
      <ListRows rows={[["Total to repay", `${t.ticker} ${fmt(sched.total)}`], ["Interest", `${t.ticker} ${fmt(sched.interest)}`]]} />
      <p className="l-label">What you lock</p>
      <CollateralBand width={400} value={value} loan={amountWhole} warnAt={Number(cfg.maxLtvBps) / 10_000} sellAt={Number(cfg.liquidationThresholdBps) / 10_000} currency={t.ticker} />
      <p className="l-p">You lock {formatShort(lock.qty, m.collateral.decimals, 4)} {m.ticker} of {m.name}. It stays yours and comes back when you repay.</p>
      <p className="l-hint">A suggested plan: pay any time, no fixed due date on-chain.</p>
      <Tech rows={[
        ["Rate", `${percent(rate)} a year, on what you owe`], ["Plan", "Equal monthly payments (suggested)"],
        ["Loan to value", `${percent(targetBps(m))} when you borrow`], ["Watch at", percent(cfg.maxLtvBps)], ["Sell at", `${percent(cfg.liquidationThresholdBps)}, ${percent(cfg.liquidationDiscountBps)} discount`],
        ["Price", `USD ${money(perUnit(m), t)} per ${m.ticker}`], ["Market", m.ticker], ["Paying early", "No cost"],
      ]} />
    </Sheet>
  );
  return (
    <div className="l-wide u-split">
      <Sheet>
        {picker}
        <label className="u-field">
          <span className="l-label">How much do you need?</span>
          <Amount value={money(amt, t)} currency={t.ticker} size={32} />
          <input type="range" min={1} max={max} step={1} value={amountWhole} onChange={(e) => setWhole(Number(e.target.value))} aria-label={`Amount in ${t.ticker}`} />
          <span className="u-range"><span>1</span><span>{max}</span></span>
        </label>
        <Segmented label="Over how many months?" options={TERMS.map((n) => ({ value: n, label: `${n}` }))} value={months} onChange={setMonths} />
        <button type="button" className="l-btn" onClick={() => { setFrozen({ mIx: m.ix, amt, qty: lock.qty, months, sched }); setConfirm(true); }}>Continue</button>
      </Sheet>
      {result}
    </div>
  );
}

/** Review: the plan, optional allowances, then two signatures: open the line, then receive the dollars. */
function Confirm({ s, mIx, amt, qty, months, sched }: { s: MarketSnapshot; mIx: number; amt: bigint; qty: bigint; months: number; sched: ReturnType<typeof schedule> }) {
  const m = s.markets.find((x) => x.ix === mIx)!, t = s.tokens.stable, me = s.wallet!;
  const [rows, setRows] = useState<AllowanceRow[]>([]);
  const [give, setGive] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const limit = lineFor(amt, amt, t.decimals);
  const problem = give ? rowsProblem(rows, t) : null;
  return (
    <div className="u-stack">
      <Sheet>
        <p className="l-label">You get in your balance</p>
        <Amount value={money(amt, t)} currency={t.ticker} size={40} />
        <ListRows rows={[
          ["Monthly payment (suggested)", `${t.ticker} ${fmt(sched.payment)}`], ["Payments", `${months}`],
          ["First payment", sched.rows[0] ? date(sched.rows[0].due) : "—"], ["Total to repay", `${t.ticker} ${fmt(sched.total)}`],
          ["You lock", `${formatShort(qty, m.collateral.decimals, 4)} ${m.ticker}`],
        ]} />
        <p className="l-hint">The collateral sits in a contract and only moves with your signature. Pay any time, no fixed due date on-chain.</p>
      </Sheet>
      {!opened && (
        <Sheet title="Give allowances (optional)">
          <p className="l-p">Let someone spend from this line up to a monthly limit.</p>
          {give ? <AllowanceRows rows={rows} setRows={(r) => setRows(r.slice(0, MAX_CARDS - 1))} t={t} />
            : <button type="button" className="l-btn sm alt" onClick={() => { setGive(true); setRows([{ holder: "", limit: "", frozen: false }]); }}>Add an allowance</button>}
        </Sheet>
      )}
      <Flow title={`You got ${t.ticker} ${money(amt, t)}`} subtitle="The dollars are in your balance." next={[{ label: "See my loan", href: "/app/user/loan" }]}>
        {!opened ? (
          <DoneContext.Provider value={(_, hash) => setOpened(hash)}>
            <p className="l-label">Step 1 of 2</p>
            <Sign need="holder" market={m.ix} label="Confirm and sign" problem={problem}
              summary={<>Locks {formatShort(qty, m.collateral.decimals, 4)} {m.ticker} and opens a line of {t.ticker} {money(limit, t)}.</>}
              build={async (st) => {
                const cards: LineCard[] = [{ holder: { kind: "key", hash: me.keyHash }, limit, spent: 0n, periodStart: 0n, frozen: false }, ...(give ? await newCards(rows, t) : [])];
                return st.openLine({ collateralQty: qty, creditLimit: limit, cards });
              }} />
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
    </div>
  );
}
