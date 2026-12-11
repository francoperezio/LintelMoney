"use client";

import Link from "next/link";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { suggestions, type CardRef, type Suggestion, type View } from "../../lib/actions";
import { formatUnits, parseUnits, short } from "../../lib/assets";
import { borrowLimit, debtFor, type Loan, type MarketSettings, type MarketSnapshot, type Token } from "../../lib/market";
import { borrowProblem, liquidationPrice, ltvBps, sharesFor, splitLiquidation, sale, valueOf, withdrawalFor } from "../../lib/quote";
import { useWallet } from "../../lib/wallet";
import { Icon } from "./icons";
import { amount, DoneContext, Dots, Health, percent, Sign, TxLink, useApp } from "./shell";

// One screen is one session, new every time it opens. On top, what that actor
// needs at a glance; below, a thread of the cards its buttons open, drawn by
// the browser from the market snapshot.

const SCREEN: Record<View, { ask: string; lead: string }> = {
  user: { ask: "What do you want to do with your assets?", lead: "Borrow USDrf against tokenized gold. The loan stays open until you repay it." },
  provider: { ask: "What do you want to do with your dollars?", lead: "Deposit USDrf into the market's pool, earn the interest borrowers pay, withdraw any time there is cash." },
  issuer: { ask: "What do you want to review as the issuer?", lead: "Who may hold tXAU, and who receives it." },
  admin: { ask: "What do you want to run in the market?", lead: "The rate and risk settings, the price feed, liquidations and the protocol's fee." },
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

const larger = (a: bigint, b: bigint) => (a > b ? a : b);
const loanName = (loan: Loan) => <>Loan <span className="mono">{short(loan.id, 6, 4)}</span></>;
const whole = (q: bigint, t: Token) => amount(q, t).split(" ")[0];
const units = (text: string, t: Token) => parseUnits(text, t.decimals) ?? 0n;
const time = (ms: number) => new Date(ms).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
/** A feed price (USDrf base units per tXAU base unit, times the scale) as USDrf per whole tXAU. */
const perToken = (s: MarketSnapshot, feedPrice: bigint) => (feedPrice * 10n ** BigInt(s.tokens.collateral.decimals)) / s.settings.current.oracleScale;

function LoanChart({ loan, s }: { loan: Loan; s: MarketSnapshot }) {
  const limit = (loan.value * s.settings.current.maxLtvBps) / 10_000n;
  return <Bar token={s.tokens.stable} total={larger(loan.value, loan.debt)} mark={{ name: "Borrow limit", value: limit }} parts={[{ name: "Debt", value: loan.debt, tone: loan.state === "healthy" ? "accent" : "bad" }]} />;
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

function PriceStat({ s }: { s: MarketSnapshot }) {
  const t = s.tokens;
  if (!s.price) return <Stat label={`Price of ${t.collateral.ticker}`} value="—" caption="No price feed yet" />;
  return <Stat label={`Price of ${t.collateral.ticker}`} value={whole(perToken(s, s.price.price), t.stable)} caption={s.price.fresh ? `${t.stable.ticker}, published ${time(s.price.created)}` : "Stale: borrowing and liquidations wait for a new price"} />;
}

// What each actor sees above the chat.

function Panel({ view, open }: { view: View; open: (ref: CardRef, said: string) => void }) {
  const { market } = useApp();
  if (market.status === "none") {
    return (
      <section className="card">
        <h3>No market is deployed on preprod</h3>
        <p>This screen reads the market in <code className="mono">deployments/preprod.json</code>. That file has no market yet. From <code className="mono">off-chain/</code>:</p>
        <pre className="mono">{"just oracle-launch\njust market-deploy\njust market-create 100"}</pre>
      </section>
    );
  }
  if (market.status === "error") return <p className="alert" role="alert"><strong>The market could not be read.</strong> {market.reason}</p>;
  const s = market.snapshot, t = s.tokens, me = s.wallet, p = s.pool;
  const openLoan = (loan: Loan) => (
    <button key={loan.id} className="row" onClick={() => open({ card: "loan", id: loan.id }, `How is loan ${short(loan.id, 6, 0)} doing?`)}>
      <span className="mono">{short(loan.id, 6, 4)}</span>
      <span className="num">{amount(loan.debt, t.stable)}</span>
      <span className="hint">{percent(loan.ltvBps)} of {amount(loan.value, t.stable)}</span>
      <Health state={loan.state} />
    </button>
  );
  if (view === "user") {
    const mine = me ? s.loans.filter((loan) => loan.ownerKey === me.keyHash) : [];
    const risky = mine.find((loan) => loan.state === "liquidatable");
    return (
      <>
        {risky && <p className="alert" role="alert"><strong>{loanName(risky)} can be liquidated.</strong> Repay a part or add collateral before someone buys it at a discount.</p>}
        <Stats>
          {me && <Stat label={t.collateral.ticker} value={whole(me.collateral, t.collateral)} caption={me.roles.holder ? `Can borrow up to ${amount(borrowLimit(s, me.collateral), t.stable)}` : "Not enabled by the issuer yet"} />}
          {me && <Stat label={t.stable.ticker} value={whole(me.stable, t.stable)} caption="In your wallet" />}
          <Stat label="Borrow rate" value={p ? percent(p.rateBpsYear) : "—"} caption="a year, set by the operator; it can change" />
          <PriceStat s={s} />
        </Stats>
        {me && <Rows title="Your loans" items={mine} empty="No loan yet." row={openLoan} />}
      </>
    );
  }
  if (view === "provider") {
    return (
      <Stats>
        <Stat label={`Your ${t.stable.ticker}`} value={me ? whole(me.stable, t.stable) : "—"} caption={me ? "In your wallet" : "Connect Lace on Preprod to see it"} />
        <Stat label="Your deposit" value={me && p ? whole(withdrawalFor(me.shares, p.datum, p.cash), t.stable) : "—"} caption={me ? `${whole(me.shares, t.share)} shares` : undefined} />
        <Stat label="Deposit APY" value={p ? percent(p.supplyRateBps) : "—"} caption={p ? `Borrowers pay ${percent(p.rateBpsYear)}, ${percent(p.utilizationBps)} is lent` : "The market has no pool yet"} />
        <Stat label="Share value" value={p ? whole(p.shareValue, t.stable) : "—"} caption={`${t.stable.ticker} per share`} />
      </Stats>
    );
  }
  if (view === "issuer") {
    return (
      <Stats>
        <Stat label="Holders" value={s.holders.current.length} caption="credentials enabled" />
        <Stat label="Pending change" value={s.holders.pending ? `${s.holders.pending.holders.length} holders` : "None"} caption={s.holders.pending && `Can be applied from ${time(s.holders.pending.applyAfter)}`} />
      </Stats>
    );
  }
  const risky = s.loans.filter((loan) => loan.state === "liquidatable");
  return (
    <>
      <Stats>
        <Stat label="Pool" value={p ? whole(p.cash + p.borrowed, t.stable) : "Not created"} caption={p ? `${whole(p.cash, t.stable)} in cash, ${percent(p.rateBpsYear)} a year` : "Create the market below"} />
        <Stat label="Can be liquidated" value={risky.length} caption={risky.length ? "See them in the chat" : "Every loan is above the line"} />
        <Stat label="Fee reserve" value={p ? whole(p.reserve, t.stable) : "—"} caption={t.stable.ticker} />
        <PriceStat s={s} />
      </Stats>
      <Rows title="Every loan" items={s.loans} empty="No open loan." row={openLoan} />
    </>
  );
}

// The cards of the thread.

const SETTINGS: [string, keyof MarketSettings, "pct" | "ms"][] = [
  ["Borrow rate a year", "rateBpsYear", "pct"],
  ["Protocol fee, of interest", "feeBps", "pct"],
  ["Borrow limit (max LTV)", "maxLtvBps", "pct"],
  ["Liquidation threshold", "liquidationThresholdBps", "pct"],
  ["Liquidation discount", "liquidationDiscountBps", "pct"],
  ["Oldest price accepted", "oracleMaxAgeMs", "ms"],
];
const showSetting = (s: MarketSettings, key: keyof MarketSettings, kind: "pct" | "ms") => (kind === "pct" ? percent(s[key] as bigint) : `${Number(s[key]) / 60_000} minutes`);

/** Get verified: the demo issuer enables the key and mints test tXAU, signed on the server. */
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
      <p>The issuer decides who may hold {t.ticker}. On preprod the demo issuer enables your key and sends 100 test {t.ticker} to it, in transactions it signs itself. It takes a few minutes.</p>
      {me && <Stats><Stat label="Your wallet" value={<span className={`tag ${me.roles.holder ? "ok" : "warn"}`}>{me.roles.holder ? "Enabled" : "Not enabled"}</span>} /><Stat label={t.ticker} value={whole(me.collateral, t)} /></Stats>}
      {blocked?.hide ? <p className="hint">{blocked.reason}</p> : (
        <div className="actions">
          <button className="primary" disabled={Boolean(blocked) || state.busy} onClick={() => void go()}>Get verified and receive test {t.ticker}</button>
          {state.busy && <span className="hint" role="status">The issuer is signing: propose, wait the delay, apply, mint<Dots /></span>}
        </div>
      )}
      {state.txs && Object.entries(state.txs).map(([label, hash]) => <p key={label} className="hint">{label}: <TxLink hash={hash} /></p>)}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.cli && me && <pre className="mono">{`cd off-chain\njust issuer-allow key:${me.keyHash}\njust issuer-apply\njust token-mint key:${me.keyHash} 100`}</pre>}
    </section>
  );
}

