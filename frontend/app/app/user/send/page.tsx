"use client";

import { useId, useState } from "react";

import { formatShort, short } from "../../../../lib/assets";
import { schedule } from "../../../../lib/installments";
import type { MarketSnapshot, Stocky } from "../../../../lib/market";
import { t as tr } from "../../../../lib/i18n";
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
      <Top back="/app/user" title={tr("Send")} />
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
  const label = amt > 0n ? tr("Send {ticker} {amount}", { ticker: t.ticker, amount: money(amt, t) }) : tr("Send");
  const problem = first ? null : amt <= 0n ? tr("Choose an amount") : to === "other" && !isAddress(addr) ? tr("Paste the address")
    : !src ? tr("Choose where it comes from") : src.disabled ? tr("More than you can use") : null;
  const delta = src?.kind === "line" && src.line.debt > 0n ? (() => {
    const m = s.markets.find((x) => x.ix === src.market)!, term = termOf(src.line.id), rate = Number(m.pool?.rateBpsYear ?? 0n);
    return [schedule(num(src.line.debt, t), rate, term.months).payment, schedule(num(src.line.debt + amt, t), rate, term.months).payment, term.months] as const;
  })() : null;
  const step1 = !src || first ? null : src.kind === "lock"
    ? { label: tr("Open the line"), ix: 0, need: "holder" as const, build: (st: Stocky) => st.openLine({ collateralQty: src.qty, creditLimit: limit, cards: [{ holder: { kind: "key", hash: me.keyHash }, limit }] }),
        summary: tr("Locks {qty} {ticker} and opens a line of {stable} {limit}.", { qty: formatShort(src.qty, s.markets.find((m) => m.ix === src.market)!.collateral.decimals, 4), ticker: src.ticker, stable: t.ticker, limit: money(limit, t) }) }
    : src.kind === "line" && self && src.raise ? { label: tr("Raise the line"), ix: self.ix, need: "wallet" as const,
        build: (st: Stocky) => st.manageLine(src.line.out, { cards: self.cards, creditLimit: src.raise! }),
        summary: tr("Raises your line from {ticker} {from} to {ticker} {to}, covered by the collateral you already locked. Nothing is drawn yet.", { ticker: t.ticker, from: money(src.line.creditLimit, t), to: money(src.raise, t) }) }
    : src.kind === "line" && self ? { label: tr("Enable sending from the line"), ix: self.ix, need: "wallet" as const, build: (st: Stocky) => st.manageLine(src.line.out, { cards: self.cards }),
        summary: tr("Lets you send up to {ticker} {amount} from your line. Nothing is drawn yet.", { ticker: t.ticker, amount: money(self.cards[self.ix]!.limit, t) }) }
    : null;
  const send = (
    <Sign market={first?.market ?? src?.market} label={label} problem={problem ?? (two && !first ? tr("Sign step 1 first") : null)}
      build={async (st) => {
        if (first) {
          const l = (await st.lines()).find((x) => x.ref.startsWith(`${first.hash}#`));
          if (!l) throw new Error(tr("Step 1 is not on-chain yet: try again in a moment"));
          return st.spend(l.utxo.input, first.ix, amt, dest);
        }
        if (src?.kind === "allowance") return st.spend(src.line.out, src.ix, amt, dest);
        if (src?.kind === "line" && src.self !== null) return st.spend(src.line.out, src.self, amt, dest);
        throw new Error(tr("Choose where it comes from"));
      }} />
  );
  const name = (x: Source) => (x.kind === "allowance" ? tr("Allowance on line {id}", { id: short(x.line.id, 6, 0) }) : x.kind === "line" ? tr("Your {ticker} line", { ticker: x.ticker }) : tr("A new {ticker} line", { ticker: x.ticker }));
  const sub = (x: Source) => x.disabled ?? (x.kind === "allowance" ? tr("{amount} left this period · the owner pays", { amount: money(x.available, t) }) : x.kind === "line" ? tr("{rate} a year · {amount} can be drawn", { rate: percent(x.rateBps), amount: money(x.available, t) }) : tr("{rate} a year · locks {qty} {ticker}", { rate: percent(x.rateBps), qty: formatShort(x.qty, 6, 2), ticker: x.ticker }));
  return (
    <Flow title={tr("You sent {ticker} {amount}", { ticker: t.ticker, amount: money(amt, t) })} subtitle={to === "me" ? tr("To your wallet.") : <>{tr("To")} <span className="l-mono">{short(dest, 10, 6)}</span>.</>} next={[{ label: tr("Back home"), href: "/app/user" }]}>
      <h2 className="l-q">{tr("How much do you send?")}</h2>
      <div className="u-s-amount">
        <BigAmount text={text} currency={t.ticker} hint={tr("Sent from a line, not from your balance")} />
        <Chips label={tr("Quick amounts")} options={CHIPS.map((v) => ({ value: v, label: `${v}` }))} value={Number(text) || undefined} onPick={(v) => setText(String(v))} />
      </div>
      {!first && <div className="u-s-kp"><Keypad value={text} onChange={setText} label={tr("Amount in {ticker}", { ticker: t.ticker })} /></div>}
      <div className="l-sech"><h2>{tr("To whom?")}</h2></div>
      <section className="l-sheet lst u-s-opts">
        <OptionCard selected={to === "other"} onSelect={() => { setTo("other"); document.getElementById(id)?.focus(); }} title={tr("Other address")} sub={tr("A Cardano preprod address")} />
        <OptionCard selected={to === "me"} onSelect={() => setTo("me")} title={tr("My wallet")} sub={short(me.address, 10, 6)} />
        {to === "other" && <label className="u-s-addr" htmlFor={id}><span className="l-sr">{tr("Their address")}</span><input id={id} autoComplete="off" spellCheck={false} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder={tr("Their address: addr_test1…")} /></label>}
      </section>
      <div className="l-sech"><h2>{tr("From where?")}</h2></div>
      <section className="l-sheet lst u-s-opts">
        {sources.map((x) => <OptionCard key={x.key} selected={key === x.key} disabled={Boolean(x.disabled) || Boolean(first)} onSelect={() => setKey(x.key)} title={name(x)} sub={sub(x)} />)}
      </section>
      {delta && <p className="l-hint">{tr("Your suggested payment goes from {ticker} {from} to {to} over {months} months.", { ticker: t.ticker, from: fmt(delta[0]), to: fmt(delta[1]), months: delta[2] })}</p>}
      <div className="l-two">
        <Mini icon="assets" label={tr("Your balance")} value={`${t.ticker} ${money(me.stable, t)}`} />
        <Mini icon="send" label={tr("Arrives in")} value={tr("About 20 s")} />
      </div>
      <Tech rows={[[tr("Action"), "Spend"], [tr("From"), src ? tr("{ticker} market pool", { ticker: src.ticker }) : "—"], [tr("To"), dest ? short(dest, 10, 6) : "—"], [tr("Arrives"), tr("In about 20 seconds")]]} />
      <div className="l-pie u-sendfoot">
        {two ? <>
          <p className="l-label">{tr("Step {n} of {of}", { n: 1, of: 2 })}</p>
          {step1 && <DoneContext.Provider value={(_, hash) => setFirst({ hash, ix: step1.ix, market: src!.market, amt })}>
            <Sign need={step1.need} market={src!.market} label={step1.label} problem={problem ?? src!.disabled} summary={step1.summary} build={step1.build} />
          </DoneContext.Provider>}
          {first && <p className="l-hint">{tr("Step 1 is on-chain.")}</p>}
          <p className="l-label">{tr("Step {n} of {of}", { n: 2, of: 2 })}</p>
          {send}
        </> : send}
      </div>
    </Flow>
  );
}
