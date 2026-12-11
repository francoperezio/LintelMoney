"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

import { suggestions, type CardRef, type Suggestion, type View } from "../../lib/actions";
import { short } from "../../lib/assets";
import { quoteTerms, type Loan, type MarketSettings, type MarketSnapshot, type Token } from "../../lib/market";
import { DAY_MS, maxDebt, quoteForNeed, quoteProblem } from "../../lib/quote";
import { useWallet } from "../../lib/wallet";
import { Actions, amount, day, Health, percent, txUrl, useApp } from "./shell";

// One screen is one chat session, new every time it opens. Above the chat, what
// that actor needs at a glance; in the chat, cards the browser draws from the
// market snapshot. The model only picks which card to open.

const SCREEN: Record<View, { ask: string; lead: string; placeholder: string }> = {
  user: { ask: "What do you want to do with your assets?", lead: "Borrow dollars against your tokenized assets, step by step, in this chat.", placeholder: "Say what you need: borrow 66,000 for six months" },
  provider: { ask: "What do you want to do with your dollars?", lead: "Lend USDrf to the pool and follow what it earns.", placeholder: "Ask about the pool or your position" },
  issuer: { ask: "What do you want to review as the issuer?", lead: "Who may hold STKY-APT and what it is worth.", placeholder: "Ask about the price or the holders" },
  admin: { ask: "What do you want to check in the market?", lead: "Risk settings, every loan and the protocol's activity.", placeholder: "Ask about the loans, the settings or the activity" },
};

// Small pieces the panels and the cards share.

function Stat({ label, value, caption }: { label: string; value: ReactNode; caption?: ReactNode }) {
  return <div className="stat"><span>{label}</span><strong>{value}</strong>{caption && <small>{caption}</small>}</div>;
}
const Stats = ({ children }: { children: ReactNode }) => <div className="stats">{children}</div>;

type Tone = "accent" | "ink" | "soft" | "ok" | "bad";
type Part = { name: string; value: bigint; tone: Tone };

/** A bar of amounts, with an optional limit line. Only scales what the snapshot gives; it computes nothing. */
function Bar({ parts, mark, total, token }: { parts: Part[]; mark?: { name: string; value: bigint }; total?: bigint; token: Token }) {
  const whole = Number(total ?? parts.reduce((sum, part) => sum + part.value, 0n)) || 1;
  const share = (value: bigint) => `${Math.min(100, (Number(value) / whole) * 100)}%`;
  const all = mark ? [...parts, mark] : parts;
  return (
    <figure className="chart" role="img" aria-label={all.map((entry) => `${entry.name}: ${amount(entry.value, token)}`).join(". ")}>
      <div className="track">
        {parts.map((part) => <i key={part.name} className={part.tone} style={{ width: share(part.value) }} />)}
        {mark && <b style={{ left: share(mark.value) }} />}
      </div>
      <figcaption className="legend">
        {parts.map((part) => <span key={part.name}><i className={part.tone} />{part.name} <strong>{amount(part.value, token)}</strong></span>)}
        {mark && <span><b />{mark.name} <strong>{amount(mark.value, token)}</strong></span>}
      </figcaption>
    </figure>
  );
}

/** Dates on a line, placed by time. */
function Timeline({ points }: { points: { name: string; at: number; tone?: "bad" }[] }) {
  const sorted = [...points].sort((a, b) => a.at - b.at);
  const first = sorted[0].at, span = sorted[sorted.length - 1].at - first || 1;
  return (
    <figure className="chart" role="img" aria-label={sorted.map((point) => `${point.name}: ${day(point.at)}`).join(". ")}>
      <div className="line">{sorted.map((point) => <i key={point.name} className={point.tone} style={{ left: `${((point.at - first) / span) * 100}%` }} />)}</div>
      <figcaption className="legend spread">{sorted.map((point) => <span key={point.name} className={point.tone}>{point.name} <strong>{day(point.at)}</strong></span>)}</figcaption>
    </figure>
  );
}

const larger = (a: bigint, b: bigint) => (a > b ? a : b);
const loanName = (loan: Loan) => <>Loan <span className="mono">{short(loan.id, 6, 4)}</span></>;

