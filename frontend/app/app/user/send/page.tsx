"use client";

import { useId, useState } from "react";

import { formatShort, short } from "../../../../lib/assets";
import { schedule } from "../../../../lib/installments";
import type { MarketSnapshot, Stocky } from "../../../../lib/market";
import { lineFor, selfCards, sendSources, type Source } from "../../../../lib/send";
import { DoneContext, percent, Sign } from "../../shell";
import { BigAmount, Chips, Keypad, Mini, OptionCard, Tech, Top } from "../../ui";
import { fmt, Flow, Gate, isAddress, money, num, termOf, units } from "../shared";
import "../user.css";

const CHIPS = [50, 100, 250, 500];

/** Send: amount, who gets it, where it comes from (your line or a new line), then sign. */
export default function Send() {
  return (
    <>
      <Top back="/app/user" title="Send" />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const t = s.tokens.stable, me = s.wallet!, id = useId();
  const [text, setText] = useState("");
  const [to, setTo] = useState<"me" | "other">("other");
  const [addr, setAddr] = useState("");
  const [key, setKey] = useState<string | null>(null);
  // Once step 1 is on-chain the amount is frozen and the source no longer matters: the reload shrinks what the sources show.
  const [first, setFirst] = useState<{ hash: string; ix: number; market: number; amt: bigint } | null>(null);
  const amt = first?.amt ?? units(text, t), dest = to === "me" ? me.address : addr.trim();
  const limit = lineFor(amt, amt, t.decimals);
  const sources = sendSources(s, amt, limit);
  const src: Source | undefined = sources.find((x) => x.key === key);
  const self = src?.kind === "line" && (src.self === null || src.raise) ? selfCards(src.line, me.keyHash, amt) : null;
  const two = first !== null || src?.kind === "lock" || self !== null;
  // The button always names the action; why it is blocked shows once, under it.
  const label = amt > 0n ? `Send ${t.ticker} ${money(amt, t)}` : "Send";
  const problem = first ? null : amt <= 0n ? "Choose an amount" : to === "other" && !isAddress(addr) ? "Paste the address"
    : !src ? "Choose where it comes from" : src.disabled ? "More than you can use" : null;
  const delta = src?.kind === "line" && src.line.debt > 0n ? (() => {
    const m = s.markets.find((x) => x.ix === src.market)!, term = termOf(src.line.id), rate = Number(m.pool?.rateBpsYear ?? 0n);
    return [schedule(num(src.line.debt, t), rate, term.months).payment, schedule(num(src.line.debt + amt, t), rate, term.months).payment, term.months] as const;
  })() : null;
  const step1 = !src || first ? null : src.kind === "lock"
    ? { label: "Open the line", ix: 0, need: "holder" as const, build: (st: Stocky) => st.openLine({ collateralQty: src.qty, creditLimit: limit, cards: [{ holder: { kind: "key", hash: me.keyHash }, limit }] }),
        summary: `Locks ${formatShort(src.qty, s.markets.find((m) => m.ix === src.market)!.collateral.decimals, 4)} ${src.ticker} and opens a line of ${t.ticker} ${money(limit, t)}.` }
    : src.kind === "line" && self && src.raise ? { label: "Raise the line", ix: self.ix, need: "wallet" as const,
        build: (st: Stocky) => st.manageLine(src.line.out, { cards: self.cards, creditLimit: src.raise! }),
        summary: `Raises your line from ${t.ticker} ${money(src.line.creditLimit, t)} to ${t.ticker} ${money(src.raise, t)}, covered by the collateral you already locked. Nothing is drawn yet.` }
    : src.kind === "line" && self ? { label: "Enable sending from the line", ix: self.ix, need: "wallet" as const, build: (st: Stocky) => st.manageLine(src.line.out, { cards: self.cards }),
        summary: `Lets you send up to ${t.ticker} ${money(self.cards[self.ix]!.limit, t)} from your line. Nothing is drawn yet.` }
    : null;
  const send = (
    <Sign market={first?.market ?? src?.market} label={label} problem={problem ?? (two && !first ? "Sign step 1 first" : null)}
      build={async (st) => {
        if (first) {
          const l = (await st.lines()).find((x) => x.ref.startsWith(`${first.hash}#`));
          if (!l) throw new Error("Step 1 is not on-chain yet: try again in a moment");
          return st.spend(l.utxo.input, first.ix, amt, dest);
        }
        if (src?.kind === "allowance") return st.spend(src.line.out, src.ix, amt, dest);
        if (src?.kind === "line" && src.self !== null) return st.spend(src.line.out, src.self, amt, dest);
        throw new Error("Choose where it comes from");
      }} />
  );
  const name = (x: Source) => (x.kind === "allowance" ? `Allowance on line ${short(x.line.id, 6, 0)}` : x.kind === "line" ? `Your ${x.ticker} line` : `A new ${x.ticker} line`);
  const sub = (x: Source) => x.disabled ?? (x.kind === "allowance" ? `${money(x.available, t)} left this period · the owner pays` : x.kind === "line" ? `${percent(x.rateBps)} a year · ${money(x.available, t)} can be drawn` : `${percent(x.rateBps)} a year · locks ${formatShort(x.qty, 6, 2)} ${x.ticker}`);
  return (
    <Flow title={`You sent ${t.ticker} ${money(amt, t)}`} subtitle={to === "me" ? "To your wallet." : <>To <span className="l-mono">{short(dest, 10, 6)}</span>.</>} next={[{ label: "Back home", href: "/app/user" }]}>
      <h2 className="l-q">How much do you send?</h2>
      <div className="u-s-amount">
        <BigAmount text={text} currency={t.ticker} hint="Sent from a line, not from your balance" />
        <Chips label="Quick amounts" options={CHIPS.map((v) => ({ value: v, label: `${v}` }))} value={Number(text) || undefined} onPick={(v) => setText(String(v))} />
      </div>
      {!first && <div className="u-s-kp"><Keypad value={text} onChange={setText} label={`Amount in ${t.ticker}`} /></div>}
      <div className="l-sech"><h2>To whom?</h2></div>
      <section className="l-sheet lst u-s-opts">
        <OptionCard selected={to === "other"} onSelect={() => { setTo("other"); document.getElementById(id)?.focus(); }} title="Other address" sub="A Cardano preprod address" />
        <OptionCard selected={to === "me"} onSelect={() => setTo("me")} title="My wallet" sub={short(me.address, 10, 6)} />
        {to === "other" && <label className="u-s-addr" htmlFor={id}><span className="l-sr">Their address</span><input id={id} autoComplete="off" spellCheck={false} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Their address: addr_test1…" /></label>}
      </section>
      <div className="l-sech"><h2>From where?</h2></div>
      <section className="l-sheet lst u-s-opts">
        {sources.map((x) => <OptionCard key={x.key} selected={key === x.key} disabled={Boolean(x.disabled) || Boolean(first)} onSelect={() => setKey(x.key)} title={name(x)} sub={sub(x)} />)}
      </section>
      {delta && <p className="l-hint">Your suggested payment goes from {t.ticker} {fmt(delta[0])} to {fmt(delta[1])} over {delta[2]} months.</p>}
      <div className="l-two">
        <Mini icon="assets" label="Your balance" value={`${t.ticker} ${money(me.stable, t)}`} />
        <Mini icon="send" label="Arrives in" value="About 20 s" />
      </div>
      <Tech rows={[["Action", "Spend"], ["From", src ? `${src.ticker} market pool` : "—"], ["To", dest ? short(dest, 10, 6) : "—"], ["Arrives", "In about 20 seconds"]]} />
      <div className="l-pie u-sendfoot">
        {two ? <>
          <p className="l-label">Step 1 of 2</p>
          {step1 && <DoneContext.Provider value={(_, hash) => setFirst({ hash, ix: step1.ix, market: src!.market, amt })}>
            <Sign need={step1.need} market={src!.market} label={step1.label} problem={problem ?? src!.disabled} summary={step1.summary} build={step1.build} />
          </DoneContext.Provider>}
          {first && <p className="l-hint">Step 1 is on-chain.</p>}
          <p className="l-label">Step 2 of 2</p>
          {send}
        </> : send}
      </div>
    </Flow>
  );
}