function LoanCard({ loan, s, fill }: { loan: Loan; s: MarketSnapshot; fill?: Record<string, string> }) {
  const t = s.tokens, me = s.wallet, m = s.settings.current;
  const [form, set] = useForm({ pay: fill?.amount ?? "", add: "", take: "" });
  const pay = units(form.pay, t.stable), add = units(form.add, t.collateral), take = units(form.take, t.collateral);
  const all = pay === loan.debt;
  const price = s.price?.price ?? 0n;
  const mine = me?.keyHash === loan.ownerKey;
  return (
    <section className="card">
      <h3>{loanName(loan)} <Health state={loan.state} /></h3>
      {loan.state !== "healthy" && <p>{loan.state === "liquidatable" ? "The debt is past the liquidation line: anyone may buy the collateral at a discount now." : "The debt is above the borrow limit, under the liquidation line."} Repaying a part or adding collateral brings it back.</p>}
      <LoanChart loan={loan} s={s} />
      <Stats>
        <Stat label="Debt" value={amount(loan.debt, t.stable)} caption={`grows at ${s.pool ? percent(s.pool.rateBpsYear) : "the market rate"} a year`} />
        <Stat label="Collateral" value={amount(loan.collateralQty, t.collateral)} caption={`Worth ${amount(loan.value, t.stable)}`} />
        <Stat label="Debt against value" value={percent(loan.ltvBps)} caption={`limit ${percent(m.maxLtvBps)}, liquidation above ${percent(m.liquidationThresholdBps)}`} />
        <Stat label="Liquidation price" value={amount(perToken(s, loan.liquidationPrice), t.stable)} caption={`per ${t.collateral.ticker}`} />
      </Stats>
      <div className="sub">
        <h4>Repay</h4>
        <div className="fields"><Field label={`Amount (${t.stable.ticker})`} value={form.pay} set={set("pay")} /></div>
        <div className="actions"><button onClick={() => set("pay")(formatUnits(loan.debt, t.stable.decimals))}>Repay all</button></div>
        <Sign label={all ? "Repay all and close the loan" : "Repay"} problem={pay <= 0n ? "Type an amount" : pay > loan.debt ? "That is more than the debt" : null}
          summary={pay > 0n && pay <= loan.debt && <>Pays {amount(pay, t.stable)} into the pool. {all ? `The ${amount(loan.collateralQty, t.collateral)} return to the owner.` : `Debt left about ${amount(loan.debt - pay, t.stable)}.`} Interest keeps accruing until you sign, so “Repay all” reads the debt again when it builds.</>}
          build={(st) => st.repay(loan.out, all ? "all" : pay)} />
      </div>
      {mine && (
        <div className="sub">
          <h4>Add collateral</h4>
          <div className="fields"><Field label={`Quantity (${t.collateral.ticker})`} value={form.add} set={set("add")} /></div>
          <Sign need="holder" label="Add collateral" problem={add <= 0n ? "Type a quantity" : me && add > me.collateral ? `You hold ${amount(me.collateral, t.collateral)}` : null}
            summary={add > 0n && <>Locks {amount(add, t.collateral)} more: debt against value goes to {percent(ltvBps(loan.debt, loan.collateralQty + add, price, m))}.</>}
            build={(st) => st.addCollateral(loan.out, add)} />
        </div>
      )}
      {mine && (
        <div className="sub">
          <h4>Take collateral back</h4>
          <p className="hint">Up to {amount(loan.freeCollateral, t.collateral)} at today&apos;s price, keeping the loan under the borrow limit.</p>
          <div className="fields"><Field label={`Quantity (${t.collateral.ticker})`} value={form.take} set={set("take")} /></div>
          <Sign need="holder" label="Take collateral" problem={take <= 0n ? "Type a quantity" : take > loan.freeCollateral ? `At most ${amount(loan.freeCollateral, t.collateral)}` : s.price?.fresh ? null : "The price is stale"}
            summary={take > 0n && take <= loan.freeCollateral && <>Returns {amount(take, t.collateral)} to your wallet: debt against value goes to {percent(ltvBps(loan.debt, loan.collateralQty - take, price, m))}.</>}
            build={(st) => st.withdrawCollateral(loan.out, take)} />
        </div>
      )}
    </section>
  );
}