function LoanChart({ loan, s }: { loan: Loan; s: MarketSnapshot }) {
  return (
    <Bar token={s.tokens.stable} total={larger(loan.collateralValue, loan.debt)} mark={{ name: "Limit", value: loan.limit }}
      parts={[{ name: "Principal", value: loan.principalLeft, tone: loan.state === "healthy" ? "accent" : "bad" }, { name: "Interest", value: loan.interestLeft, tone: "ink" }]} />
  );
}

// What each actor sees above the chat.

function Panel({ view, open }: { view: View; open: (ref: CardRef, said: string) => void }) {
  const { market } = useApp();
  if (market.status === "none") {
    return (
      <section className="card">
        <h3>No market is deployed on preprod</h3>
        <p>This screen reads the pool, the settings and the loans of the market in <code className="mono">deployments/preprod.json</code>. That file has no market yet.</p>
        <p className="hint">To deploy one, with the CIP-113 core and the two tokens on preprod, run from <code className="mono">off-chain/</code>:</p>
        <pre className="mono">{"just issuer-allow <market script hash>\njust market-deploy"}</pre>
        <p className="hint">Both commands arrive with the transaction library.</p>
        <Actions labels={{ user: ["Borrow", "Pay", "Add collateral"], provider: ["Deposit", "Withdraw"], issuer: ["Enable a holder", "Set the price", "Apply"], admin: ["Propose settings", "Call", "Liquidate"] }[view]} />
      </section>
    );
  }
  const s = market.snapshot, t = s.tokens, me = s.wallet;
  if (view === "user") {
    const mine = me ? s.loans.filter((loan) => loan.borrower === me.address) : [];
    const called = mine.find((loan) => loan.state !== "healthy");
    const rate = `${percent(s.settings.current.rateBpsYear)} a year`;
    return (
      <>
        {called && (
          <p className="alert" role="alert">
            <strong>{loanName(called)} was called.</strong> {called.callDeadline ? `Pay or add collateral before ${day(called.callDeadline)}, or it can be liquidated.` : "It can be liquidated."}
          </p>
        )}
        {me ? (
          <Stats>
            <Stat label={t.collateral.ticker} value={amount(me.collateral, t.collateral).split(" ")[0]}
              caption={me.roles.holder ? `Can back up to ${amount(maxDebt(me.collateral, quoteTerms(s)), t.stable)}` : "Not enabled by the issuer yet"} />
            <Stat label={t.stable.ticker} value={amount(me.stable, t.stable).split(" ")[0]} caption={`Can earn ${rate} in the pool`} />
            <Stat label={t.share.ticker} value={amount(me.shares, t.share).split(" ")[0]} caption={`Worth ${amount(me.sharesValue, t.stable)}`} />
            <Stat label="Pool can lend today" value={amount(s.pool.cash, t.stable).split(" ")[0]} caption={t.stable.ticker} />
          </Stats>
        ) : (
          <Stats>
            <Stat label="Pool can lend today" value={amount(s.pool.cash, t.stable).split(" ")[0]} caption={t.stable.ticker} />
            <Stat label="Rate" value={percent(s.settings.current.rateBpsYear)} caption="a year, fixed for the loan" />
            <Stat label="Borrow up to" value={percent(s.settings.current.maxLtvBps)} caption="of your collateral's value" />
            <Stat label={`Price of ${t.collateral.ticker}`} value={amount(s.issuer.current.price, t.stable).split(" ")[0]} caption={`${t.stable.ticker}, valid until ${day(s.issuer.current.priceValidUntil)}`} />
          </Stats>
        )}
        {me && (
          <section className="rows" aria-label="Your loans">
            <h2>Your loans</h2>
            {mine.length === 0 && <p className="hint">No loan yet. Ask for one in the chat below.</p>}
            {mine.map((loan) => (
              <button key={loan.id} className="row" onClick={() => open({ card: "loan", loan: loan.id }, `How is loan ${short(loan.id, 6, 0)} doing?`)}>
                <span className="mono">{short(loan.id, 6, 4)}</span>
                <span className="num">{amount(loan.debt, t.stable)}</span>
                <span className="hint">due {day(loan.due)}</span>
                <Health state={loan.state} />
              </button>
            ))}
          </section>
        )}
      </>
    );
  }
  if (view === "provider") {
    return (
      <Stats>
        <Stat label="Pool cash" value={amount(s.pool.cash, t.stable).split(" ")[0]} caption={t.stable.ticker} />
        <Stat label="Lent out" value={amount(s.pool.outstanding, t.stable).split(" ")[0]} caption={t.stable.ticker} />
        <Stat label="Rate borrowers pay" value={percent(s.settings.current.rateBpsYear)} caption="a year" />
        {me
          ? <Stat label={`Your ${t.share.ticker}`} value={amount(me.shares, t.share).split(" ")[0]} caption={`Worth ${amount(me.sharesValue, t.stable)}`} />
          : <Stat label="Share price" value={amount(s.pool.sharePrice, t.stable).split(" ")[0]} caption={`${t.stable.ticker} per ${t.share.ticker}`} />}
      </Stats>
    );
  }
  if (view === "issuer") {
    const { current, pending } = s.issuer;
    return (
      <Stats>
        <Stat label="Current price" value={amount(current.price, t.stable).split(" ")[0]} caption={`${t.stable.ticker} per ${t.collateral.ticker}`} />
        <Stat label="Valid until" value={day(current.priceValidUntil)} />
        <Stat label="Pending price" value={pending ? amount(pending.price, t.stable).split(" ")[0] : "None"} caption={pending && `Can be applied from ${day(pending.applyAfter)}`} />
        <Stat label="Holders" value={current.holders.length} caption="credentials enabled" />
      </Stats>
    );
  }
  const atRisk = s.loans.filter((loan) => loan.liquidation).length;
  return (
    <Stats>
      <Stat label="Open loans" value={s.loans.length} />
      <Stat label="Lent out" value={amount(s.pool.outstanding, t.stable).split(" ")[0]} caption={t.stable.ticker} />
      <Stat label="Can be called or liquidated" value={atRisk} caption={atRisk ? "See them in the chat" : "Every loan is healthy"} />
      <Stat label="Pending settings" value={s.settings.pending ? "1 change" : "None"} caption={s.settings.pending && `Can be applied from ${day(s.settings.pending.applyAfter)}`} />
    </Stats>
  );
}

