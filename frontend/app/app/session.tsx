"use client";

import Link from "next/link";
import { useContext, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

import { suggestions, type CardRef, type Suggestion, type View } from "../../lib/actions";
import { formatUnits, parseUnits, short } from "../../lib/assets";
import { quoteTerms, type Loan, type MarketSettings, type MarketSnapshot, type Pool, type Token } from "../../lib/market";
import { DAY_MS, fee, maxDebt, quoteForNeed, quoteProblem, splitPayment } from "../../lib/quote";
import { useWallet } from "../../lib/wallet";
import { amount, day, DoneContext, Dots, Health, percent, Sign, TxLink, useApp } from "./shell";

// One screen is one chat session, new every time it opens. Above the chat, what
// that actor needs at a glance; in the chat, cards the browser draws from the
// market snapshot. The model only picks which card to open.

const SCREEN: Record<View, { ask: string; lead: string; placeholder: string }> = {
  user: { ask: "What do you want to do with your assets?", lead: "Borrow dollars against your tokenized assets, step by step, in this chat.", placeholder: "Say what you need: borrow 66,000 for six months" },
  provider: { ask: "What do you want to do with your dollars?", lead: "Open your own pool of USDrf, set its rate and term, and follow what it earns.", placeholder: "Open a pool of 50,000 at 12% for 180 days" },
  issuer: { ask: "What do you want to review as the issuer?", lead: "Who may hold LTL and what it is worth.", placeholder: "Ask about the price or the holders" },
  admin: { ask: "What do you want to check in the market?", lead: "Risk settings, every loan and the protocol's activity.", placeholder: "Which loans can be liquidated?" },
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
const poolName = (pool: Pool) => <>Pool <span className="mono">{short(pool.id, 6, 4)}</span></>;
const whole = (q: bigint, t: Token) => amount(q, t).split(" ")[0];
const days = (ms: bigint) => `${ms / DAY_MS} days`;
const units = (text: string, t: Token) => parseUnits(text, t.decimals) ?? 0n;

function LoanChart({ loan, s }: { loan: Loan; s: MarketSnapshot }) {
  return (
    <Bar token={s.tokens.stable} total={larger(loan.collateralValue, loan.debt)} mark={{ name: "Limit", value: loan.limit }}
      parts={[{ name: "Principal", value: loan.principalLeft, tone: loan.state === "healthy" ? "accent" : "bad" }, { name: "Interest", value: loan.interestLeft, tone: "ink" }]} />
  );
}

/** A text field bound to one key of a form's state. */
function Field({ label, value, set, mode = "decimal" }: { label: string; value: string; set: (v: string) => void; mode?: "decimal" | "numeric" | "text" }) {
  return <label>{label}<input inputMode={mode} value={value} onChange={(e) => set(e.target.value)} /></label>;
}
function useForm(init: Record<string, string>) {
  const [form, setForm] = useState(init);
  return [form, (key: string) => (v: string) => setForm((f) => ({ ...f, [key]: v })), setForm] as const;
}

function Rows<T>({ title, items, empty, row }: { title: string; items: T[]; empty: string; row: (item: T) => ReactNode }) {
  return <section className="rows" aria-label={title}><h2>{title}</h2>{items.length === 0 && <p className="hint">{empty}</p>}{items.map(row)}</section>;
}

// What each actor sees above the chat.

function Panel({ view, open }: { view: View; open: (ref: CardRef, said: string) => void }) {
  const { market } = useApp();
  if (market.status === "none") {
    return (
      <section className="card">
        <h3>No market is deployed on preprod</h3>
        <p>This screen reads the pools, the settings and the loans of the market in <code className="mono">deployments/preprod.json</code>. That file has no market yet. From <code className="mono">off-chain/</code>:</p>
        <pre className="mono">{"npm start -- issuer-allow script:<market script hash>\nnpm start -- market-deploy"}</pre>
      </section>
    );
  }
  if (market.status === "error") return <p className="alert" role="alert"><strong>The market could not be read.</strong> {market.reason}</p>;
  const s = market.snapshot, t = s.tokens, me = s.wallet;
  const openPool = (pool: Pool) => (
    <button key={pool.id} className="row" onClick={() => open({ card: "pool", id: pool.id }, `Show pool ${short(pool.id, 6, 0)}`)}>
      <span className="mono">{short(pool.id, 6, 4)}</span>
      <span className="num">{amount(pool.cash, t.stable)}</span>
      <span className="hint">{percent(pool.rateBpsYear)} a year, up to {days(pool.maxTermMs)}</span>
      {pool.mine ? <span className="tag ok">Yours</span> : <span />}
    </button>
  );
  const openLoan = (loan: Loan) => (
    <button key={loan.id} className="row" onClick={() => open({ card: "loan", id: loan.id }, `How is loan ${short(loan.id, 6, 0)} doing?`)}>
      <span className="mono">{short(loan.id, 6, 4)}</span>
      <span className="num">{amount(loan.debt, t.stable)}</span>
      <span className="hint">due {day(loan.due)}</span>
      <Health state={loan.state} />
    </button>
  );
  const biggest = s.pools.reduce((m, p) => (p.cash > m ? p.cash : m), 0n);
  if (view === "user") {
    const mine = me ? s.loans.filter((loan) => loan.borrowerKey === me.keyHash) : [];
    const called = mine.find((loan) => loan.state === "called" || loan.state === "liquidatable");
    return (
      <>
        {called && (
          <p className="alert" role="alert">
            <strong>{loanName(called)} was called.</strong> {called.state === "called" && called.callDeadline ? `Pay or add collateral before ${day(called.callDeadline)}, or it can be liquidated.` : "It can be liquidated."}
          </p>
        )}
        <Stats>
          {me && <Stat label={t.collateral.ticker} value={whole(me.collateral, t.collateral)} caption={me.roles.holder ? `Can back up to ${amount(maxDebt(me.collateral, quoteTerms(s)), t.stable)}` : "Not enabled by the issuer yet"} />}
          {me && <Stat label={t.stable.ticker} value={whole(me.stable, t.stable)} caption="In your wallet" />}
          <Stat label="Largest pool" value={whole(biggest, t.stable)} caption={`${t.stable.ticker} to lend, ${s.pools.length} pool(s)`} />
          {!me && <Stat label="Borrow up to" value={percent(s.settings.current.maxLtvBps)} caption="of your collateral's value" />}
          <Stat label={`Price of ${t.collateral.ticker}`} value={whole(s.issuer.current.price, t.stable)} caption={`${t.stable.ticker}, valid until ${day(s.issuer.current.priceValidUntil)}`} />
        </Stats>
        {me && <Rows title="Your loans" items={mine} empty="No loan yet. Ask for one in the chat below." row={openLoan} />}
      </>
    );
  }
  if (view === "provider") {
    const mine = s.pools.filter((p) => p.mine);
    const funded = s.loans.filter((loan) => mine.some((p) => p.repayTo === loan.lender));
    return (
      <>
        <Stats>
          <Stat label={`Your ${t.stable.ticker}`} value={me ? whole(me.stable, t.stable) : "—"} caption={me ? "In your wallet, ready to lend" : "Connect Lace on Preprod to see it"} />
          <Stat label="Pools" value={s.pools.length} caption={`${mine.length} yours`} />
          <Stat label="Largest pool" value={whole(biggest, t.stable)} caption={t.stable.ticker} />
          <Stat label="Open loans" value={s.loans.length} />
        </Stats>
        <Rows title="Every pool" items={s.pools} empty="No pool yet. Open the first one." row={openPool} />
        {me && <Rows title="Loans your pools funded" items={funded} empty="None yet." row={openLoan} />}
      </>
    );
  }
  if (view === "issuer") {
    const { current, pending } = s.issuer;
    return (
      <Stats>
        <Stat label="Current price" value={whole(current.price, t.stable)} caption={`${t.stable.ticker} per ${t.collateral.ticker}`} />
        <Stat label="Valid until" value={day(current.priceValidUntil)} />
        <Stat label="Pending change" value={pending ? whole(pending.price, t.stable) : "None"} caption={pending && `Can be applied from ${day(pending.applyAfter)}`} />
        <Stat label="Holders" value={current.holders.length} caption="credentials enabled" />
      </Stats>
    );
  }
  const atRisk = s.loans.filter((loan) => loan.state !== "healthy");
  return (
    <>
      <Stats>
        <Stat label="Open loans" value={s.loans.length} />
        <Stat label="Pools" value={s.pools.length} />
        <Stat label="Can be called or liquidated" value={atRisk.length} caption={atRisk.length ? "See them in the chat" : "Every loan is healthy"} />
        <Stat label="Pending settings" value={s.settings.pending ? "1 change" : "None"} caption={s.settings.pending && `Can be applied from ${day(s.settings.pending.applyAfter)}`} />
      </Stats>
      <Rows title="Every loan" items={s.loans} empty="No open loan." row={openLoan} />
    </>
  );
}

// The cards of the thread.

const SETTINGS: [string, (s: MarketSettings) => string][] = [
  ["Most debt against collateral", (s) => percent(s.maxLtvBps)],
  ["Our share of interest", (s) => percent(s.feeBps)],
  ["Liquidation discount", (s) => percent(s.liquidationDiscountBps)],
  ["Time to cure a call", (s) => `${s.graceMs / 3_600_000n} hours`],
  ["Longest loan", (s) => days(s.maxTermMs)],
  ["Liquidators", (s) => s.liquidators.map((key) => short(key, 8, 4)).join(", ")],
];

const TERMS = [30, 90, 180, 365];
// ponytail: product defaults, not protocol rules. The safer margin is preselected; the operator's appetite decides these two numbers.
const MARGINS: [string, number][] = [["Safer", 5000], ["Balanced", 6000]];
export type Need = { pool: string; amount: string; termDays: number; targetBps: number };

/** Get verified: the demo issuer enables the key and mints test LTL, signed on the server. */
function Verify({ s }: { s: MarketSnapshot }) {
  const app = useApp();
  const done = useContext(DoneContext);
  const [state, setState] = useState<{ busy?: boolean; error?: string; cli?: boolean; txs?: Record<string, string> }>({});
  const me = s.wallet;
  const blocked = app.block("wallet");
  const t = s.tokens.collateral;
  async function go() {
    setState({ busy: true });
    const r = await fetch("/api/issuer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ keyHash: me?.keyHash }) }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { reason?: string; txs?: Record<string, string> };
    if (r?.ok) { setState({ txs: body.txs }); app.reload(); const last = Object.values(body.txs ?? {}).at(-1); if (last) done("Get verified", last); }
    else setState({ error: body?.reason ?? "The issuer did not answer", cli: r?.status === 503 && /ISSUER_MNEMONIC/.test(body?.reason ?? ""), txs: body?.txs });
  }
  return (
    <section className="card">
      <h3>Get verified</h3>
      <p>The issuer decides who may hold {t.ticker}. On preprod the demo issuer enables your key and sends 100,000 test {t.ticker} to it, in three transactions it signs itself. It takes about three minutes.</p>
      {me && <Stats><Stat label="Your wallet" value={<span className={`tag ${me.roles.holder ? "ok" : "warn"}`}>{me.roles.holder ? "Enabled" : "Not enabled"}</span>} /><Stat label={t.ticker} value={whole(me.collateral, t)} /></Stats>}
      {blocked?.hide ? <p className="hint">{blocked.reason}</p> : (
        <div className="actions">
          <button className="primary" disabled={Boolean(blocked) || state.busy} onClick={() => void go()}>Get verified and receive test {t.ticker}</button>
          {state.busy && <span className="hint" role="status">The issuer is signing: propose, wait the delay, apply, mint<Dots /></span>}
        </div>
      )}
      {state.txs && Object.entries(state.txs).map(([label, hash]) => <p key={label} className="hint">{label}: <TxLink hash={hash} /></p>)}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.cli && me && <pre className="mono">{`cd off-chain\nnpm start -- issuer-allow key:${me.keyHash}\nnpm start -- issuer-apply\nnpm start -- token-mint key:${me.keyHash} 100000`}</pre>}
    </section>
  );
}

function LoanCard({ loan, s, fill }: { loan: Loan; s: MarketSnapshot; fill?: Record<string, string> }) {
  const t = s.tokens, me = s.wallet;
  const [form, set] = useForm({ pay: fill?.amount ?? "", qty: fill?.qty ?? "" });
  const pay = units(form.pay, t.stable), qty = units(form.qty, t.collateral);
  const [ip, pp] = splitPayment(pay, loan.interestLeft);
  const more = loan.collateralQty + qty;
  return (
    <section className="card">
      <h3>{loanName(loan)} <Health state={loan.state} /></h3>
      {loan.state !== "healthy" && <p>The debt is above the limit for its collateral. Paying a part or adding collateral brings it back under the line.</p>}
      <LoanChart loan={loan} s={s} />
      <Timeline points={[{ name: "Today", at: s.asOf }, ...(loan.callDeadline ? [{ name: "Cure by", at: loan.callDeadline, tone: "bad" as const }] : []), { name: "Due", at: loan.due }]} />
      <Stats>
        <Stat label="Debt" value={amount(loan.debt, t.stable)} caption={`Limit ${amount(loan.limit, t.stable)}`} />
        <Stat label="Collateral" value={amount(loan.collateralQty, t.collateral)} caption={`Worth ${amount(loan.collateralValue, t.stable)}`} />
        <Stat label="Due" value={day(loan.due)} />
      </Stats>
      <div className="sub">
        <h4>Pay</h4>
        <div className="fields"><Field label={`Amount (${t.stable.ticker})`} value={form.pay} set={set("pay")} /></div>
        <div className="actions"><button onClick={() => set("pay")(formatUnits(loan.debt, t.stable.decimals))}>Pay all</button></div>
        <Sign label={pay === loan.debt ? "Pay all and close the loan" : "Pay"} problem={pay <= 0n ? "Type an amount" : pay > loan.debt ? "That is more than the debt" : null}
          summary={pay > 0n && pay <= loan.debt && <>Sends {amount(pay, t.stable)}: {amount(ip, t.stable)} of interest ({amount(fee(ip, loan.feeBps), t.stable)} of it to the protocol) and {amount(pp, t.stable)} of principal, to the lender. {pay === loan.debt ? `The ${amount(loan.collateralQty, t.collateral)} return to the borrower.` : `Debt left ${amount(loan.debt - pay, t.stable)}.`}</>}
          build={(st) => st.pay(loan.out, pay)} />
      </div>
      {me?.keyHash === loan.borrowerKey && (
        <div className="sub">
          <h4>Add collateral</h4>
          <div className="fields"><Field label={`Quantity (${t.collateral.ticker})`} value={form.qty} set={set("qty")} /></div>
          <Sign need="holder" label="Add collateral" problem={qty <= 0n ? "Type a quantity" : qty > me.collateral ? `You hold ${amount(me.collateral, t.collateral)}` : null}
            summary={qty > 0n && <>Locks {amount(qty, t.collateral)} more. The loan then backs up to {amount(maxDebt(more, quoteTerms(s)), t.stable)} of debt.</>}
            build={(st) => st.addCollateral(loan.out, qty)} />
        </div>
      )}
    </section>
  );
}

function PoolCard({ pool, s, fill, borrow }: { pool: Pool; s: MarketSnapshot; fill?: Record<string, string>; borrow: () => void }) {
  const t = s.tokens.stable;
  const [form, set] = useForm({ amount: fill?.amount ?? formatUnits(pool.cash, t.decimals).replace(/,/g, ""), rate: formatUnits(pool.rateBpsYear, 2), days: String(pool.maxTermMs / DAY_MS) });
  const target = units(form.amount, t), rate = parseUnits(form.rate, 2) ?? 0n, term = BigInt(Number(form.days) || 0) * DAY_MS;
  const funded = s.loans.filter((loan) => loan.lender === pool.repayTo);
  return (
    <section className="card">
      <h3>{poolName(pool)} {pool.mine && <span className="tag ok">Yours</span>}</h3>
      <Stats>
        <Stat label="Cash" value={amount(pool.cash, t)} />
        <Stat label="Rate" value={percent(pool.rateBpsYear)} caption="a year, fixed per loan" />
        <Stat label="Longest loan" value={days(pool.maxTermMs)} />
        <Stat label="Loans repaid to its owner" value={funded.length} />
      </Stats>
      <p className="hint mono wrap">{pool.ref}</p>
      {!pool.mine ? <div className="actions"><button className="primary" onClick={borrow}>Borrow from this pool</button></div> : (
        <>
          <div className="sub">
            <h4>Set the amount</h4>
            <div className="fields"><Field label={`USDrf in the pool`} value={form.amount} set={set("amount")} /></div>
            <Sign label="Set the amount" problem={target === pool.cash ? "That is what it holds" : null}
              summary={<>{target > pool.cash ? `Adds ${amount(target - pool.cash, t)} from your wallet` : `Takes ${amount(pool.cash - target, t)} back to your wallet`}; the pool then holds {amount(target, t)}.</>}
              build={(st) => st.managePool(pool.out, { amount: target })} />
          </div>
          <div className="sub">
            <h4>Change the terms</h4>
            <div className="fields"><Field label="Rate a year (%)" value={form.rate} set={set("rate")} /><Field label="Longest loan (days)" mode="numeric" value={form.days} set={set("days")} /></div>
            <Sign label="Change the terms" problem={rate <= 0n || term <= 0n ? "Type a rate and a term" : null}
              summary={<>New loans pay {percent(rate)} a year for up to {days(term)}. Open loans keep their terms.</>}
              build={(st) => st.managePool(pool.out, { rateBpsYear: rate, maxTermMs: term })} />
          </div>
          <div className="sub">
            <h4>Close</h4>
            <Sign label="Close the pool" summary={<>Burns the pool NFT and returns {amount(pool.cash, t)} to your wallet. Open loans still repay to you.</>} build={(st) => st.closePool(pool.out)} />
          </div>
        </>
      )}
    </section>
  );
}

function Card({ item, open, need, setNeed }: { item: CardRef; open: (ref: CardRef, said: string) => void; need: Need; setNeed: (need: Need) => void }) {
  const wallet = useWallet();
  const { market } = useApp();
  const [form, set] = useForm({ faucet: "100,000", amount: item.fill?.amount ?? "50,000", rate: item.fill?.rate ?? "12", days: item.fill?.days ?? "180", holder: "", num: "", den: "", ref: "", until: "" });
  const Step = ({ n, title }: { n: number; title: string }) => <header className="step"><small>Step {n} of 3</small><h3>{title}</h3></header>;
  const Next = ({ label, to }: { label: string; to: CardRef }) => <div className="actions"><button className="primary" onClick={() => open(to, label)}>{label}</button></div>;

  if (market.status !== "live") return <p className="card note">{market.status === "error" ? market.reason : "No market is deployed on preprod, so there is nothing to show yet."}</p>;
  const s = market.snapshot, t = s.tokens, me = s.wallet;
  if (item.card === "assets") {
    const known = new Map([[t.stable.unit, t.stable], [t.collateral.unit, t.collateral]]);
    return (
      <section className="card">
        <h3>What your wallet holds</h3>
        {wallet.holdings.length === 0 && !me ? <p className="hint">{wallet.status === "connected" ? "Nothing on this network." : "Connect Lace to list what your wallet holds."}</p> : (
          <table>
            <thead><tr><th>Asset</th><th className="num">Amount</th><th>Policy</th></tr></thead>
            <tbody>
              {wallet.holdings.map((h) => { const k = known.get(h.unit); return <tr key={h.unit}><td>{k?.ticker ?? h.name}</td><td className="num">{k ? formatUnits(h.quantity, k.decimals) : h.display}</td><td className="mono">{h.policyId ? short(h.policyId, 8, 6) : "native"}</td></tr>; })}
              {me && <tr><td>{t.collateral.ticker} (at the PLB, not listed by Lace)</td><td className="num">{whole(me.collateral, t.collateral)}</td><td className="mono">{short(t.collateral.unit, 8, 6)}</td></tr>}
            </tbody>
          </table>
        )}
      </section>
    );
  }

  // The borrow flow: every number comes from the quote library, for the pool, amount, term and margin picked.
  const pools = s.pools.filter((p) => p.cash > 0n);
  const pool = pools.find((p) => p.id === need.pool) ?? pools[0];
  const terms = quoteTerms(s, pool);
  const asked = units(need.amount, t.stable);
  const q = quoteForNeed({ amount: asked, termDays: need.termDays, targetLtvBps: BigInt(Math.min(need.targetBps, Number(s.settings.current.maxLtvBps))) }, terms, s.asOf);
  const problem = !pool ? "No pool has USDrf to lend" : q.amount > pool.cash ? "The pool holds less than this" : quoteProblem(q, terms);
  const rate = pool ? `${percent(pool.rateBpsYear)} a year, fixed` : "";
  const loan = s.loans.find((l) => l.id === item.id || l.ref === item.id);
  const target = s.pools.find((p) => p.id === item.id || p.ref === item.id);

  switch (item.card) {
    case "quote":
      return (
        <section className="card">
          <Step n={1} title="Pool, amount and term" />
          {!pool ? <p className="hint">No pool has USDrf to lend right now.</p> : (
            <div className="options" role="group" aria-label="Pool">
              {pools.map((p) => (
                <button key={p.id} className="option" aria-pressed={p.id === pool.id} onClick={() => setNeed({ ...need, pool: p.id })}>
                  <strong>{percent(p.rateBpsYear)} a year</strong><span>{amount(p.cash, t.stable)}</span><small>up to {days(p.maxTermMs)}</small>
                </button>
              ))}
            </div>
          )}
          <div className="fields">
            <Field label={`Amount (${t.stable.ticker})`} value={need.amount} set={(v) => setNeed({ ...need, amount: v })} />
            <div className="pick" role="group" aria-label="Term">
              <span>Term</span>
              <div>{TERMS.filter((d) => BigInt(d) * DAY_MS <= terms.maxTermMs).map((d) => <button key={d} aria-pressed={need.termDays === d} onClick={() => setNeed({ ...need, termDays: d })}>{d} days</button>)}</div>
            </div>
          </div>
          <Bar token={t.stable} parts={[{ name: "You receive", value: q.amount, tone: "accent" }, { name: "Interest", value: q.interest, tone: "ink" }]} />
          <Stats>
            <Stat label="Total to pay back" value={amount(q.debt, t.stable)} caption={rate} />
            <Stat label="Due" value={day(q.due)} caption={`${q.termDays} days`} />
          </Stats>
          {pool && q.amount > pool.cash && <p className="error">The pool holds less than this.</p>}
          {q.amount <= 0n ? <p className="hint">Type an amount to see what it costs.</p> : <Next label="Continue: what do I lock?" to={{ card: "collateral" }} />}
        </section>
      );
    case "collateral":
      return (
        <section className="card">
          <Step n={2} title="Your collateral and margin" />
          <p>The more {t.collateral.ticker} you lock, the further the price has to fall before the loan can be called. It stays yours and comes back when the debt is paid.</p>
          <div className="options" role="group" aria-label="Margin">
            {MARGINS.filter(([, bps]) => bps < Number(s.settings.current.maxLtvBps)).concat([["Maximum", Number(s.settings.current.maxLtvBps)]]).map(([name, bps]) => {
              const option = quoteForNeed({ amount: q.amount, termDays: need.termDays, targetLtvBps: BigInt(bps) }, terms, s.asOf);
              return (
                <button key={name} className="option" aria-pressed={need.targetBps === bps} onClick={() => setNeed({ ...need, targetBps: bps })}>
                  <strong>{name}</strong><span>Lock {amount(option.collateralQty, t.collateral)}</span><small>Can be called below {amount(option.callPrice, t.stable)}</small>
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
          <Bar token={t.stable} total={q.collateralValue} mark={{ name: "Limit", value: q.maxBorrow }} parts={[{ name: "You receive", value: q.amount, tone: "accent" }, { name: "Interest", value: q.interest, tone: "ink" }]} />
          <Timeline points={[{ name: "Today", at: s.asOf }, { name: "Due", at: q.due }]} />
          <Stats>
            <Stat label="Total to pay back" value={amount(q.debt, t.stable)} caption={rate} />
            <Stat label="Due" value={day(q.due)} caption={`${q.termDays} days`} />
            <Stat label="Can be called below" value={amount(q.callPrice, t.stable)} caption={`per ${t.collateral.ticker}, today ${amount(s.issuer.current.price, t.stable)}`} />
          </Stats>
          <Sign need="holder" label="Borrow" problem={problem ?? (me && me.collateral < q.collateralQty ? `You hold ${amount(me.collateral, t.collateral)}` : null)}
            summary={pool && <>Signing locks {amount(q.collateralQty, t.collateral)} and sends {amount(q.amount, t.stable)} from pool <span className="mono">{short(pool.id, 6, 4)}</span> to your wallet. You owe {amount(q.debt, t.stable)} by {day(q.due)}.</>}
            build={(st) => st.borrow(pool!.out, q.collateralQty, q.amount, BigInt(need.termDays) * DAY_MS)} />
        </section>
      );
    case "verify":
      return <Verify s={s} />;
    case "faucet": {
      const qty = units(form.faucet, t.stable);
      return (
        <section className="card">
          <h3>Get test {t.stable.ticker}</h3>
          <p>Test {t.stable.ticker} stands in for RealFi&apos;s dollar on preprod. Anyone can mint it; it has no value.</p>
          <div className="fields"><Field label={`Amount (${t.stable.ticker})`} value={form.faucet} set={set("faucet")} /></div>
          <Sign label="Mint test USDrf" problem={qty <= 0n ? "Type an amount" : null} summary={qty > 0n && <>Mints {amount(qty, t.stable)} to your wallet.</>} build={(st) => st.mintUsdrf(qty)} />
        </section>
      );
    }
    case "lend": {
      const qty = units(form.amount, t.stable), bps = parseUnits(form.rate, 2) ?? 0n, term = BigInt(Number(form.days) || 0) * DAY_MS;
      return (
        <section className="card">
          <h3>Open a pool</h3>
          <p>Your own pool: you set its rate and its longest loan, borrowers draw from it and repay straight to your address.</p>
          <div className="fields">
            <Field label={`Amount (${t.stable.ticker})`} value={form.amount} set={set("amount")} />
            <Field label="Rate a year (%)" value={form.rate} set={set("rate")} />
            <Field label="Longest loan (days)" mode="numeric" value={form.days} set={set("days")} />
          </div>
          <Sign label="Open the pool" problem={qty <= 0n ? "Type an amount" : me && qty > me.stable ? `You hold ${amount(me.stable, t.stable)}` : bps <= 0n || term <= 0n ? "Type a rate and a term" : term > s.settings.current.maxTermMs ? `The market allows up to ${days(s.settings.current.maxTermMs)}` : null}
            summary={qty > 0n && <>Locks {amount(qty, t.stable)} in a new pool at {percent(bps)} a year, for loans up to {days(term)}. You can add, take or close it later.</>}
            build={(st) => st.openPool(qty, bps, term)} />
        </section>
      );
    }
    case "pools":
      return (
        <section className="card">
          <h3>Every pool</h3>
          {s.pools.length === 0 ? <p className="hint">No pool yet.</p> : (
            <table>
              <thead><tr><th>Pool</th><th className="num">Cash</th><th className="num">Rate</th><th className="num">Longest</th></tr></thead>
              <tbody>{s.pools.map((p) => <tr key={p.id}><td><button className="link mono" onClick={() => open({ card: "pool", id: p.id }, `Show pool ${short(p.id, 6, 0)}`)}>{short(p.id, 6, 4)}</button>{p.mine && " (yours)"}</td><td className="num">{amount(p.cash, t.stable)}</td><td className="num">{percent(p.rateBpsYear)}</td><td className="num">{days(p.maxTermMs)}</td></tr>)}</tbody>
            </table>
          )}
          <Next label="Open my own pool" to={{ card: "lend" }} />
        </section>
      );
    case "pool":
      return target ? <PoolCard pool={target} s={s} fill={item.fill} borrow={() => { setNeed({ ...need, pool: target.id }); open({ card: "quote" }, "Borrow from this pool"); }} /> : <p className="card note">That pool is closed or changed. Show every pool to pick another.</p>;
    case "loan":
      return loan ? <LoanCard loan={loan} s={s} fill={item.fill} /> : <p className="card note">That loan is no longer open.</p>;
    case "price": {
      const { current, pending } = s.issuer;
      const base = pending ?? current;
      const until = Date.parse(form.until);
      const next = { priceNum: BigInt(form.num.replace(/\D/g, "") || base.priceNum), priceDen: BigInt(form.den.replace(/\D/g, "") || base.priceDen), valuationRef: form.ref.trim() || base.valuationRef, priceValidUntil: Number.isFinite(until) ? until : base.priceValidUntil };
      const ready = pending ? Date.now() > pending.applyAfter + 65_000 : false;
      return (
        <section className="card">
          <h3>Price of {t.collateral.ticker}</h3>
          <Stats>
            <Stat label="Current" value={amount(current.price, t.stable)} caption={`${current.priceNum} / ${current.priceDen} per base unit`} />
            <Stat label="Pending" value={pending ? amount(pending.price, t.stable) : "None"} caption={pending && `Can be applied from ${day(pending.applyAfter)}`} />
          </Stats>
          <Timeline points={[{ name: "Today", at: s.asOf }, ...(pending ? [{ name: "Pending applies from", at: pending.applyAfter }] : []), { name: "Valid until", at: current.priceValidUntil }]} />
          <dl className="facts">
            <div><dt>Valuation hash</dt><dd className="mono wrap">{current.valuationRef}</dd></div>
            {pending && <div><dt>Pending valuation hash</dt><dd className="mono wrap">{pending.valuationRef}</dd></div>}
          </dl>
          <div className="sub">
            <h4>Set the price</h4>
            <div className="fields">
              <Field label="Numerator" mode="numeric" value={form.num} set={set("num")} />
              <Field label="Denominator" mode="numeric" value={form.den} set={set("den")} />
              <Field label="Valuation hash (hex)" mode="text" value={form.ref} set={set("ref")} />
              <label>Valid until<input type="date" value={form.until} onChange={(e) => set("until")(e.target.value)} /></label>
            </div>
            <Sign need="issuer" label="Propose the price" problem={next.priceNum <= 0n || next.priceDen <= 0n ? "Numerator and denominator must be above zero" : !/^([0-9a-f]{2})*$/.test(next.valuationRef) ? "The valuation hash is hex" : null}
              summary={<>Proposes {next.priceNum} / {next.priceDen} {t.stable.ticker} per {t.collateral.ticker} base unit, valid until {day(next.priceValidUntil)}. It applies after the delay{pending ? " and replaces the pending change" : ""}.</>}
              build={async (st, setup) => st.build("issuer-price", await setup.proposeAttestationParts(st, { ...(pending ?? current), ...next, holders: (await st.readIssuer()).next?.holders ?? (await st.readIssuer()).current.holders }))} />
          </div>
          {pending && <div className="sub"><h4>Apply</h4><Sign need="issuer" label="Apply the pending change" problem={ready ? null : `Wait until a minute after ${new Date(pending.applyAfter).toLocaleTimeString("en")}`} build={async (st, setup) => st.build("issuer-apply", await setup.applyAttestationParts(st))} /></div>}
        </section>
      );
    }
    case "holders": {
      const hash = form.holder.trim();
      return (
        <section className="card">
          <h3>Holders</h3>
          <p className="hint">Credentials that may own {t.collateral.ticker}: wallets after KYC, and scripts such as the market.</p>
          <ul className="list">{s.issuer.current.holders.map((holder) => <li key={holder} className="mono" title={holder}>{short(holder, 16, 8)}</li>)}</ul>
          <div className="fields"><Field label="Key hash to enable" mode="text" value={form.holder} set={set("holder")} /></div>
          <Sign need="issuer" label="Enable the holder" problem={!/^[0-9a-f]{56}$/.test(hash) ? "A key hash is 56 hex characters" : s.issuer.current.holders.includes(hash) ? "Already enabled" : null}
            summary={/^[0-9a-f]{56}$/.test(hash) && <>Proposes adding key <span className="mono">{short(hash, 8, 4)}</span> to the holders. Apply it from the price card after the delay.</>}
            build={async (st, setup) => { const i = await st.readIssuer(); const b = i.next ?? i.current; return st.build("issuer-allow", await setup.proposeAttestationParts(st, { ...b, holders: [...b.holders, { kind: "key", hash }] })); }} />
        </section>
      );
    }
    case "settings": {
      const { current, pending } = s.settings;
      const ready = pending ? Date.now() > pending.applyAfter + 65_000 : false;
      return (
        <section className="card">
          <h3>Market settings</h3>
          <div className="scroll">
            <table>
              <thead><tr><th>Setting</th><th>Current</th><th>Pending</th></tr></thead>
              <tbody>{SETTINGS.map(([label, show]) => <tr key={label}><td>{label}</td><td className="mono">{show(current)}</td><td className="mono">{pending && show(pending) !== show(current) ? show(pending) : "–"}</td></tr>)}</tbody>
            </table>
          </div>
          {/* ponytail: proposing settings stays in the CLI (npm start -- market-propose <field> <value>); only apply is here. */}
          <p className="hint">{pending ? `A change is waiting and can be applied from ${day(pending.applyAfter)}.` : "No change is waiting. Propose one from off-chain/: npm start -- market-propose <field> <value>."}</p>
          {pending && <Sign need="operator" label="Apply settings" problem={ready ? null : "The delay has not passed"} build={async (st, setup) => st.build("market-apply", await setup.applyMarketParts(st))} />}
        </section>
      );
    }
    case "loans":
      return (
        <section className="card">
          <h3>Every loan</h3>
          {s.loans.length === 0 && <p className="hint">No open loan.</p>}
          {s.loans.map((l) => (
            <div className="sub" key={l.id}>
              <h4><button className="link" onClick={() => open({ card: "loan", id: l.id }, `How is loan ${short(l.id, 6, 0)} doing?`)}>{loanName(l)}</button> <Health state={l.state} /> <span className="hint mono" title={l.borrower}>{short(l.borrower, 10, 4)}</span></h4>
              <LoanChart loan={l} s={s} />
            </div>
          ))}
        </section>
      );
    case "risk": {
      const risky = s.loans.filter((l) => l.state !== "healthy");
      if (risky.length === 0) return <p className="card note">Every loan is healthy. Nothing can be called or liquidated.</p>;
      return (
        <section className="card">
          <h3>Can be called or liquidated</h3>
          {risky.map((l) => (
            <div className="sub" key={l.id}>
              <h4>{loanName(l)} <Health state={l.state} /></h4>
              <Bar token={t.stable} parts={[{ name: "To the lender", value: l.liquidation.toLender - l.liquidation.fee, tone: "accent" }, { name: "To the protocol", value: l.liquidation.fee, tone: "ink" }, { name: "Back to the borrower", value: l.liquidation.surplus, tone: "soft" }]} />
              <Stats>
                <Stat label="The buyer pays" value={amount(l.liquidation.sale, t.stable)} />
                <Stat label="The buyer receives" value={amount(l.collateralQty, t.collateral)} />
                {l.callDeadline && <Stat label="Borrower can cure until" value={day(l.callDeadline)} />}
              </Stats>
              {l.state === "callable" && <Sign label="Call" summary={<>Starts the grace period: the borrower has {s.settings.current.graceMs / 3_600_000n} hours to cure.</>} build={(st) => st.call(l.out)} />}
              {l.state === "liquidatable" && <Sign need="liquidator" label="Liquidate" summary={<>You pay {amount(l.liquidation.sale, t.stable)} and receive {amount(l.collateralQty, t.collateral)} at your PLB address.</>} build={(st) => st.liquidate(l.out)} />}
              {l.state === "called" && <p className="hint">Called. It can be liquidated after the deadline if still above the limit.</p>}
              {l.state === "unhealthy" && <p className="hint">Above the limit, but the issuer&apos;s price is stale: it cannot be called until a new price.</p>}
            </div>
          ))}
        </section>
      );
    }
    case "activity":
      return (
        <section className="card">
          <h3>Activity</h3>
          <p className="hint">The transactions recorded in deployments/preprod.json, newest first. Every other transaction is on the explorer under the market&apos;s addresses.</p>
          <div className="scroll">
            <table>
              <thead><tr><th>Action</th><th>Transaction</th></tr></thead>
              <tbody>{s.activity.map((entry) => <tr key={entry.label}><td>{entry.label}</td><td><TxLink hash={entry.txHash} /></td></tr>)}</tbody>
            </table>
          </div>
        </section>
      );
  }
}

// The session: panel, thread, suggestions and composer.

type Item =
  | { id: number; role: "user" | "agent"; kind: "text" | "note"; text: string }
  | { id: number; role: "agent"; kind: "card"; ref: CardRef }
  | { id: number; role: "agent"; kind: "done"; label: string; hash: string };
type NewItem = Item extends infer T ? (T extends Item ? Omit<T, "id"> : never) : never;

export function Session({ view }: { view: View }) {
  const wallet = useWallet();
  const { market, connected, networkId } = useApp();
  const [items, setItems] = useState<Item[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [need, setNeed] = useState<Need>({ pool: "", amount: "20,000", termDays: 90, targetBps: MARGINS[0][1] });
  const [chatOn, setChatOn] = useState<boolean | null>(null);
  const nextId = useRef(1);
  const end = useRef<HTMLDivElement>(null);
  const note = useRef<HTMLTextAreaElement>(null);

  const snapshot = market.status === "live" ? market.snapshot : null;
  const me = snapshot?.wallet ?? null;
  const mine = snapshot && me ? snapshot.loans.filter((loan) => loan.borrowerKey === me.keyHash) : [];
  const list = suggestions({
    view, installed: wallet.installed, connected, networkId, market: snapshot !== null,
    holder: Boolean(me?.roles.holder), hasStable: Boolean(me && me.stable > 0n), hasCollateral: Boolean(me && me.collateral > 0n),
    loans: mine.map(({ id, state, callDeadline }) => ({ id, state, callDeadline })),
  });

  useEffect(() => {
    fetch("/api/chat").then((r) => r.json()).then((d: { on: boolean }) => setChatOn(d.on)).catch(() => setChatOn(false));
  }, []);
  useEffect(() => { if (items.length > 0 || busy) end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [items, busy]);

  const add = (...fresh: NewItem[]) => setItems((old) => [...old, ...fresh.map((item) => ({ ...item, id: nextId.current++ }) as Item)]);
  // A signed action is on-chain: say so in the thread and hand the composer back.
  const onDone = (label: string, hash: string) => { add({ role: "agent", kind: "done", label, hash }); note.current?.focus({ preventScroll: true }); };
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
      // What the model may quote: the wallet and the market as the screen shows them, in whole tokens.
      const t = snapshot?.tokens;
      const show = (q: bigint, token?: Token) => (token ? whole(q, token) : String(q));
      const holdings = snapshot && me
        ? [{ unit: t!.collateral.ticker, name: t!.collateral.ticker, display: show(me.collateral, t!.collateral) }, { unit: t!.stable.ticker, name: t!.stable.ticker, display: show(me.stable, t!.stable) }]
        : wallet.holdings.map(({ unit, name, display }) => ({ unit, name, display }));
      const marketView = snapshot && {
        enabled: Boolean(me?.roles.holder), max_ltv: percent(snapshot.settings.current.maxLtvBps), price: show(snapshot.issuer.current.price, t?.stable),
        pools: snapshot.pools.map((p) => ({ pool_ref: p.id, cash: show(p.cash, t?.stable), rate: percent(p.rateBpsYear), max_days: String(p.maxTermMs / DAY_MS), mine: p.mine })),
        my_loans: mine.map((l) => ({ loan_ref: l.id, debt: show(l.debt, t?.stable), collateral: show(l.collateralQty, t?.collateral), due: day(l.due), state: l.state })),
      };
      const response = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: history, snapshot: { address: me?.address ?? wallet.address, networkId, holdings, market: marketView } }) });
      if (!response.ok) {
        const { reason } = (await response.json().catch(() => ({}))) as { reason?: string };
        return add({ role: "agent", kind: "note", text: reason === "rate_limited" ? "Too many requests. Try again in a moment." : "The chat could not answer. Use the suggestions below." });
      }
      const { text: reply, tool } = (await response.json()) as { text: string; tool: { name: string; input: Record<string, string> } | null };
      if (reply) add({ role: "agent", kind: "text", text: reply });
      // The model names an action and its inputs; the browser opens the matching form, prefilled. Every figure on it comes from quote.ts.
      const i = tool?.input ?? {};
      const ref: CardRef | null =
        tool?.name === "show_assets" || tool?.name === "show_asset" ? { card: "assets" }
        : tool?.name !== "propose_action" ? null
        : i.action === "open_pool" ? { card: "lend", fill: { amount: i.amount, rate: i.rate_bps ? String(Number(i.rate_bps) / 100) : "", days: i.max_days } }
        : i.action === "manage_pool" ? { card: "pool", id: i.pool_ref, fill: { amount: i.amount } }
        : i.action === "borrow" ? { card: "quote" }
        : i.action === "pay" ? { card: "loan", id: i.loan_ref || mine[0]?.id, fill: { amount: i.amount } }
        : i.action === "add_collateral" ? { card: "loan", id: i.loan_ref || mine[0]?.id, fill: { qty: i.qty } }
        : i.action === "liquidate" ? { card: "risk" }
        : null;
      if (i.action === "borrow") setNeed({ ...need, pool: i.pool_ref || need.pool, amount: i.amount || need.amount, termDays: Number(i.days) || need.termDays });
      // ponytail: a proposal that fails validation shows its reason on the card; it is not sent back to the model as a tool result.
      if (ref) add({ role: "agent", kind: "card", ref });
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
    <DoneContext.Provider value={onDone}>
    <div className={fresh ? "thread start" : "thread"}>
      <section className="panel" aria-label="At a glance"><Panel view={view} open={open} /></section>
      {fresh && <header className="greeting"><h1>{SCREEN[view].ask}</h1><p className="hint">{SCREEN[view].lead}</p></header>}
      {items.map((item) => (
        <div key={item.id} className={`msg ${item.role}`}>
          {item.kind === "text" && (item.role === "user" ? <p className="bubble">{item.text}</p> : <p>{item.text}</p>)}
          {item.kind === "note" && <p className="card note">{item.text}</p>}
          {item.kind === "card" && <Card item={item.ref} open={open} need={need} setNeed={setNeed} />}
          {item.kind === "done" && <p className="card note done"><strong>{item.label}: done.</strong> It is on-chain (<TxLink hash={item.hash} />) and your balances are updated. What next?</p>}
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
              <textarea id="note" ref={note} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} placeholder={SCREEN[view].placeholder} />
              <button className="send" aria-label="Send" disabled={busy || !draft.trim()}>↑</button>
            </form>
          )}
      </div>
      <div ref={end} />
    </div>
    </DoneContext.Provider>
  );
}