function Card({ item, open }: { item: CardRef; open: (ref: CardRef, said: string) => void }) {
  const wallet = useWallet();
  const { market } = useApp();
  const [form, set] = useForm({ faucet: "100,000", deposit: "10,000", shares: "", qty: "10", borrow: "10,000", holder: "", mintTo: "", mintQty: "100", seed: "100", usd: "", ...Object.fromEntries(SETTINGS.map(([, key]) => [key, ""])) });
  const [quote, setQuote] = useState<string | null>(null);

  if (market.status !== "live") return <p className="card note">{market.status === "error" ? market.reason : "No market is deployed on preprod, so there is nothing to show yet."}</p>;
  const s = market.snapshot, t = s.tokens, me = s.wallet, p = s.pool, m = s.settings.current;
  const noPool = <p className="card note">The operator has not created the market&apos;s pool yet.</p>;
  if (item.card === "assets") {
    const known = new Map([[t.stable.unit, t.stable], [t.collateral.unit, t.collateral], [t.share.unit, t.share]]);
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
  const loan = s.loans.find((l) => l.id === item.id || l.ref === item.id);

  switch (item.card) {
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
    case "market": {
      if (!p) return noPool;
      return (
        <section className="card">
          <h3>The {t.collateral.ticker} market</h3>
          <p>One pool of {t.stable.ticker} for every provider. Borrowers pay the operator&apos;s rate on what they borrow; providers earn it on what is lent, less the protocol&apos;s {percent(p.feeBps)}.</p>
          <Bar token={t.stable} parts={[{ name: "Lent out", value: p.borrowed, tone: "accent" }, { name: "Cash", value: p.cash, tone: "soft" }]} />
          <Stats>
            <Stat label="Deposit APY" value={percent(p.supplyRateBps)} caption="at today's rate and use" />
            <Stat label="Borrow rate" value={percent(p.rateBpsYear)} caption="a year" />
            <Stat label="Share value" value={amount(p.shareValue, t.stable)} caption="grows as interest accrues" />
            <Stat label="Shares" value={whole(p.totalShares, t.share)} caption={`${percent(p.utilizationBps)} of the pool is lent`} />
          </Stats>
        </section>
      );
    }
    case "deposit": {
      if (!p) return noPool;
      const qty = units(form.deposit, t.stable);
      const shares = qty > 0n ? sharesFor(qty, p.datum, p.cash) : 0n;
      return (
        <section className="card">
          <h3>Deposit {t.stable.ticker}</h3>
          <div className="fields"><Field label={`Amount (${t.stable.ticker})`} value={form.deposit} set={set("deposit")} /></div>
          <Sign label="Deposit" problem={qty <= 0n ? "Type an amount" : me && qty > me.stable ? `You hold ${amount(me.stable, t.stable)}` : shares <= 0n ? "Too small to buy a share" : null}
            summary={shares > 0n && <>Sends {amount(qty, t.stable)} to the pool and about {amount(shares, t.share)} shares to your wallet, at {amount(p.shareValue, t.stable)} a share. They earn {percent(p.supplyRateBps)} a year at today&apos;s rate.</>}
            build={(st) => st.deposit(qty)} />
        </section>
      );
    }
    case "withdraw": {
      if (!p) return noPool;
      const held = me?.shares ?? 0n;
      const shares = form.shares.trim() ? units(form.shares, t.share) : held;
      const paid = shares > 0n ? withdrawalFor(shares, p.datum, p.cash) : 0n;
      return (
        <section className="card">
          <h3>Withdraw {t.stable.ticker}</h3>
          <Stats><Stat label="Your shares" value={whole(held, t.share)} caption={`Worth ${amount(withdrawalFor(held, p.datum, p.cash), t.stable)}`} /><Stat label="Cash in the pool" value={amount(p.cash, t.stable)} caption="the most anyone can withdraw now" /></Stats>
          <div className="fields"><Field label="Shares to burn (blank: all)" value={form.shares} set={set("shares")} /></div>
          <Sign label="Withdraw" problem={shares <= 0n ? "You hold no shares" : shares > held ? `You hold ${whole(held, t.share)}` : paid > p.cash ? "The pool has less cash than that: wait for repayments" : null}
            summary={paid > 0n && <>Burns {amount(shares, t.share)} and sends you about {amount(paid, t.stable)}.</>}
            build={(st) => st.withdraw(shares)} />
        </section>
      );
    }
    case "borrow": {
      if (!p) return noPool;
      const qty = units(form.qty, t.collateral), want = units(form.borrow, t.stable);
      const price = s.price?.price ?? 0n;
      const debt = debtFor(s, want);
      const problem = !s.price?.fresh ? "The price is stale: wait for the operator to publish one" : borrowProblem(want, qty, price, m, p.datum, p.cash) ?? (me && qty > me.collateral ? `You hold ${amount(me.collateral, t.collateral)}` : null);
      return (
        <section className="card">
          <h3>Borrow {t.stable.ticker} against {t.collateral.ticker}</h3>
          <p>No due date: the loan stays open until you repay it. Interest accrues at the market rate, {percent(p.rateBpsYear)} a year today, and follows the operator&apos;s changes. If the debt passes {percent(m.liquidationThresholdBps)} of the collateral&apos;s value, anyone may buy the collateral at a {percent(m.liquidationDiscountBps)} discount.</p>
          <div className="fields">
            <Field label={`Lock (${t.collateral.ticker})`} value={form.qty} set={set("qty")} />
            <Field label={`Borrow (${t.stable.ticker})`} value={form.borrow} set={set("borrow")} />
          </div>
          <div className="actions"><button onClick={() => set("borrow")(formatUnits(borrowLimit(s, qty), t.stable.decimals).replace(/,/g, ""))}>Borrow the most</button></div>
          {qty > 0n && <Bar token={t.stable} total={larger(valueOf(qty, price, m), debt)} mark={{ name: "Borrow limit", value: borrowLimit(s, qty) }} parts={[{ name: "Debt", value: debt, tone: "accent" }]} />}
          <Stats>
            <Stat label="Debt against value" value={percent(ltvBps(debt, qty, price, m))} caption={`limit ${percent(m.maxLtvBps)}`} />
            <Stat label="Liquidation price" value={amount(perToken(s, liquidationPrice(debt, qty, m)), t.stable)} caption={s.price ? `today ${amount(perToken(s, price), t.stable)}` : undefined} />
            <Stat label="Pool cash" value={amount(p.cash, t.stable)} />
          </Stats>
          {me && !me.roles.holder && <p className="hint">Only wallets the issuer enabled can lock {t.collateral.ticker}: get verified first.</p>}
          <Sign need="holder" label="Borrow" problem={problem}
            summary={!problem && <>Locks {amount(qty, t.collateral)} and sends {amount(want, t.stable)} to your wallet. You owe {amount(debt, t.stable)} plus interest from now.</>}
            build={(st) => st.borrow(qty, want)} />
        </section>
      );
    }
    case "loan":
      return loan ? <LoanCard loan={loan} s={s} fill={item.fill} /> : <p className="card note">That loan is no longer open.</p>;
    case "holders": {
      const hash = form.holder.trim();
      const pending = s.holders.pending;
      const ready = pending ? Date.now() > pending.applyAfter + 65_000 : false;
      return (
        <section className="card">
          <h3>Holders</h3>
          <p className="hint">Credentials that may own {t.collateral.ticker}: wallets after KYC, and scripts such as the market.</p>
          <ul className="list">{s.holders.current.map((holder) => <li key={holder} className="mono" title={holder}>{short(holder, 16, 8)}</li>)}</ul>
          <div className="fields"><Field label="Key hash to enable" mode="text" value={form.holder} set={set("holder")} /></div>
          <Sign need="issuer" label="Enable the holder" problem={!/^[0-9a-f]{56}$/.test(hash) ? "A key hash is 56 hex characters" : s.holders.current.includes(hash) ? "Already enabled" : null}
            summary={/^[0-9a-f]{56}$/.test(hash) && <>Proposes adding key <span className="mono">{short(hash, 8, 4)}</span> to the holders. Apply it below after the delay.</>}
            build={async (st, setup) => { const i = await st.readIssuer(); const b = i.next ?? i.current; return st.build("issuer-allow", await setup.proposeKycParts(st, { holders: [...b.holders, { kind: "key", hash }] })); }} />
          {pending && <div className="sub"><h4>Apply</h4><Sign need="issuer" label="Apply the pending holders" problem={ready ? null : `Wait until a minute after ${time(pending.applyAfter)}`} build={async (st, setup) => st.build("issuer-apply", await setup.applyKycParts(st))} /></div>}
        </section>
      );
    }
    case "mint": {
      const to = form.mintTo.trim();
      const qty = units(form.mintQty, t.collateral);
      const enabled = s.holders.current.includes(to);
      return (
        <section className="card">
          <h3>Mint {t.collateral.ticker} to a holder</h3>
          <p className="hint">Only a key the issuer already enabled can receive {t.collateral.ticker}. Enable it first from the holders card.</p>
          <div className="fields">
            <Field label="Key hash of the holder" mode="text" value={form.mintTo} set={set("mintTo")} />
            <Field label={`Amount (${t.collateral.ticker})`} value={form.mintQty} set={set("mintQty")} />
          </div>
          <Sign need="issuer" label={`Mint ${t.collateral.ticker}`} problem={!/^[0-9a-f]{56}$/.test(to) ? "A key hash is 56 hex characters" : !enabled ? "That key is not an enabled holder yet" : qty <= 0n ? "Type an amount" : null}
            summary={enabled && qty > 0n && <>Mints {amount(qty, t.collateral)} to key <span className="mono">{short(to, 8, 4)}</span>.</>}
            build={async (st, setup) => st.build("token-mint", await setup.mintCollateralParts(st, { kind: "key", hash: to }, qty))} />
        </section>
      );
    }
    case "create": {
      if (p) return <p className="card note">The market is already created.</p>;
      const seed = units(form.seed, t.stable);
      return (
        <section className="card">
          <h3>Create the market</h3>
          <p>Creates the pool of the {t.collateral.ticker} market with the settings below. The seed deposit buys shares nobody holds, so it is never withdrawn: it keeps the first depositor from setting the share price. The oracle, the settings and the market script come first, from the CLI (<code className="mono">just oracle-launch</code>, <code className="mono">just market-deploy</code>).</p>
          <div className="fields"><Field label={`Seed (${t.stable.ticker})`} value={form.seed} set={set("seed")} /></div>
          <Sign need="operator" label="Create the market" problem={seed <= 0n ? "Type a seed amount" : me && seed > me.stable ? `You hold ${amount(me.stable, t.stable)}` : null}
            summary={seed > 0n && <>Spends the market&apos;s seed UTxO, mints the pool NFT and locks {amount(seed, t.stable)} in the pool for good.</>}
            build={async (st, setup) => st.build("market-create", await setup.createMarketParts(st, seed))} />
        </section>
      );
    }
    case "settings": {
      const { current, pending } = s.settings;
      const ready = pending ? Date.now() > pending.applyAfter + 65_000 : false;
      const base = pending ?? current;
      // Percent and minute fields: blank keeps the value that is pending, or the current one.
      const next = { ...base } as MarketSettings;
      let numbers = true;
      for (const [, key, kind] of SETTINGS) {
        const v = form[key].trim().replace(",", ".");
        if (!v) continue;
        if (!Number.isFinite(Number(v))) { numbers = false; continue; }
        (next as Record<string, unknown>)[key] = BigInt(Math.round(Number(v) * (kind === "pct" ? 100 : 60_000)));
      }
      const usable = next.rateBpsYear >= 0n && next.rateBpsYear <= 100_000n && next.feeBps >= 0n && next.feeBps <= 10_000n && next.maxLtvBps > 0n
        && next.maxLtvBps < next.liquidationThresholdBps && next.liquidationThresholdBps <= 10_000n && next.liquidationDiscountBps >= 0n && next.liquidationDiscountBps < 10_000n && next.oracleMaxAgeMs > 0n;
      const changed = SETTINGS.some(([, key]) => next[key] !== base[key]);
      return (
        <section className="card">
          <h3>Market settings</h3>
          <div className="scroll">
            <table>
              <thead><tr><th>Setting</th><th>Current</th><th>Pending</th></tr></thead>
              <tbody>{SETTINGS.map(([label, key, kind]) => <tr key={key}><td>{label}</td><td className="mono">{showSetting(current, key, kind)}</td><td className="mono">{pending && pending[key] !== current[key] ? showSetting(pending, key, kind) : "–"}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="sub">
            <h4>Propose a change</h4>
            <p className="hint">Blank fields keep their value. A new rate applies to every open loan from the moment the pool syncs; interest already accrued stays.</p>
            <div className="fields">{SETTINGS.map(([label, key, kind]) => <Field key={key} label={`${label} (${kind === "pct" ? "%" : "minutes"})`} value={form[key]} set={set(key)} />)}</div>
            <Sign need="operator" label="Propose the settings" problem={!numbers ? "Use numbers only" : !usable ? "The validator would not accept these values" : !changed ? "Change at least one field" : null}
              summary={changed && usable && <>Proposes the new settings. They apply after the delay{pending ? " and replace the pending change" : ""}.</>}
              build={async (st, setup) => st.build("market-propose", await setup.proposeMarketParts(st, next))} />
          </div>
          {pending && <div className="sub"><h4>Apply</h4><p className="hint">A change can be applied from {time(pending.applyAfter)}. Then sync the pool so it takes the new rate.</p><Sign need="operator" label="Apply settings" problem={ready ? null : "The delay has not passed"} build={async (st, setup) => st.build("market-apply", await setup.applyMarketParts(st))} /></div>}
        </section>
      );
    }
    case "price": {
      const usd = Number(form.usd.replace(/,/g, ""));
      const ok = form.usd.trim() !== "" && Number.isFinite(usd) && usd > 0;
      return (
        <section className="card">
          <h3>The {t.collateral.ticker} price feed</h3>
          <p>A mock feed in Charli3&apos;s datum format, published by the operator from CoinGecko&apos;s PAX Gold price. The market accepts a price for {Number(m.oracleMaxAgeMs) / 60_000} minutes; after that, borrowing, taking collateral and liquidations wait for a new one.</p>
          <Stats>
            <PriceStat s={s} />
            <Stat label="Expires" value={s.price ? time(s.price.expiry) : "—"} />
          </Stats>
          <div className="fields"><Field label="USD per tXAU" value={form.usd} set={set("usd")} /></div>
          <div className="actions">
            <button onClick={async () => { setQuote("Asking CoinGecko…"); try { const { setup } = await import("stocky-off-chain"); const v = await setup.fetchUsd("pax-gold"); set("usd")(String(v)); setQuote(null); } catch (e) { setQuote(`CoinGecko did not answer: ${(e as Error).message}`); } }}>Use CoinGecko&apos;s price</button>
            {quote && <span className="hint">{quote}</span>}
          </div>
          <Sign need="operator" label="Publish the price" problem={ok ? null : "Type a price in USD"}
            summary={ok && <>Rewrites the feed with {usd} USD per {t.collateral.ticker}, valid for an hour.</>}
            build={async (st, setup) => st.build("oracle-publish", await setup.publishPriceParts(st, setup.priceFrom(usd, m.oracleScale)))} />
        </section>
      );
    }
    case "risk": {
      const risky = s.loans.filter((l) => l.state === "liquidatable");
      if (risky.length === 0) return <p className="card note">No loan is past the liquidation line{s.price?.fresh ? "" : ", and the price is stale"}.</p>;
      return (
        <section className="card">
          <h3>Can be liquidated</h3>
          <p className="hint">The buyer pays the collateral&apos;s value less the {percent(m.liquidationDiscountBps)} discount: the debt goes to the pool, the rest to the borrower. The buyer must be an enabled holder to receive {t.collateral.ticker}.</p>
          {risky.map((l) => {
            const split = splitLiquidation(sale(l.collateralQty, s.price?.price ?? 0n, m), l.debt);
            return (
              <div className="sub" key={l.id}>
                <h4>{loanName(l)} <Health state={l.state} /></h4>
                <Bar token={t.stable} parts={[{ name: "To the pool", value: split.toPool, tone: "accent" }, { name: "Back to the borrower", value: split.surplus, tone: "ok" }, { name: "Shortfall", value: split.shortfall, tone: "bad" }]} />
                <Stats>
                  <Stat label="The buyer pays" value={amount(split.toPool + split.surplus, t.stable)} />
                  <Stat label="The buyer receives" value={amount(l.collateralQty, t.collateral)} />
                  <Stat label="Debt against value" value={percent(l.ltvBps)} />
                </Stats>
                <Sign need="holder" label="Liquidate" problem={s.price?.fresh ? null : "The price is stale"} summary={<>You pay {amount(split.toPool + split.surplus, t.stable)} and receive {amount(l.collateralQty, t.collateral)} at your PLB address.</>} build={(st) => st.liquidate(l.out)} />
              </div>
            );
          })}
        </section>
      );
    }
    case "reserve": {
      if (!p) return noPool;
      const behind = p.rateBpsYear !== m.rateBpsYear || p.feeBps !== m.feeBps;
      const take = p.reserve < p.cash ? p.reserve : p.cash;
      return (
        <section className="card">
          <h3>Rate and fee</h3>
          <Stats>
            <Stat label="Pool rate" value={percent(p.rateBpsYear)} caption={behind ? `Settings say ${percent(m.rateBpsYear)}: sync` : "matches the settings"} />
            <Stat label="Fee reserve" value={amount(p.reserve, t.stable)} caption={`${percent(p.feeBps)} of the interest; absorbs bad debt first`} />
          </Stats>
          <div className="sub"><h4>Sync</h4><Sign label="Sync the pool" problem={behind ? null : "The pool already runs the settings' rate"} summary={behind && <>Accrues interest at the old rate up to now, then switches the pool to {percent(m.rateBpsYear)} and a {percent(m.feeBps)} fee.</>} build={(st) => st.sync()} /></div>
          <div className="sub"><h4>Collect</h4><Sign label="Collect the fee" problem={take > 0n ? null : "Nothing to collect yet"} summary={take > 0n && <>Sends {amount(take, t.stable)} from the pool to the treasury.</>} build={(st) => st.collect()} /></div>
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
  const nextId = useRef(1);
  const end = useRef<HTMLDivElement>(null);

  const snapshot = market.status === "live" ? market.snapshot : null;
  const me = snapshot?.wallet ?? null;
  const mine = snapshot && me ? snapshot.loans.filter((loan) => loan.ownerKey === me.keyHash) : [];
  const list = suggestions({
    view, installed: wallet.installed, connected, networkId, market: snapshot !== null, pool: Boolean(snapshot?.pool),
    holder: Boolean(me?.roles.holder), hasStable: Boolean(me && me.stable > 0n), hasCollateral: Boolean(me && me.collateral > 0n), hasShares: Boolean(me && me.shares > 0n),
    loans: mine.map(({ id, state }) => ({ id, state })),
  });

  useEffect(() => { if (items.length > 0) end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [items]);

  const add = (...fresh: NewItem[]) => setItems((old) => [...old, ...fresh.map((item) => ({ ...item, id: nextId.current++ }) as Item)]);
  // A signed action is on-chain: say so in the thread.
  const onDone = (label: string, hash: string) => add({ role: "agent", kind: "done", label, hash });
  const open = (ref: CardRef, said: string) => add({ role: "user", kind: "text", text: said }, { role: "agent", kind: "card", ref });

  function pick(suggestion: Suggestion) {
    if (suggestion.kind === "connect") return void wallet.connect();
    if (suggestion.kind === "notice") return add({ role: "agent", kind: "note", text: "LintelMoney runs on Cardano preprod. In Lace, open Settings, Network, and choose Preprod, then reconnect." });
    if (suggestion.kind === "card") open(suggestion.ref, suggestion.label);
  }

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
          {item.kind === "card" && <Card item={item.ref} open={open} />}
          {item.kind === "done" && <p className="card note done"><strong>{item.label}: done.</strong> It is on-chain (<TxLink hash={item.hash} />) and your balances are updated.</p>}
        </div>
      ))}
      <div className="foot">
        <ul className="chips" aria-label="Actions">
          {list.map((suggestion) => {
            const reason = suggestion.kind === "card" ? suggestion.disabled : undefined;
            const body = <><Icon name={suggestion.id} /><span className="task-text"><b>{suggestion.label}</b>{reason && <small>{reason}</small>}</span></>;
            return (
              <li key={suggestion.id}>
                {suggestion.kind !== "link" ? <button className={`chip task ${suggestion.kind === "card" ? "" : "wallet"}`} onClick={() => pick(suggestion)} disabled={Boolean(reason) || wallet.status === "connecting"} title={reason}>{body}</button>
                  : suggestion.href.startsWith("http") ? <a className="chip task wallet" href={suggestion.href} target="_blank" rel="noreferrer">{body}</a>
                  : <Link className="chip task" href={suggestion.href}>{body}</Link>}
              </li>
            );
          })}
          {!fresh && <li><button className="chip quiet" onClick={() => setItems([])}>New session</button></li>}
        </ul>
      </div>
      <div ref={end} />
    </div>
    </DoneContext.Provider>
  );
}