// The cards of the thread.

const hours = (ms: number) => `${ms / 3_600_000} hours`;
const days = (ms: number) => `${ms / 86_400_000} days`;
const SETTINGS: [string, (s: MarketSettings) => string][] = [
  ["Most debt against collateral", (s) => percent(s.maxLtvBps)],
  ["Rate a year", (s) => percent(s.rateBpsYear)],
  ["Our share of interest", (s) => percent(s.feeBps)],
  ["Liquidation discount", (s) => percent(s.liquidationDiscountBps)],
  ["Time to cure a call", (s) => hours(s.graceMs)],
  ["Longest loan", (s) => days(s.maxTermMs)],
  ["Liquidators", (s) => s.liquidators.map((key) => short(key, 8, 4)).join(", ")],
];

const TERMS = [30, 90, 180, 365];
// ponytail: product defaults, not protocol rules. The safer margin is preselected; the operator's appetite decides these two numbers.
const MARGINS: [string, number][] = [["Safer", 5000], ["Balanced", 6000]];
type Need = { amount: string; termDays: number; targetBps: number };

function Card({ item, open, need, setNeed }: { item: CardRef; open: (ref: CardRef, said: string) => void; need: Need; setNeed: (need: Need) => void }) {
  const wallet = useWallet();
  const { market } = useApp();
  const Step = ({ n, title }: { n: number; title: string }) => <header className="step"><small>Step {n} of 3</small><h3>{title}</h3></header>;
  const Next = ({ label, to }: { label: string; to: CardRef }) => <div className="actions"><button className="primary" onClick={() => open(to, label)}>{label}</button></div>;

  if (item.card === "assets") {
    return (
      <section className="card">
        <h3>What your wallet holds</h3>
        {wallet.holdings.length === 0 ? <p className="hint">{wallet.status === "connected" ? "Nothing on this network." : "Connect Lace to list what your wallet holds."}</p> : (
          <table>
            <thead><tr><th>Asset</th><th className="num">Amount</th><th>Policy</th></tr></thead>
            <tbody>{wallet.holdings.map((h) => <tr key={h.unit}><td>{h.name}</td><td className="num">{h.display}</td><td className="mono">{h.policyId ? short(h.policyId, 8, 6) : "native"}</td></tr>)}</tbody>
          </table>
        )}
      </section>
    );
  }
  if (market.status === "none") return <p className="card note">No market is deployed on preprod, so there is nothing to show yet.</p>;
  const s = market.snapshot, t = s.tokens, me = s.wallet, terms = quoteTerms(s);
  // Every number below comes from the quote library, for what the user typed and picked.
  const asked = BigInt(need.amount.replace(/\D/g, "") || "0") * 10n ** BigInt(t.stable.decimals);
  const q = quoteForNeed({ amount: asked, termDays: need.termDays, targetLtvBps: BigInt(Math.min(need.targetBps, s.settings.current.maxLtvBps)) }, terms, s.asOf);
  const problem = quoteProblem(q, terms);

  switch (item.card) {
    case "quote":
      return (
        <section className="card">
          <Step n={1} title="What you need" />
          <div className="fields">
            <label>Amount ({t.stable.ticker})<input inputMode="numeric" value={need.amount} onChange={(e) => setNeed({ ...need, amount: e.target.value.replace(/[^\d,]/g, "") })} /></label>
            <div className="pick" role="group" aria-label="Term">
              <span>Term</span>
              <div>{TERMS.filter((d) => BigInt(d) * DAY_MS <= terms.maxTermMs).map((d) => <button key={d} aria-pressed={need.termDays === d} onClick={() => setNeed({ ...need, termDays: d })}>{d} days</button>)}</div>
            </div>
          </div>
          <Bar token={t.stable} parts={[{ name: "You receive", value: q.amount, tone: "accent" }, { name: "Interest", value: q.interest, tone: "ink" }]} />
          <Stats>
            <Stat label="Total to pay back" value={amount(q.debt, t.stable)} caption={`${percent(s.settings.current.rateBpsYear)} a year, fixed`} />
            <Stat label="Due" value={day(q.due)} caption={`${q.termDays} days`} />
            <Stat label="Pool can lend today" value={amount(s.pool.cash, t.stable)} />
          </Stats>
          {q.amount > s.pool.cash && <p className="error">The pool has less cash than this today.</p>}
          {q.amount <= 0n ? <p className="hint">Type an amount to see what it costs.</p> : <Next label="Continue: what do I lock?" to={{ card: "collateral" }} />}
        </section>
      );
    case "collateral":
      return (
        <section className="card">
          <Step n={2} title="Your collateral and margin" />
          <p>The more {t.collateral.ticker} you lock, the further the price has to fall before the loan can be called. It stays yours and comes back when the debt is paid.</p>
          <div className="options" role="group" aria-label="Margin">
            {MARGINS.filter(([, bps]) => bps < s.settings.current.maxLtvBps).concat([["Maximum", s.settings.current.maxLtvBps]]).map(([name, bps]) => {
              const option = quoteForNeed({ amount: q.amount, termDays: need.termDays, targetLtvBps: BigInt(bps) }, terms, s.asOf);
              return (
                <button key={name} className="option" aria-pressed={need.targetBps === bps} onClick={() => setNeed({ ...need, targetBps: bps })}>
                  <strong>{name}</strong>
                  <span>Lock {amount(option.collateralQty, t.collateral)}</span>
                  <small>Can be called below {amount(option.callPrice, t.stable)}</small>
                </button>
              );
            })}
          </div>
          <Bar token={t.stable} total={q.collateralValue} mark={{ name: "Limit", value: q.maxBorrow }} parts={[{ name: "Debt", value: q.debt, tone: "accent" }]} />
          <Stats>
            <Stat label="You lock" value={amount(q.collateralQty, t.collateral)} caption={me ? `You hold ${amount(me.collateral, t.collateral)}` : `Worth ${amount(q.collateralValue, t.stable)}`} />
            <Stat label="Debt against its value" value={percent(q.ltvBps)} caption={`The limit is ${percent(s.settings.current.maxLtvBps)}`} />
            <Stat label="Issuer price" value={amount(s.issuer.current.price, t.stable)} caption={`Valid until ${day(s.issuer.current.priceValidUntil)}`} />
          </Stats>
          {me && me.collateral < q.collateralQty && <p className="error">You hold less {t.collateral.ticker} than this needs. Lower the amount or pick a tighter margin.</p>}
          {me && !me.roles.holder
            ? <><p className="hint">Only wallets the issuer enabled can lock {t.collateral.ticker}.</p><Next label="Get verified first" to={{ card: "verify" }} /></>
            : <Next label="Continue: review" to={{ card: "review" }} />}
        </section>
      );
    case "review":
      return (
        <section className="card">
          <Step n={3} title="Review and sign" />
          <Bar token={t.stable} total={q.collateralValue} mark={{ name: "Limit", value: q.maxBorrow }}
            parts={[{ name: "You receive", value: q.amount, tone: "accent" }, { name: "Interest", value: q.interest, tone: "ink" }]} />
          <Timeline points={[{ name: "Today", at: s.asOf }, { name: "Due", at: q.due }]} />
          <Stats>
            <Stat label="Total to pay back" value={amount(q.debt, t.stable)} caption={`${percent(s.settings.current.rateBpsYear)} a year, fixed`} />
            <Stat label="Due" value={day(q.due)} caption={`${q.termDays} days`} />
            <Stat label="Can be called below" value={amount(q.callPrice, t.stable)} caption={`per ${t.collateral.ticker}, today ${amount(s.issuer.current.price, t.stable)}`} />
          </Stats>
          <p>Signing locks {amount(q.collateralQty, t.collateral)} and sends {amount(q.amount, t.stable)} to your wallet.</p>
          {problem ? <p className="error">{problem}.</p> : <Actions need="holder" labels={["Borrow"]} />}
        </section>
      );
    case "verify":
      return (
        <section className="card">
          <h3>Get verified</h3>
          <p>The issuer decides who may hold {t.collateral.ticker}. On preprod, the demo issuer enables your wallet and sends 100,000 test {t.collateral.ticker}.</p>
          {me && <Stats><Stat label="Your wallet" value={<span className={`tag ${me.roles.holder ? "ok" : "warn"}`}>{me.roles.holder ? "Enabled" : "Not enabled"}</span>} /></Stats>}
          <Actions labels={["Get verified and receive test STKY-APT"]} />
        </section>
      );
    case "loan": {
      const loan = s.loans.find((l) => l.id === item.loan);
      if (!loan) return <p className="card note">That loan is no longer open.</p>;
      return (
        <section className="card">
          <h3>{loanName(loan)} <Health state={loan.state} /></h3>
          {loan.state !== "healthy" && <p>The debt is above the limit for its collateral. Paying a part or adding collateral brings it back under the line.</p>}
          <LoanChart loan={loan} s={s} />
          <Timeline points={[{ name: "Today", at: s.asOf }, ...(loan.callDeadline ? [{ name: "Cure by", at: loan.callDeadline, tone: "bad" as const }] : []), { name: "Due", at: loan.due }]} />
          <Stats>
            <Stat label="Debt" value={amount(loan.debt, t.stable)} caption={`${percent(loan.ltvBps)} of the collateral's value`} />
            <Stat label="Collateral" value={amount(loan.collateralQty, t.collateral)} caption={`Worth ${amount(loan.collateralValue, t.stable)}`} />
            <Stat label="Due" value={day(loan.due)} />
          </Stats>
          <Actions labels={["Pay", "Add collateral"]} />
        </section>
      );
    }
    case "pool":
      return (
        <section className="card">
          <h3>The pool</h3>
          <Bar token={t.stable} parts={[{ name: "Lent out", value: s.pool.outstanding, tone: "accent" }, { name: "Cash", value: s.pool.cash, tone: "soft" }]} />
          <Stats>
            <Stat label="Share price" value={amount(s.pool.sharePrice, t.stable)} caption={`per ${t.share.ticker}`} />
            <Stat label="Rate borrowers pay" value={percent(s.settings.current.rateBpsYear)} caption="a year" />
            <Stat label="Open loans" value={s.loans.length} />
          </Stats>
          <p className="hint">Interest reaches the pool when borrowers pay, and the share price rises with it.</p>
          <Actions labels={["Mint test USDrf", "Deposit", "Withdraw"]} />
        </section>
      );
    case "position":
      return (
        <section className="card">
          <h3>Your position</h3>
          {me ? (
            <Stats>
              <Stat label={t.share.ticker} value={amount(me.shares, t.share).split(" ")[0]} />
              <Stat label="Worth" value={amount(me.sharesValue, t.stable)} />
              <Stat label="In your wallet" value={amount(me.stable, t.stable)} caption="Not lent yet" />
            </Stats>
          ) : <p className="hint">Connect Lace to see your {t.share.ticker} and what it is worth.</p>}
          <Actions labels={["Deposit", "Withdraw"]} />
        </section>
      );
    case "price": {
      const { current, pending } = s.issuer;
      return (
        <section className="card">
          <h3>Price of {t.collateral.ticker}</h3>
          <Stats>
            <Stat label="Current" value={amount(current.price, t.stable)} caption={`Set on ${day(current.setAt)}`} />
            <Stat label="Pending" value={pending ? amount(pending.price, t.stable) : "None"} caption={pending && `Proposed on ${day(pending.setAt)}`} />
          </Stats>
          <Timeline points={[{ name: "Set", at: current.setAt }, ...(pending ? [{ name: "Pending applies from", at: pending.applyAfter }] : []), { name: "Valid until", at: current.priceValidUntil }]} />
          <dl className="facts">
            <div><dt>Valuation hash</dt><dd className="mono wrap">{current.valuationRef}</dd></div>
            {pending && <div><dt>Pending valuation hash</dt><dd className="mono wrap">{pending.valuationRef}</dd></div>}
          </dl>
          <Actions need="issuer" labels={["Set the price", "Apply"]} />
        </section>
      );
    }
    case "holders":
      return (
        <section className="card">
          <h3>Holders</h3>
          <p className="hint">Credentials that may own {t.collateral.ticker}: wallets after KYC, and scripts such as the market.</p>
          <ul className="list">{s.issuer.current.holders.map((holder) => <li key={holder} className="mono" title={holder}>{short(holder, 16, 8)}</li>)}</ul>
          <Actions need="issuer" labels={["Enable a holder"]} />
        </section>
      );
    case "settings": {
      const { current, pending } = s.settings;
      return (
        <section className="card">
          <h3>Market settings</h3>
          <div className="scroll">
            <table>
              <thead><tr><th>Setting</th><th>Current</th><th>Pending</th></tr></thead>
              <tbody>{SETTINGS.map(([label, show]) => <tr key={label}><td>{label}</td><td className="mono">{show(current)}</td><td className="mono">{pending && show(pending) !== show(current) ? show(pending) : "–"}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="hint">{pending ? `A change is waiting and can be applied from ${day(pending.applyAfter)}.` : "No change is waiting."}</p>
          <Actions need="operator" labels={["Propose settings", "Apply settings"]} />
        </section>
      );
    }
    case "loans":
      return (
        <section className="card">
          <h3>Every loan</h3>
          {s.loans.length === 0 && <p className="hint">No open loan.</p>}
          {s.loans.map((loan) => (
            <div className="sub" key={loan.id}>
              <h4>{loanName(loan)} <Health state={loan.state} /> <span className="hint mono" title={loan.borrower}>{short(loan.borrower, 10, 4)}</span></h4>
              <LoanChart loan={loan} s={s} />
            </div>
          ))}
        </section>
      );
    case "risk": {
      const risky = s.loans.filter((loan) => loan.liquidation);
      if (risky.length === 0) return <p className="card note">Every loan is healthy. Nothing can be called or liquidated.</p>;
      return (
        <section className="card">
          <h3>Can be called or liquidated</h3>
          {risky.map((loan) => loan.liquidation && (
            <div className="sub" key={loan.id}>
              <h4>{loanName(loan)} <Health state={loan.state} /></h4>
              <Bar token={t.stable} parts={[{ name: "Goes to the pool", value: loan.liquidation.toPool, tone: "accent" }, { name: "Back to the borrower", value: loan.liquidation.surplus, tone: "soft" }]} />
              <Stats>
                <Stat label="The buyer pays" value={amount(loan.liquidation.pays, t.stable)} />
                <Stat label="The buyer receives" value={amount(loan.liquidation.receives, t.collateral)} />
                {loan.callDeadline && <Stat label="Borrower can cure until" value={day(loan.callDeadline)} />}
              </Stats>
              {loan.state === "callable" ? <Actions need="operator" labels={["Call"]} /> : <Actions need="liquidator" labels={["Liquidate"]} />}
            </div>
          ))}
        </section>
      );
    }
    case "activity":
      return (
        <section className="card">
          <h3>Activity</h3>
          {s.activity.length === 0 ? <p className="hint">No transaction yet.</p> : (
            <div className="scroll">
              <table>
                <thead><tr><th>When</th><th>Action</th><th>Detail</th><th>Transaction</th></tr></thead>
                <tbody>
                  {s.activity.map((entry) => (
                    <tr key={entry.txHash}>
                      <td>{day(entry.at)}</td><td>{entry.action}</td><td>{entry.detail}</td>
                      <td><a className="mono" href={txUrl(entry.txHash)} target="_blank" rel="noreferrer">{short(entry.txHash, 6, 4)}</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      );
  }
}

// The session: panel, thread, suggestions and composer.

type Item =
  | { id: number; role: "user" | "agent"; kind: "text" | "note"; text: string }
  | { id: number; role: "agent"; kind: "card"; ref: CardRef };
type NewItem = Item extends infer T ? (T extends Item ? Omit<T, "id"> : never) : never;

export function Session({ view }: { view: View }) {
  const wallet = useWallet();
  const { market, connected, networkId } = useApp();
  const [items, setItems] = useState<Item[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [need, setNeed] = useState<Need>({ amount: "20,000", termDays: 90, targetBps: MARGINS[0][1] });
  const [chatOn, setChatOn] = useState<boolean | null>(null);
  const nextId = useRef(1);
  const end = useRef<HTMLDivElement>(null);

  const snapshot = market.status === "live" ? market.snapshot : null;
  const me = snapshot?.wallet ?? null;
  const mine = snapshot && me ? snapshot.loans.filter((loan) => loan.borrower === me.address) : [];
  const list = suggestions({
    view, installed: wallet.installed, connected, networkId, market: snapshot !== null,
    holder: Boolean(me?.roles.holder), hasCollateral: Boolean(me && me.collateral > 0n), hasShares: Boolean(me && me.shares > 0n),
    loans: mine.map(({ id, state }) => ({ id, state })),
  });

  useEffect(() => {
    fetch("/api/chat").then((r) => r.json()).then((d: { on: boolean }) => setChatOn(d.on)).catch(() => setChatOn(false));
  }, []);
  useEffect(() => { if (items.length > 0 || busy) end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [items, busy]);

  const add = (...fresh: NewItem[]) => setItems((old) => [...old, ...fresh.map((item) => ({ ...item, id: nextId.current++ }) as Item)]);
  const open = (ref: CardRef, said: string) => add({ role: "user", kind: "text", text: said }, { role: "agent", kind: "card", ref });

  async function send(text: string) {
    const said = text.trim();
    if (!said || busy) return;
    setDraft("");
    add({ role: "user", kind: "text", text: said });
    if (!connected) return add({ role: "agent", kind: "note", text: "Connect Lace first so I can read your assets. The suggestions work without it." });
    setBusy(true);
    try {
      const history = items
        .flatMap((i) => (i.kind === "text" ? [{ role: i.role === "user" ? "user" : "assistant", content: i.text }] : []))
        .concat({ role: "user", content: said });
      // The balances the model may quote: the market's view of the wallet when there is one, else what Lace reports.
      const holdings = snapshot && me
        ? ([[snapshot.tokens.collateral, me.collateral], [snapshot.tokens.stable, me.stable], [snapshot.tokens.share, me.shares]] as const)
          .map(([token, quantity]) => ({ unit: token.ticker, name: token.ticker, display: amount(quantity, token).split(" ")[0] }))
        : wallet.holdings.map(({ unit, name, display }) => ({ unit, name, display }));
      const response = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: history, snapshot: { address: me?.address ?? wallet.address, networkId, holdings } }) });
      if (!response.ok) {
        const { reason } = (await response.json().catch(() => ({}))) as { reason?: string };
        return add({ role: "agent", kind: "note", text: reason === "rate_limited" ? "Too many requests. Try again in a moment." : "The chat could not answer. Use the suggestions below." });
      }
      const { text: reply, tool } = (await response.json()) as { text: string; tool: { name: string; input: Record<string, string> } | null };
      if (reply) add({ role: "agent", kind: "text", text: reply });
      // The model names an intent; the browser opens the card and fills it from the snapshot.
      const ref: CardRef | null =
        tool?.name === "show_assets" || tool?.name === "show_asset" ? { card: "assets" }
        : tool?.name !== "propose_action" ? null
        : tool.input.kind === "borrow" ? { card: "quote" }
        : tool.input.kind === "lend" ? { card: "pool" }
        : tool.input.kind === "faucet" ? { card: "verify" }
        : tool.input.kind === "repay" && mine[0] ? { card: "loan", loan: mine[0].id }
        : null;
      // The amount the user stated fills the form; what it costs is computed by the quote library.
      if (tool?.name === "propose_action" && tool.input.kind === "borrow" && /\d/.test(tool.input.amount ?? "")) setNeed({ ...need, amount: tool.input.amount.replace(/\D/g, "") });
      if (ref) add({ role: "agent", kind: "card", ref });
      else if (tool?.name === "propose_action") add({ role: "agent", kind: "note", text: "This wallet has no open loan to repay." });
    } catch {
      add({ role: "agent", kind: "note", text: "The chat could not answer. Use the suggestions below." });
    } finally {
      setBusy(false);
    }
  }

  function pick(suggestion: Suggestion) {
    if (suggestion.kind === "connect") return void wallet.connect();
    if (suggestion.kind === "notice") return add({ role: "agent", kind: "note", text: "LintelMoney runs on Cardano preprod. In Lace, open Settings, Network, and choose Preprod, then reconnect." });
    if (suggestion.kind === "card") open(suggestion.ref, suggestion.label);
  }

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(draft); }
  };
  const onSubmit = (event: FormEvent) => { event.preventDefault(); void send(draft); };
  const fresh = items.length === 0;

  return (
    <div className={fresh ? "thread start" : "thread"}>
      <section className="panel" aria-label="At a glance"><Panel view={view} open={open} /></section>
      {fresh && <header className="greeting"><h1>{SCREEN[view].ask}</h1><p className="hint">{SCREEN[view].lead}</p></header>}
      {items.map((item) => (
        <div key={item.id} className={`msg ${item.role}`}>
          {item.kind === "text" && (item.role === "user" ? <p className="bubble">{item.text}</p> : <p>{item.text}</p>)}
          {item.kind === "note" && <p className="card note">{item.text}</p>}
          {item.kind === "card" && <Card item={item.ref} open={open} need={need} setNeed={setNeed} />}
        </div>
      ))}
      {busy && <p className="thinking" role="status"><i /><i /><i /><span className="shimmer">Reading the market</span></p>}
      <div className="foot">
        <ul className="chips" aria-label="Suggestions">
          {list.map((suggestion) => (
            <li key={suggestion.id}>
              {suggestion.kind !== "link" ? <button className="chip" onClick={() => pick(suggestion)} disabled={busy || wallet.status === "connecting"}>{suggestion.label}</button>
                : suggestion.href.startsWith("http") ? <a className="chip" href={suggestion.href} target="_blank" rel="noreferrer">{suggestion.label}</a>
                : <Link className="chip" href={suggestion.href}>{suggestion.label}</Link>}
            </li>
          ))}
          {!fresh && <li><button className="chip quiet" onClick={() => setItems([])}>New session</button></li>}
        </ul>
        {chatOn === false
          ? <p className="chat-off">Chat is off. Set ANTHROPIC_API_KEY to turn it on. The suggestions work without it.</p>
          : (
            <form className="composer" onSubmit={onSubmit}>
              <label className="sr" htmlFor="note">Message</label>
              <textarea id="note" rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} placeholder={SCREEN[view].placeholder} />
              <button className="send" aria-label="Send" disabled={busy || !draft.trim()}>↑</button>
            </form>
          )}
      </div>
      <div ref={end} />
    </div>
  );
}
