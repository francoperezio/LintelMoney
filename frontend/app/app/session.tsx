"use client";

import { useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { MAX_CARDS, suggestions, type CardRef, type View } from "../../lib/actions";
import { formatUnits, marketHoldings, parseUnits, short } from "../../lib/assets";
import { cardsOf, debtLimit, lineAvailable, type Credential, type Line, type LineCard, type MarketColumn, type MarketSettings, type MarketSnapshot, type Stocky, type Token } from "../../lib/market";
import { maxWithdrawCollateral, planOptions, sharesFor, splitLiquidation, sale, stopPrice, withdrawalFor } from "../../lib/quote";
import { useWallet } from "../../lib/wallet";
import { Icon } from "./icons";
import { amount, DoneContext, Dots, Health, percent, Sign, TxLink, useApp } from "./shell";

// One screen is one session, new every time it opens. On top, what that actor
// needs at a glance; below, its task buttons and the one card they open, drawn
// by the browser from the market snapshot.

const SCREEN: Record<View, { ask: string; lead: string }> = {
  user: { ask: "How much do you want to spend?", lead: "Lock part of your savings and get a dollar line. Split it into allowances with a monthly limit each." },
  provider: { ask: "What do you want to do with your dollars?", lead: "Deposit USDrf into a market's pool, earn the interest its lines pay, withdraw any time there is cash." },
  issuer: { ask: "What do you want to do as the issuer?", lead: "Create an asset, mint it, send it, and choose who may hold it. One holder list covers every asset." },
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
const lineName = (line: Line) => <>Line <span className="mono">{short(line.id, 6, 4)}</span></>;
const whole = (q: bigint, t: Token) => amount(q, t).split(" ")[0];
const units = (text: string, t: Token) => parseUnits(text, t.decimals) ?? 0n;
const time = (ms: number) => new Date(ms).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
/** A feed price (USDrf base units per tXAU base unit, times the scale) as USDrf per whole tXAU. */
const perToken = (s: MarketSnapshot, feedPrice: bigint) => (feedPrice * 10n ** BigInt(s.tokens.collateral.decimals)) / s.settings.current.oracleScale;

function LineChart({ line, s }: { line: Line; s: MarketSnapshot }) {
  return <Bar token={s.tokens.stable} total={larger(line.value, line.debt)} mark={{ name: "Spending stops past", value: debtLimit(s, line.collateralQty) }} parts={[{ name: "Debt", value: line.debt, tone: line.state === "healthy" ? "accent" : "bad" }]} />;
}

const KEY = /^[0-9a-f]{56}$/;
const ADDRESS = /^addr_test1[0-9a-z]+$/;
/** An allowance holder as an address (or a key hash); the card is bound to its payment key. */
const holderOk = (text: string) => KEY.test(text.trim()) || ADDRESS.test(text.trim());
async function holderOf(text: string): Promise<Credential> {
  const t = text.trim();
  if (KEY.test(t)) return { kind: "key", hash: t };
  const { deserializeAddress } = await import("@meshsdk/core");
  const a = deserializeAddress(t);
  return a.pubKeyHash ? { kind: "key", hash: a.pubKeyHash } : { kind: "script", hash: a.scriptHash };
}
/** How far the price can fall from today before it reaches `to`, in bps. */
const fallBps = (today: bigint, to: bigint) => (today > to ? ((today - to) * 10_000n) / today : 0n);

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
  return <Stat label={`Price of ${t.collateral.ticker}`} value={whole(perToken(s, s.price.price), t.stable)} caption={s.price.fresh ? `${t.stable.ticker}, published ${time(s.price.created)}` : "Stale: payments and liquidations wait for a new price"} />;
}

// What each actor sees above the chat.

/** Collateral the line can take out and still lend its whole credit limit at today's price. */
const takeOut = (s: MarketSnapshot, line: Line) => (s.price ? maxWithdrawCollateral(line.creditLimit, line.collateralQty, s.price.price, s.settings.current) : 0n);
/** The first line the wallet owns: the user screen is about one line. */
const myLine = (s: MarketSnapshot) => s.lines.find((line) => line.ownerKey === s.wallet?.keyHash);

/** A token and what it does for you, one row of the money and assets cards. */
const TokenRow = ({ name, qty, role, tone }: { name: string; qty: ReactNode; role: string; tone?: string }) => (
  <div className="item"><span><b>{name}</b> <span className="hint">{qty}</span></span><small className={tone}>{role}</small></div>
);

/** The line's owner: its health, the money (the line and the dollars in the wallet) apart from the assets. */
function Owner({ s }: { s: MarketSnapshot }) {
  const t = s.tokens, me = s.wallet, line = myLine(s);
  const dash = (q: bigint | undefined) => (line && q !== undefined ? whole(q, t.stable) : "—");
  return (
    <>
      <header className="title"><h1>My line</h1>{line && <Health state={line.state} />}</header>
      {line && line.state !== "healthy" && <p className="alert" role="alert"><strong>{line.state === "liquidatable" ? "The collateral can be sold." : "Spending stopped."}</strong> {t.collateral.ticker} fell. Repay a part or add collateral{line.state === "liquidatable" ? " before someone buys it at a discount" : " and spending works again"}.</p>}
      {!me ? <p className="hint">Connect Lace to see your line, your money and your assets.</p> : (
        <div className="duo">
          <section className="card" aria-label="Money">
            <h2>Money</h2>
            <Stats>
              <Stat label="Can spend" value={dash(line && lineAvailable(s, line))} />
              <Stat label="Owed" value={dash(line?.debt)} />
              <Stat label="Limit" value={dash(line?.creditLimit)} />
            </Stats>
            <div className="sub">
              <TokenRow name={t.stable.ticker} qty={whole(me.stable, t.stable)} role="In your wallet" tone="ok" />
            </div>
          </section>
          <section className="card" aria-label="Assets">
            <h2>Assets</h2>
            <TokenRow name={t.collateral.ticker} qty={`${line ? whole(line.collateralQty, t.collateral) : 0} locked · ${whole(me.collateral, t.collateral)} free`}
              role={!me.roles.holder ? "Not enabled by the issuer yet" : s.price ? `${line ? "Backs the line" : "Can back a line"} · ${whole(perToken(s, s.price.price), t.stable)} each` : "No price yet"} tone="accent" />
          </section>
        </div>
      )}
    </>
  );
}

/** One market of the Liquidity screen: one datum per line. */
function MarketCol({ m, t }: { m: MarketColumn; t: Token }) {
  const p = m.pool;
  const item = (label: string, value: ReactNode) => <div className="item"><small>{label}</small><b>{value}</b></div>;
  return (
    <section className="card" aria-label={`${m.ticker} market`}>
      <h3>{m.ticker}</h3>
      {!p ? <p className="hint">No pool yet</p> : <>
        {item("Deposit APY", percent(p.supplyRateBps))}
        {item("Borrow rate", percent(p.rateBpsYear))}
        {item("Lent", `${whole(p.borrowed, t)} of ${whole(p.cash + p.borrowed, t)}`)}
        <div className="chart" role="img" aria-label={`${percent(p.utilizationBps)} lent`}><div className="track thin"><i className="accent" style={{ width: `${Number(p.utilizationBps) / 100}%` }} /></div></div>
        {item("Cash available", whole(p.cash, t))}
        {item("Share value", whole(p.shareValue, t))}
        {m.shares > 0n && item("Your position", `${whole(m.shares, m.share)} shares · ${whole(withdrawalFor(m.shares, p.datum, p.cash), t)} ${t.ticker}`)}
      </>}
    </section>
  );
}

/** The market a deposit or withdrawal acts on. */
function MarketPick({ s, value, set }: { s: MarketSnapshot; value: string; set: (v: string) => void }) {
  return <label>Market<select value={value} onChange={(e) => set(e.target.value)}>{s.markets.map((m, i) => <option key={m.ticker} value={i} disabled={!m.pool}>{m.ticker}</option>)}</select></label>;
}

/** One pill per card on the line; each opens that card. */
function CardPills({ open }: { open: (ref: CardRef, said: string) => void }) {
  const { market } = useApp();
  const s = market.status === "live" ? market.snapshot : null;
  const line = s && myLine(s);
  if (!s || !line?.cards.length) return null;
  const t = s.tokens.stable;
  return (
    <Rows title="Allowances" items={line.cards} empty="" row={(c) => {
      const ix = line.cards.indexOf(c);
      return (
        <button key={ix} className="row pill" onClick={() => open({ card: "cards", id: line.id, ix }, `Allowance ${ix + 1}`)}>
          <span className="mono" title={c.holder.hash}>{short(c.holder.hash, 8, 4)}</span>
          <span className="hint">{c.frozen ? "Frozen" : `${whole(c.available, t)} of ${whole(c.limit, t)} left`}</span>
        </button>
      );
    }} />
  );
}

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
  const openLine = (line: Line) => (
    <button key={line.id} className="row" onClick={() => open({ card: "line", id: line.id }, `How is line ${short(line.id, 6, 0)} doing?`)}>
      <span className="mono">{short(line.id, 6, 4)}</span>
      <span className="num">{amount(line.debt, t.stable)} owed</span>
      <span className="hint">{amount(lineAvailable(s, line), t.stable)} left of {amount(line.creditLimit, t.stable)}</span>
      <Health state={line.state} />
    </button>
  );
  if (view === "user") {
    // The owner's line, the allowances the wallet holds, or both; with neither, the line's starting state.
    const held = me ? cardsOf(s, me.keyHash) : [];
    return (
      <>
        {(myLine(s) || !held.length) && <Owner s={s} />}
        {held.length > 0 && (
          <Stats>
            {held.map(({ line, ix, card }) => (
              <Stat key={`${line.id}:${ix}`} label={`Allowance ${ix + 1} · line ${short(line.id, 6, 0)}`} value={card.frozen ? "Frozen" : amount(card.available, t.stable)}
                caption={card.frozen ? "Ask the line owner to unfreeze it" : `left to spend · ${whole(card.spentNow, t.stable)} of ${whole(card.limit, t.stable)} spent this month`} />
            ))}
          </Stats>
        )}
      </>
    );
  }
  if (view === "provider") {
    return (
      <>
        <header className="title"><h1>Markets</h1>{me && <span className="hint">{amount(me.stable, t.stable)} in your wallet</span>}</header>
        <div className="trio">{s.markets.map((m) => <MarketCol key={m.ticker} m={m} t={t.stable} />)}</div>
      </>
    );
  }
  if (view === "issuer") {
    const pending = s.holders.pending;
    return (
      <>
        <header className="title"><h1>Assets</h1></header>
        {!me?.roles.issuer && <p className="hint">Read only: connect the issuer wallet to create, mint or transfer.</p>}
        <section className="card" aria-label="Assets of the issuer">
          <h2>Assets of the issuer</h2>
          <div className="scroll">
            <table>
              <thead><tr><th>Asset</th><th>Policy</th><th className="num">Decimals</th><th className="num">Supply</th><th className="num">You hold</th></tr></thead>
              <tbody>{s.assets.map(({ asset, supply, held }) => (
                <tr key={asset.unit}>
                  <td>{asset.ticker} {asset.unit === t.collateral.unit && <span className="tag">Market collateral</span>}</td>
                  <td className="mono" title={asset.policy}>{short(asset.policy, 8, 6)}</td>
                  <td className="num">{asset.decimals}</td>
                  <td className="num">{supply === null ? "—" : whole(supply, asset)}</td>
                  <td className="num">{me ? whole(held, asset) : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
        <section className="card" aria-label="Holders">
          <h2>Holders (KYC)</h2>
          <p className="hint">One list for every asset above: only these credentials may hold them.</p>
          <ul className="list">{s.holders.current.map((holder) => <li key={holder} className="mono" title={holder}>{short(holder, 16, 8)}</li>)}</ul>
          {pending && <p className="hint">Pending: {pending.holders.length} holders, can be applied from {time(pending.applyAfter)}.</p>}
        </section>
      </>
    );
  }
  const risky = s.lines.filter((line) => line.state === "liquidatable");
  return (
    <>
      <Stats>
        <Stat label="Pool" value={p ? whole(p.cash + p.borrowed, t.stable) : "Not created"} caption={p ? `${whole(p.cash, t.stable)} in cash, ${percent(p.rateBpsYear)} a year` : "Create the market below"} />
        <Stat label="Can be liquidated" value={risky.length} caption={risky.length ? "Listed below" : "Every line is above the threshold"} />
        <Stat label="Fee reserve" value={p ? whole(p.reserve, t.stable) : "—"} caption={t.stable.ticker} />
        <PriceStat s={s} />
      </Stats>
      <Rows title="Every line" items={s.lines} empty="No open line." row={openLine} />
    </>
  );
}

// The cards the tasks open.

const SETTINGS: [string, keyof MarketSettings, "pct" | "ms"][] = [
  ["Borrow rate a year", "rateBpsYear", "pct"],
  ["Protocol fee, of interest", "feeBps", "pct"],
  ["Borrow limit (max LTV)", "maxLtvBps", "pct"],
  ["Liquidation threshold", "liquidationThresholdBps", "pct"],
  ["Liquidation discount", "liquidationDiscountBps", "pct"],
  ["Oldest price accepted", "oracleMaxAgeMs", "ms"],
];
const showSetting = (s: MarketSettings, key: keyof MarketSettings, kind: "pct" | "ms") => (kind === "pct" ? percent(s[key] as bigint) : `${Number(s[key]) / 60_000} minutes`);

/** How much to lock for a line, and at what prices the cards stop and the collateral is sold. */
function Plan({ s, open }: { s: MarketSnapshot; open: (ref: CardRef, said: string) => void }) {
  const t = s.tokens, me = s.wallet, m = s.settings.current;
  const [form, set] = useForm({ line: "1,000" });
  if (!s.price) return <p className="card note">There is no price for {t.collateral.ticker} yet, so there is nothing to plan.</p>;
  const today = s.price.price;
  const line = units(form.line, t.stable);
  const { options, recommended } = planOptions(line, [{ name: t.collateral.ticker, held: me?.collateral ?? 0n, price: today, settings: m }]);
  const o = recommended ?? options[0];
  const qty = whole(o.qty, t.collateral).replace(/,/g, "");
  return (
    <section className="card">
      <h3>Open a line · 1. How much to spend</h3>
      <p>Say how much you want to spend in total. We work out how much {t.collateral.ticker} to lock so it is safe: half its value backs the line.</p>
      <div className="fields"><Field label={`Line (${t.stable.ticker})`} value={form.line} set={set("line")} /></div>
      {line > 0n && (
        <>
          <Stats>
            <Stat label="Lock" value={amount(o.qty, t.collateral)} caption={me ? `You have ${amount(me.collateral, t.collateral)}` : undefined} />
            <Stat label="Spending stops if it falls to" value={amount(perToken(s, o.stopPrice), t.stable)} caption={`a fall of ${percent(fallBps(today, o.stopPrice))}, with the line fully used`} />
            <Stat label="Sold if it falls to" value={amount(perToken(s, o.liquidationPrice), t.stable)} caption={`a fall of ${percent(fallBps(today, o.liquidationPrice))}`} />
            <Stat label="Cost if fully used" value={amount(o.costYear, t.stable)} caption={`a year, at ${percent(m.rateBpsYear)}. Nothing spent, nothing owed`} />
          </Stats>
          {!o.enough && <p className="hint">You do not hold that much {t.collateral.ticker} yet: get verified to receive some, or plan a smaller line.</p>}
          <div className="actions"><button className="primary" disabled={!o.enough} onClick={() => open({ card: "open", fill: { qty, limit: form.line } }, `Open a line of ${form.line} ${t.stable.ticker}`)}>Open this line</button></div>
        </>
      )}
    </section>
  );
}

type Row = { holder: string; limit: string; frozen: boolean; /** Index in the line's datum; unset for a new card. */ was?: number };

/** The editable card list shared by opening a line and managing it. */
function CardRows({ rows, setRows, t, line, only }: { rows: Row[]; setRows: (r: Row[]) => void; t: Token; line?: Line; /** Draw only this card of the line. */ only?: number }) {
  const edit = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="sub">
      <h4>Allowances</h4>
      <p className="hint">One per person: paste the address they copy from their Lace (Settings, Copy my address). The limit renews every 30 days.</p>
      {only !== undefined && !rows.some((r) => r.was === only) && <p className="hint">Removed: save to take it off the line.</p>}
      {rows.map((r, i) => {
        if (only !== undefined && r.was !== only) return null;
        const now = r.was !== undefined ? line?.cards[r.was] : undefined;
        return (
          <div className="fields" key={i}>
            {now ? <label>Allowance {i + 1}<span className="mono" title={now.holder.hash}>{short(now.holder.hash, 8, 4)} · {whole(now.spentNow, t)} spent</span></label>
              : <Field label={`Allowance ${i + 1}: address`} mode="text" value={r.holder} set={(v) => edit(i, { holder: v })} />}
            <Field label={`Monthly limit (${t.ticker})`} value={r.limit} set={(v) => edit(i, { limit: v })} />
            {line && <label><input type="checkbox" checked={r.frozen} onChange={(e) => edit(i, { frozen: e.target.checked })} /> Frozen</label>}
            <div className="actions"><button onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button></div>
          </div>
        );
      })}
      {only === undefined && <div className="actions"><button disabled={rows.length >= MAX_CARDS} onClick={() => setRows([...rows, { holder: "", limit: "", frozen: false }])}>Add an allowance</button>{rows.length >= MAX_CARDS && <span className="hint">{MAX_CARDS} allowances at most</span>}</div>}
    </div>
  );
}

const rowsProblem = (rows: Row[], t: Token) => {
  const i = rows.findIndex((r) => (r.was === undefined && !holderOk(r.holder)) || parseUnits(r.limit, t.decimals) === null);
  if (i < 0) return null;
  return rows[i].was === undefined && !holderOk(rows[i].holder) ? `Allowance ${i + 1}: paste a preprod address` : `Allowance ${i + 1}: type a monthly limit`;
};

function OpenLine({ s, fill }: { s: MarketSnapshot; fill?: Record<string, string> }) {
  const t = s.tokens, me = s.wallet;
  const [form, set] = useForm({ qty: fill?.qty ?? "1", limit: fill?.limit ?? "1,000" });
  const [rows, setRows] = useState<Row[]>([{ holder: "", limit: "", frozen: false }]);
  const qty = units(form.qty, t.collateral), limit = units(form.limit, t.stable);
  const backs = debtLimit(s, qty);
  const problem = qty <= 0n ? "Type how much to lock" : me && qty > me.collateral ? `You hold ${amount(me.collateral, t.collateral)}` : limit <= 0n ? "Type the line's total" : rowsProblem(rows, t.stable);
  return (
    <section className="card">
      <h3>Open a line · 2. Lock and give allowances</h3>
      <p>Your {t.collateral.ticker} moves into the line&apos;s vault and stays yours. Nothing is owed until an allowance pays; then interest runs only on what was spent.</p>
      <div className="fields">
        <Field label={`Lock (${t.collateral.ticker})`} value={form.qty} set={set("qty")} />
        <Field label={`Line total (${t.stable.ticker})`} value={form.limit} set={set("limit")} />
      </div>
      {qty > 0n && limit > backs && <p className="hint">At today&apos;s price this {t.collateral.ticker} backs {amount(backs, t.stable)}: spending stops there, before the line total.</p>}
      <CardRows rows={rows} setRows={setRows} t={t.stable} />
      {me && !me.roles.holder && <p className="hint">Only wallets the issuer enabled can lock {t.collateral.ticker}: get verified first.</p>}
      <Sign need="holder" label="Open the line" problem={problem}
        summary={!problem && <>Locks {amount(qty, t.collateral)} and opens a line of {amount(limit, t.stable)} with {rows.length} allowance{rows.length === 1 ? "" : "s"}.</>}
        build={async (st) => st.openLine({
          collateralQty: qty, creditLimit: limit,
          cards: await Promise.all(rows.map(async (r) => ({ holder: await holderOf(r.holder), limit: units(r.limit, t.stable) }))),
        })} />
    </section>
  );
}

/** The line at a glance and the statement of every card. */
function LineStatus({ line, s }: { line: Line; s: MarketSnapshot }) {
  const t = s.tokens;
  return (
    <section className="card">
      <h3>{lineName(line)} <Health state={line.state} /></h3>
      {line.state !== "healthy" && <p>{line.state === "liquidatable" ? "The debt is past the liquidation line: anyone may buy the collateral at a discount now." : "Spending stopped: at today's price the collateral backs less than the debt."} Repaying a part or adding collateral brings it back.</p>}
      <LineChart line={line} s={s} />
      <Stats>
        <Stat label="Owed" value={amount(line.debt, t.stable)} caption={`grows at ${s.pool ? percent(s.pool.rateBpsYear) : "the market rate"} a year`} />
        <Stat label="Left to spend" value={amount(lineAvailable(s, line), t.stable)} caption={`line total ${amount(line.creditLimit, t.stable)}`} />
        <Stat label="Locked" value={amount(line.collateralQty, t.collateral)} caption={`worth ${amount(line.value, t.stable)}`} />
        <Stat label="Spending stops at" value={line.debt ? amount(perToken(s, line.stopPrice), t.stable) : "—"} caption={line.debt ? `sold at ${amount(perToken(s, line.liquidationPrice), t.stable)} per ${t.collateral.ticker}` : "Nothing owed"} />
      </Stats>
      <div className="sub">
        <h4>Statement, this period</h4>
        {line.cards.length === 0 ? <p className="hint">No allowances on this line.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>Allowance</th><th>Holder</th><th className="num">Limit</th><th className="num">Spent</th><th className="num">Left</th><th /></tr></thead>
              <tbody>{line.cards.map((c, i) => (
                <tr key={i}><td>{i + 1}</td><td className="mono" title={c.holder.hash}>{short(c.holder.hash, 8, 4)}</td><td className="num">{whole(c.limit, t.stable)}</td><td className="num">{whole(c.spentNow, t.stable)}</td><td className="num">{whole(c.available, t.stable)}</td><td>{c.frozen && <span className="tag warn">Frozen</span>}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="hint">An allowance&apos;s period lasts {Number(line.periodMs / 86_400_000n)} days and starts again on its first payment after that.</p>
      </div>
    </section>
  );
}

/** The line's total and its cards; `ix` draws one card only, `give` starts with a new one. */
function ManageCards({ line, s, ix, give }: { line: Line; s: MarketSnapshot; ix?: number; give?: boolean }) {
  const t = s.tokens, me = s.wallet;
  const dec = t.stable.decimals;
  const [limit, setLimit] = useState(formatUnits(line.creditLimit, dec));
  const [rows, setRows] = useState<Row[]>([...line.cards.map((c, i) => ({ holder: c.holder.hash, limit: formatUnits(c.limit, dec), frozen: c.frozen, was: i })), ...(give && line.cards.length < MAX_CARDS ? [{ holder: "", limit: "", frozen: false }] : [])]);
  const credit = units(limit, t.stable);
  const same = credit === line.creditLimit && rows.length === line.cards.length
    && rows.every((r, i) => r.was === i && units(r.limit, t.stable) === line.cards[i].limit && r.frozen === line.cards[i].frozen);
  const problem = me?.keyHash !== line.ownerKey ? "Only the line's owner changes its allowances" : parseUnits(limit, dec) === null ? "Type the line's total" : rowsProblem(rows, t.stable) ?? (same ? "Change something first" : null);
  return (
    <section className="card">
      <h3>{ix === undefined ? <>Allowances of {lineName(line)}</> : `Allowance ${ix + 1}`}</h3>
      {ix === undefined && <div className="fields"><Field label={`Line total (${t.stable.ticker})`} value={limit} set={setLimit} /></div>}
      <CardRows rows={rows} setRows={setRows} t={t.stable} line={line} only={ix} />
      <Sign label="Save the allowances" problem={problem}
        summary={!problem && <>Saves {rows.length} allowance{rows.length === 1 ? "" : "s"} and a line total of {amount(credit, t.stable)}. A frozen allowance cannot pay until you unfreeze it.</>}
        build={async (st) => st.manageLine(line.out, {
          creditLimit: credit,
          cards: await Promise.all(rows.map(async (r): Promise<LineCard> => {
            const cap = units(r.limit, t.stable);
            return r.was !== undefined ? { ...line.datum.cards[r.was], limit: cap, frozen: r.frozen } : { holder: await holderOf(r.holder), limit: cap, spent: 0n, periodStart: 0n, frozen: r.frozen };
          })),
        })} />
    </section>
  );
}

function Repay({ line, s }: { line: Line; s: MarketSnapshot }) {
  const t = s.tokens;
  const [form, set] = useForm({ pay: "" });
  const pay = units(form.pay, t.stable);
  const all = pay === line.debt;
  return (
    <section className="card">
      <h3>Repay {lineName(line)}</h3>
      <p>Owed now: {amount(line.debt, t.stable)}. The line stays open, with the same {t.collateral.ticker}.</p>
      <div className="fields"><Field label={`Amount (${t.stable.ticker})`} value={form.pay} set={set("pay")} /></div>
      <div className="actions"><button onClick={() => set("pay")(formatUnits(line.debt, t.stable.decimals))}>Repay all</button></div>
      <Sign label={all ? "Repay all" : "Repay"} problem={pay <= 0n ? "Type an amount" : pay > line.debt ? "That is more than what is owed" : null}
        summary={pay > 0n && pay <= line.debt && <>Pays {amount(pay, t.stable)} into the pool. {all ? "Nothing will be owed." : `About ${amount(line.debt - pay, t.stable)} left.`} Interest keeps running until you sign, so “Repay all” reads the debt again when it builds.</>}
        build={(st) => st.repay(line.out, all ? "all" : pay)} />
    </section>
  );
}

function Collateral({ line, s, fill }: { line: Line; s: MarketSnapshot; fill?: Record<string, string> }) {
  const t = s.tokens, me = s.wallet, m = s.settings.current;
  const [form, set] = useForm({ add: "", take: "", ...fill });
  const add = units(form.add, t.collateral), take = units(form.take, t.collateral);
  const stop = (qty: bigint) => (line.debt ? <> Spending then stops at {amount(perToken(s, stopPrice(line.debt, qty, m)), t.stable)} per {t.collateral.ticker}.</> : null);
  const owner = me?.keyHash === line.ownerKey;
  return (
    <section className="card">
      <h3>Collateral of {lineName(line)}</h3>
      <Stats><Stat label="Locked" value={amount(line.collateralQty, t.collateral)} caption={`worth ${amount(line.value, t.stable)}`} /><Stat label="Can take back" value={amount(line.freeCollateral, t.collateral)} caption="at today's price, with spending still working" /></Stats>
      <div className="sub">
        <h4>Add</h4>
        <div className="fields"><Field label={`Quantity (${t.collateral.ticker})`} value={form.add} set={set("add")} /></div>
        <Sign need="holder" label="Add collateral" problem={add <= 0n ? "Type a quantity" : me && add > me.collateral ? `You hold ${amount(me.collateral, t.collateral)}` : null}
          summary={add > 0n && <>Locks {amount(add, t.collateral)} more.{stop(line.collateralQty + add)}</>}
          build={(st) => st.addCollateral(line.out, add)} />
      </div>
      <div className="sub">
        <h4>Take back</h4>
        <div className="fields"><Field label={`Quantity (${t.collateral.ticker})`} value={form.take} set={set("take")} /></div>
        <Sign need="holder" label="Take collateral" problem={!owner ? "Only the line's owner takes collateral" : take <= 0n ? "Type a quantity" : take > line.freeCollateral ? `At most ${amount(line.freeCollateral, t.collateral)}` : s.price?.fresh ? null : "The price is old: wait for a new one"}
          summary={take > 0n && take <= line.freeCollateral && <>Returns {amount(take, t.collateral)} to your wallet.{stop(line.collateralQty - take)}</>}
          build={(st) => st.withdrawCollateral(line.out, take)} />
      </div>
    </section>
  );
}

function Close({ line, s }: { line: Line; s: MarketSnapshot }) {
  const t = s.tokens;
  return (
    <section className="card">
      <h3>Close {lineName(line)}</h3>
      <p>Spending stops for good and the {amount(line.collateralQty, t.collateral)} come back to your wallet.</p>
      <Sign label="Close the line" problem={s.wallet?.keyHash !== line.ownerKey ? "Only the line's owner closes it" : line.debt > 0n ? `Repay the ${amount(line.debt, t.stable)} owed first` : null}
        build={(st) => st.closeLine(line.out)} />
    </section>
  );
}

/** The member's card: what it can spend now, and a payment. */
function Pay({ line, ix, s }: { line: Line; ix: number; s: MarketSnapshot }) {
  const t = s.tokens;
  const card = line.cards[ix];
  const [form, set] = useForm({ amount: "", to: "" });
  if (!card) return <p className="card note">That allowance is no longer on the line.</p>;
  const pay = units(form.amount, t.stable), to = form.to.trim();
  const problem = card.frozen ? "The owner froze this allowance" : pay <= 0n ? "Type an amount"
    : pay > card.available ? (s.price?.fresh ? `You can spend ${amount(card.available, t.stable)} now` : "Payments are paused until the price updates")
    : to && !ADDRESS.test(to) ? "That is not a preprod address" : null;
  return (
    <section className="card">
      <h3>Allowance {ix + 1} {card.frozen && <span className="tag warn">Frozen</span>}</h3>
      <Stats>
        <Stat label="You can spend now" value={amount(card.available, t.stable)} />
        <Stat label="Spent this month" value={amount(card.spentNow, t.stable)} caption={`of ${amount(card.limit, t.stable)}`} />
      </Stats>
      <div className="fields">
        <Field label={`Amount (${t.stable.ticker})`} value={form.amount} set={set("amount")} />
        <Field label="Pay to: the shop's payment partner address (blank: your own wallet)" mode="text" value={form.to} set={set("to")} />
      </div>
      <p className="hint">Paying by a local QR code comes with the payment partner. For now, paste the address that receives the dollars.</p>
      <Sign label="Pay" problem={problem}
        summary={!problem && <>Sends {amount(pay, t.stable)} to {to ? <span className="mono">{short(to, 10, 6)}</span> : "your wallet"}. It shows on the line owner&apos;s statement.</>}
        build={(st) => st.spend(line.out, ix, pay, to || undefined)} />
    </section>
  );
}

function Card({ item, open }: { item: CardRef; open: (ref: CardRef, said: string) => void }) {
  const wallet = useWallet();
  const { market } = useApp();
  // Withdraw starts on the first market the wallet holds shares of; deposit on the first market.
  const held = market.status === "live" ? market.snapshot.markets.findIndex((m) => m.shares > 0n) : -1;
  const [form, set] = useForm({ market: String(item.card === "withdraw" && held > 0 ? held : 0), faucet: "100,000", deposit: "10,000", shares: "", holder: "", mintTo: "", mintQty: "100", ticker: "", decimals: "6", sendTo: "", sendQty: "", seed: "100", usd: "", ...Object.fromEntries(SETTINGS.map(([, key]) => [key, ""])) });
  const [quote, setQuote] = useState<string | null>(null);

  if (market.status !== "live") return <p className="card note">{market.status === "error" ? market.reason : "No market is deployed on preprod, so there is nothing to show yet."}</p>;
  const s = market.snapshot, t = s.tokens, me = s.wallet, p = s.pool, m = s.settings.current;
  const noPool = <p className="card note">The operator has not created the market&apos;s pool yet.</p>;
  if (item.card === "assets") {
    const known = new Map([[t.stable.unit, t.stable], [t.collateral.unit, t.collateral], [t.share.unit, t.share]]);
    const held = marketHoldings(wallet.holdings, [...known.keys()]);
    return (
      <section className="card">
        <h3>What your wallet holds</h3>
        {held.length === 0 && !me ? <p className="hint">{wallet.status === "connected" ? "Nothing on this network." : "Connect Lace to list what your wallet holds."}</p> : (
          <table>
            <thead><tr><th>Asset</th><th className="num">Amount</th><th>Policy</th></tr></thead>
            <tbody>
              {held.map((h) => { const k = known.get(h.unit); return <tr key={h.unit}><td>{k?.ticker ?? h.name}</td><td className="num">{k ? formatUnits(h.quantity, k.decimals) : h.display}</td><td className="mono">{h.policyId ? short(h.policyId, 8, 6) : "native"}</td></tr>; })}
              {me && <tr><td>{t.collateral.ticker} (at the PLB, not listed by Lace)</td><td className="num">{whole(me.collateral, t.collateral)}</td><td className="mono">{short(t.collateral.unit, 8, 6)}</td></tr>}
            </tbody>
          </table>
        )}
      </section>
    );
  }
  const line = s.lines.find((l) => l.id === item.id || l.ref === item.id);
  const gone = <p className="card note">That line is no longer open.</p>;

  switch (item.card) {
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
    case "deposit": {
      const ix = Number(form.market), mp = s.markets[ix]?.pool;
      if (!mp) return noPool;
      const qty = units(form.deposit, t.stable);
      const shares = qty > 0n ? sharesFor(qty, mp.datum, mp.cash) : 0n;
      return (
        <section className="card">
          <h3>Deposit {t.stable.ticker}</h3>
          <div className="fields"><MarketPick s={s} value={form.market} set={set("market")} /><Field label={`Amount (${t.stable.ticker})`} value={form.deposit} set={set("deposit")} /></div>
          <Sign label="Deposit" market={ix} problem={qty <= 0n ? "Type an amount" : me && qty > me.stable ? `You hold ${amount(me.stable, t.stable)}` : shares <= 0n ? "Too small to buy a share" : null}
            summary={shares > 0n && <>Sends {amount(qty, t.stable)} to the {s.markets[ix].ticker} pool for about {whole(shares, t.share)} shares at {amount(mp.shareValue, t.stable)} each. {percent(mp.supplyRateBps)} a year at today&apos;s rate.</>}
            build={(st) => st.deposit(qty)} />
        </section>
      );
    }
    case "withdraw": {
      const ix = Number(form.market), col = s.markets[ix], mp = col?.pool;
      if (!mp) return noPool;
      const held = col.shares;
      const shares = form.shares.trim() ? units(form.shares, col.share) : held;
      const paid = shares > 0n ? withdrawalFor(shares, mp.datum, mp.cash) : 0n;
      return (
        <section className="card">
          <h3>Withdraw {t.stable.ticker}</h3>
          <div className="fields"><MarketPick s={s} value={form.market} set={set("market")} /><Field label="Shares to burn (blank: all)" value={form.shares} set={set("shares")} /></div>
          <Sign label="Withdraw" market={ix} problem={shares <= 0n ? "You hold no shares of this market" : shares > held ? `You hold ${whole(held, col.share)}` : paid > mp.cash ? "The pool has less cash than that: wait for repayments" : null}
            summary={paid > 0n && <>Burns {whole(shares, col.share)} shares and sends you about {amount(paid, t.stable)}. Cash in the pool: {amount(mp.cash, t.stable)}.</>}
            build={(st) => st.withdraw(shares)} />
        </section>
      );
    }
    case "plan":
      return <Plan s={s} open={open} />;
    case "open":
      return p ? <OpenLine s={s} fill={item.fill} /> : noPool;
    case "line":
      return line ? <LineStatus line={line} s={s} /> : gone;
    case "cards":
      return line ? <ManageCards line={line} s={s} ix={item.ix} give={Boolean(item.fill?.give)} /> : gone;
    case "repay":
      return line ? <Repay line={line} s={s} /> : gone;
    case "collateral":
      return line ? <Collateral line={line} s={s} fill={item.fill} /> : gone;
    case "close":
      return line ? <Close line={line} s={s} /> : gone;
    case "pay":
      return line ? <Pay line={line} ix={item.ix ?? 0} s={s} /> : gone;
    case "holders": {
      const hash = form.holder.trim();
      const pending = s.holders.pending;
      const ready = pending ? Date.now() > pending.applyAfter + 65_000 : false;
      return (
        <section className="card">
          <h3>Holders</h3>
          <p className="hint">Credentials that may hold the issuer&apos;s assets, every one of them: wallets after KYC, and scripts such as the market.</p>
          <ul className="list">{s.holders.current.map((holder) => <li key={holder} className="mono" title={holder}>{short(holder, 16, 8)}</li>)}</ul>
          <div className="fields"><Field label="Key hash to enable" mode="text" value={form.holder} set={set("holder")} /></div>
          <Sign need="issuer" label="Enable the holder" problem={!/^[0-9a-f]{56}$/.test(hash) ? "A key hash is 56 hex characters" : s.holders.current.includes(hash) ? "Already enabled" : null}
            summary={/^[0-9a-f]{56}$/.test(hash) && <>Proposes adding key <span className="mono">{short(hash, 8, 4)}</span> to the holders. Apply it below after the delay.</>}
            build={async (st, setup) => { const i = await st.readIssuer(); const b = i.next ?? i.current; return st.build("issuer-allow", await setup.proposeKycParts(st, { holders: [...b.holders, { kind: "key", hash }] })); }} />
          {pending && <div className="sub"><h4>Apply</h4><Sign need="issuer" label="Apply the pending holders" problem={ready ? null : `Wait until a minute after ${time(pending.applyAfter)}`} build={async (st, setup) => st.build("issuer-apply", await setup.applyKycParts(st))} /></div>}
        </section>
      );
    }
    case "asset": {
      const ticker = form.ticker.trim(), dec = Number(form.decimals);
      // The rule of assetParam, checked here so the library loads only to build.
      const problem = !/^[\x21-\x7e]{1,31}$/.test(ticker) ? "A ticker is 1 to 31 letters, digits or signs, no spaces"
        : !/^\d+$/.test(form.decimals.trim()) || dec > 18 ? "Decimals go from 0 to 18"
        : s.assets.some((r) => r.asset.ticker === ticker) ? `You already issue ${ticker}` : null;
      const asset = async (st: Stocky) => st.issuer.asset((await import("stocky-off-chain")).assetParam(ticker, dec));
      return (
        <section className="card">
          <h3>Create an asset</h3>
          <p>A new CIP-113 token of this issuer. It follows the same holder list as {t.collateral.ticker}: only enabled holders can receive it. Its ticker and decimals are fixed for good.</p>
          <div className="fields">
            <Field label="Ticker" mode="text" value={form.ticker} set={set("ticker")} />
            <Field label="Decimals" mode="numeric" value={form.decimals} set={set("decimals")} />
          </div>
          <p className="hint">Two signatures, in order. It locks about 7.5 ADA: two 2 ADA script deposits, the registry entry and the record this screen reads.</p>
          <div className="sub">
            <h4>1. Register its scripts</h4>
            <Sign need="issuer" label="Register the scripts" problem={problem} summary={!problem && <>Registers the issuance and transfer scripts of {ticker}. If they are already registered, go on to step 2.</>}
              build={async (st, setup) => st.build("asset-stakes", setup.registerRwaParts(st, [st.issuer.thirdParty.hash], await asset(st)))} />
          </div>
          <div className="sub">
            <h4>2. Register {ticker || "the asset"}</h4>
            <Sign need="issuer" label="Register the asset" problem={problem} summary={!problem && <>Adds {ticker} to the CIP-113 registry with {dec} decimals. It then shows in the list above, ready to mint.</>}
              build={async (st, setup) => st.build("asset-register", await setup.insertNodeParts(st, await asset(st)))} />
          </div>
        </section>
      );
    }
    case "mint":
    case "transfer": {
      const row = s.assets.find((r) => r.asset.unit === item.id);
      if (!row) return <p className="card note">That asset is not in the issuer&apos;s list.</p>;
      const a = row.asset, mint = item.card === "mint";
      const to = (mint ? form.mintTo : form.sendTo).trim();
      const qty = units(mint ? form.mintQty : form.sendQty, a);
      const enabled = s.holders.current.includes(to);
      const problem = !KEY.test(to) ? "A key hash is 56 hex characters" : !enabled ? "That key is not an enabled holder yet" : qty <= 0n ? "Type an amount"
        : !mint && qty > row.held ? `You hold ${amount(row.held, a)}` : null;
      return (
        <section className="card">
          <h3>{mint ? `Mint ${a.ticker} to a holder` : `Transfer ${a.ticker} to a holder`}</h3>
          <p className="hint">Only a key the issuer already enabled can receive {a.ticker}. Enable it first with “Enable a holder (KYC)”.{mint ? "" : ` You hold ${amount(row.held, a)}.`}</p>
          <div className="fields">
            <Field label="Key hash of the holder" mode="text" value={to} set={set(mint ? "mintTo" : "sendTo")} />
            <Field label={`Amount (${a.ticker})`} value={mint ? form.mintQty : form.sendQty} set={set(mint ? "mintQty" : "sendQty")} />
          </div>
          <Sign need="issuer" label={mint ? `Mint ${a.ticker}` : `Transfer ${a.ticker}`} problem={problem}
            summary={!problem && <>{mint ? "Mints" : "Sends"} {amount(qty, a)} to key <span className="mono">{short(to, 8, 4)}</span>{mint ? "" : " from your wallet"}.</>}
            build={async (st, setup) => (mint ? st.build("token-mint", await setup.mintCollateralParts(st, { kind: "key", hash: to }, qty, a)) : st.transferCollateral({ kind: "key", hash: to }, qty, a))} />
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
            <p className="hint">Blank fields keep their value. A new rate applies to every open line from the moment the pool syncs; interest already accrued stays.</p>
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
          <p>A mock feed in Charli3&apos;s datum format, published by the operator from CoinGecko&apos;s PAX Gold price. The market accepts a price for {Number(m.oracleMaxAgeMs) / 60_000} minutes; after that, payments, taking collateral and liquidations wait for a new one.</p>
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
      const risky = s.lines.filter((l) => l.state === "liquidatable");
      if (risky.length === 0) return <p className="card note">No line is past the liquidation line{s.price?.fresh ? "" : ", and the price is stale"}.</p>;
      return (
        <section className="card">
          <h3>Can be liquidated</h3>
          <p className="hint">The buyer pays the collateral&apos;s value less the {percent(m.liquidationDiscountBps)} discount: the debt goes to the pool, the rest to the line's owner. The buyer must be an enabled holder to receive {t.collateral.ticker}.</p>
          {risky.map((l) => {
            const split = splitLiquidation(sale(l.collateralQty, s.price?.price ?? 0n, m), l.debt);
            return (
              <div className="sub" key={l.id}>
                <h4>{lineName(l)} <Health state={l.state} /></h4>
                <Bar token={t.stable} parts={[{ name: "To the pool", value: split.toPool, tone: "accent" }, { name: "Back to the owner", value: split.surplus, tone: "ok" }, { name: "Shortfall", value: split.shortfall, tone: "bad" }]} />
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
    case "lines":
      return (
        <section className="card">
          <h3>Every line</h3>
          {s.lines.length === 0 && <p className="hint">No open line.</p>}
          {s.lines.map((l) => (
            <div className="sub" key={l.id}>
              <h4><button className="link" onClick={() => open({ card: "line", id: l.id }, `How is line ${short(l.id, 6, 0)} doing?`)}>{lineName(l)}</button> <Health state={l.state} /> <span className="hint">{l.cards.length} allowance{l.cards.length === 1 ? "" : "s"}</span></h4>
              <LineChart line={l} s={s} />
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

// The session: the summary, the task buttons and the one card they open.

export function Session({ view }: { view: View }) {
  const wallet = useWallet();
  const { market, connected, networkId } = useApp();
  const [opened, setOpened] = useState<{ ref: CardRef; label: string; n: number } | null>(null);
  const [done, setDone] = useState<{ label: string; hash: string } | null>(null);
  const n = useRef(0);
  const here = useRef<HTMLDivElement>(null);

  const snapshot = market.status === "live" ? market.snapshot : null;
  const me = snapshot?.wallet ?? null;
  const line = snapshot && me ? myLine(snapshot) : undefined;
  const tk = snapshot?.tokens;
  const list = suggestions({
    view, installed: wallet.installed, connected, networkId, market: snapshot !== null,
    // Liquidity spans every market; the other screens act on the first.
    pool: view === "provider" ? Boolean(snapshot?.markets.some((m) => m.pool)) : Boolean(snapshot?.pool),
    holder: Boolean(me?.roles.holder), issuer: Boolean(me?.roles.issuer), assets: snapshot?.assets.map(({ asset }) => ({ unit: asset.unit, ticker: asset.ticker })) ?? [], hasStable: Boolean(me && me.stable > 0n), hasCollateral: Boolean(me && me.collateral > 0n), hasShares: Boolean(snapshot?.markets.some((m) => m.shares > 0n)),
    ticker: tk?.collateral.ticker ?? "", free: tk && me ? whole(me.collateral, tk.collateral) : "0",
    line: line && snapshot && tk ? {
      id: line.id, state: line.state, debt: line.debt > 0n, owed: whole(line.debt, tk.stable), limit: whole(line.creditLimit, tk.stable),
      cards: line.cards.length, takeOut: formatUnits(takeOut(snapshot, line), tk.collateral.decimals),
    } : null,
    cards: snapshot && me ? cardsOf(snapshot, me.keyHash).map(({ line, ix, card }) => ({ id: line.id, ix, frozen: card.frozen, available: card.available > 0n })) : [],
  });

  useEffect(() => { if (opened) here.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [opened]);

  // `n` remounts the card, so opening the same task again starts it fresh.
  const open = (ref: CardRef, label: string) => { setDone(null); setOpened({ ref, label, n: ++n.current }); };
  const close = () => { setOpened(null); setDone(null); };

  // No wallet, or the wrong network: that is all the page shows, nothing else can be done.
  const gate = list.find((s) => s.kind !== "card");
  if (gate) {
    return (
      <div className="gate">
        {gate.kind === "connect" && <>
          <button className="primary" onClick={() => void wallet.connect()} disabled={wallet.status === "connecting"}>{wallet.status === "connecting" ? "Connecting…" : "Connect Lace"}</button>
          <p className="hint">Connect your Lace wallet on Cardano preprod to use this screen.</p>
        </>}
        {gate.kind === "link" && <>
          <a className="button primary" href={gate.href} target="_blank" rel="noreferrer">Install Lace</a>
          <p className="hint">This screen needs the Lace wallet extension. Install it, then come back.</p>
        </>}
        {gate.kind === "notice" && <>
          <p className="alert" role="alert"><strong>Switch Lace to Preprod.</strong></p>
          <p className="hint">LintelMoney runs on Cardano preprod. In Lace, open Settings, Network, and choose Preprod.</p>
        </>}
      </div>
    );
  }

  return (
    <DoneContext.Provider value={(label, hash) => setDone({ label, hash })}>
    <div className="page">
      <section className="panel" aria-label="At a glance"><Panel view={view} open={open} /></section>
      {view !== "user" && <header className="greeting"><h1>{SCREEN[view].ask}</h1><p className="hint">{SCREEN[view].lead}</p></header>}
      {list.length > 0 && (
        <ul className="tasks" aria-label="Tasks">
          {list.map((suggestion) => {
            if (suggestion.kind !== "card") return null;
            const small = suggestion.disabled || suggestion.note;
            return (
              <li key={suggestion.id}>
                <button className={`task ${suggestion.primary ? "wallet" : ""} ${opened?.label === suggestion.label ? "on" : ""}`} onClick={() => open(suggestion.ref, suggestion.label)} disabled={Boolean(suggestion.disabled)} title={suggestion.disabled}>
                  <Icon name={suggestion.id} /><span className="task-text"><b>{suggestion.label}</b>{small && <small>{small}</small>}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {opened && (
        <div ref={here} className="opened">
          <button className="quiet close" onClick={close} aria-label={`Close ${opened.label}`}>Close</button>
          <Card key={opened.n} item={opened.ref} open={open} />
          {done && <p className="card note done"><strong>{done.label}: done.</strong> It is on-chain (<TxLink hash={done.hash} />) and your balances are updated.</p>}
        </div>
      )}
      {view === "user" && <CardPills open={open} />}
    </div>
    </DoneContext.Provider>
  );
}
