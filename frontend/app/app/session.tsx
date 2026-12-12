"use client";

import Link from "next/link";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { MAX_CARDS, suggestions, type CardRef, type Suggestion, type View } from "../../lib/actions";
import { formatUnits, parseUnits, short } from "../../lib/assets";
import { cardsOf, debtLimit, lineAvailable, type Credential, type Line, type LineCard, type MarketSettings, type MarketSnapshot, type Token } from "../../lib/market";
import { maxWithdrawCollateral, planOptions, sharesFor, splitLiquidation, sale, stopPrice, withdrawalFor } from "../../lib/quote";
import { useWallet } from "../../lib/wallet";
import { Icon } from "./icons";
import { amount, DoneContext, Dots, Health, percent, Sign, TxLink, useApp } from "./shell";

// One screen is one session, new every time it opens. On top, what that actor
// needs at a glance; below, a thread of the cards its buttons open, drawn by
// the browser from the market snapshot.

const SCREEN: Record<View, { ask: string; lead: string }> = {
  family: { ask: "What do you want to do for your family?", lead: "Lock part of your savings, get a line in dollars, and give your family cards that spend from it. Your savings stay yours." },
  card: { ask: "What do you want to pay?", lead: "Your card spends from a family line, up to its monthly limit. The person who gave you the card sees every payment." },
  provider: { ask: "What do you want to do with your dollars?", lead: "Deposit USDrf into the market's pool, earn the interest family lines pay, withdraw any time there is cash." },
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
const lineName = (line: Line) => <>Line <span className="mono">{short(line.id, 6, 4)}</span></>;
const whole = (q: bigint, t: Token) => amount(q, t).split(" ")[0];
const units = (text: string, t: Token) => parseUnits(text, t.decimals) ?? 0n;
const time = (ms: number) => new Date(ms).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
/** A feed price (USDrf base units per tXAU base unit, times the scale) as USDrf per whole tXAU. */
const perToken = (s: MarketSnapshot, feedPrice: bigint) => (feedPrice * 10n ** BigInt(s.tokens.collateral.decimals)) / s.settings.current.oracleScale;

function LineChart({ line, s }: { line: Line; s: MarketSnapshot }) {
  return <Bar token={s.tokens.stable} total={larger(line.value, line.debt)} mark={{ name: "Cards stop past", value: debtLimit(s, line.collateralQty) }} parts={[{ name: "Debt", value: line.debt, tone: line.state === "healthy" ? "accent" : "bad" }]} />;
}

const KEY = /^[0-9a-f]{56}$/;
const ADDRESS = /^addr_test1[0-9a-z]+$/;
/** A family member as an address (or a key hash); the card is bound to its payment key. */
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
  return <Stat label={`Price of ${t.collateral.ticker}`} value={whole(perToken(s, s.price.price), t.stable)} caption={s.price.fresh ? `${t.stable.ticker}, published ${time(s.price.created)}` : "Stale: card payments and liquidations wait for a new price"} />;
}

// What each actor sees above the chat.

/** Collateral the line can take out and still lend its whole credit limit at today's price. */
const takeOut = (s: MarketSnapshot, line: Line) => (s.price ? maxWithdrawCollateral(line.creditLimit, line.collateralQty, s.price.price, s.settings.current) : 0n);
/** The first line the wallet owns: the family screen is about one line. */
const myLine = (s: MarketSnapshot) => s.lines.find((line) => line.ownerKey === s.wallet?.keyHash);

/** A token and what it does for you, one row of the money and assets cards. */
const TokenRow = ({ name, qty, role, tone }: { name: string; qty: ReactNode; role: string; tone?: string }) => (
  <div className="item"><span><b>{name}</b> <span className="hint">{qty}</span></span><small className={tone}>{role}</small></div>
);

/** The line's owner: its health, the money (the line and the dollars in the wallet) apart from the assets. */
function Family({ s }: { s: MarketSnapshot }) {
  const wallet = useWallet();
  const t = s.tokens, me = s.wallet, line = myLine(s);
  const dash = (q: bigint | undefined) => (line && q !== undefined ? whole(q, t.stable) : "—");
  const ada = wallet.holdings.find((h) => h.unit === "lovelace");
  const known = new Set([t.stable.unit, t.collateral.unit, t.share.unit, "lovelace"]);
  return (
    <>
      <header className="title"><h1>My family line</h1>{line && <Health state={line.state} />}</header>
      {line && line.state !== "healthy" && <p className="alert" role="alert"><strong>{line.state === "liquidatable" ? "The collateral can be sold." : "The cards stopped."}</strong> {t.collateral.ticker} fell. Repay a part or add collateral{line.state === "liquidatable" ? " before someone buys it at a discount" : " and the cards work again"}.</p>}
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
              <TokenRow name={t.stable.ticker} qty={whole(me.stable, t.stable)} role="In your wallet, to repay" tone="ok" />
              {ada && <TokenRow name="ADA" qty={ada.display} role="Pays the fees" />}
            </div>
          </section>
          <section className="card" aria-label="Assets">
            <h2>Assets</h2>
            <TokenRow name={t.collateral.ticker} qty={`${line ? whole(line.collateralQty, t.collateral) : 0} locked · ${whole(me.collateral, t.collateral)} free`}
              role={!me.roles.holder ? "Not enabled by the issuer yet" : s.price ? `${line ? "Backs the line" : "Can back a line"} · ${whole(perToken(s, s.price.price), t.stable)} each` : "No price yet"} tone="accent" />
            {wallet.holdings.filter((h) => !known.has(h.unit)).map((h) => <TokenRow key={h.unit} name={h.name} qty={`${h.display} free`} role="No market yet" />)}
          </section>
        </div>
      )}
    </>
  );
}

/** One pill per card on the line; each opens that card. */
function CardPills({ open }: { open: (ref: CardRef, said: string) => void }) {
  const { market } = useApp();
  const s = market.status === "live" ? market.snapshot : null;
  const line = s && myLine(s);
  if (!s || !line?.cards.length) return null;
  const t = s.tokens.stable;
  return (
    <Rows title="Cards" items={line.cards} empty="" row={(c) => {
      const ix = line.cards.indexOf(c);
      return (
        <button key={ix} className="row pill" onClick={() => open({ card: "cards", id: line.id, ix }, `Card ${ix + 1}`)}>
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
  if (view === "family") return <Family s={s} />;
  if (view === "card") {
    if (!me) return <p className="hint">Connect Lace to see your card.</p>;
    const held = cardsOf(s, me.keyHash);
    if (!held.length) return <p className="hint">No card for this wallet yet. Send your address to the family member who owns the line: Settings, Copy my address.</p>;
    return (
      <Stats>
        {held.map(({ line, ix, card }) => (
          <Stat key={`${line.id}:${ix}`} label={`Card ${ix + 1} · line ${short(line.id, 6, 0)}`} value={card.frozen ? "Frozen" : amount(card.available, t.stable)}
            caption={card.frozen ? "Ask the line owner to unfreeze it" : `left to spend · ${whole(card.spentNow, t.stable)} of ${whole(card.limit, t.stable)} spent this month`} />
        ))}
      </Stats>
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
  const risky = s.lines.filter((line) => line.state === "liquidatable");
  return (
    <>
      <Stats>
        <Stat label="Pool" value={p ? whole(p.cash + p.borrowed, t.stable) : "Not created"} caption={p ? `${whole(p.cash, t.stable)} in cash, ${percent(p.rateBpsYear)} a year` : "Create the market below"} />
        <Stat label="Can be liquidated" value={risky.length} caption={risky.length ? "See them in the chat" : "Every line is above the threshold"} />
        <Stat label="Fee reserve" value={p ? whole(p.reserve, t.stable) : "—"} caption={t.stable.ticker} />
        <PriceStat s={s} />
      </Stats>
      <Rows title="Every line" items={s.lines} empty="No open line." row={openLine} />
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
      <h3>Plan a line</h3>
      <p>Say how much your family may spend in total. We work out how much {t.collateral.ticker} to lock so it is safe: half its value backs the line.</p>
      <div className="fields"><Field label={`Line (${t.stable.ticker})`} value={form.line} set={set("line")} /></div>
      {line > 0n && (
        <>
          <Stats>
            <Stat label="Lock" value={amount(o.qty, t.collateral)} caption={me ? `You have ${amount(me.collateral, t.collateral)}` : undefined} />
            <Stat label="Cards stop if it falls to" value={amount(perToken(s, o.stopPrice), t.stable)} caption={`a fall of ${percent(fallBps(today, o.stopPrice))}, with the line fully used`} />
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
      <h4>Cards</h4>
      <p className="hint">One per family member: paste the address they copy from their Lace (Settings, Copy my address). The limit renews every 30 days.</p>
      {only !== undefined && !rows.some((r) => r.was === only) && <p className="hint">Removed: save to take it off the line.</p>}
      {rows.map((r, i) => {
        if (only !== undefined && r.was !== only) return null;
        const now = r.was !== undefined ? line?.cards[r.was] : undefined;
        return (
          <div className="fields" key={i}>
            {now ? <label>Card {i + 1}<span className="mono" title={now.holder.hash}>{short(now.holder.hash, 8, 4)} · {whole(now.spentNow, t)} spent</span></label>
              : <Field label={`Card ${i + 1}: address`} mode="text" value={r.holder} set={(v) => edit(i, { holder: v })} />}
            <Field label={`Monthly limit (${t.ticker})`} value={r.limit} set={(v) => edit(i, { limit: v })} />
            {line && <label><input type="checkbox" checked={r.frozen} onChange={(e) => edit(i, { frozen: e.target.checked })} /> Frozen</label>}
            <div className="actions"><button onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button></div>
          </div>
        );
      })}
      {only === undefined && <div className="actions"><button disabled={rows.length >= MAX_CARDS} onClick={() => setRows([...rows, { holder: "", limit: "", frozen: false }])}>Add a card</button>{rows.length >= MAX_CARDS && <span className="hint">{MAX_CARDS} cards at most</span>}</div>}
    </div>
  );
}

const rowsProblem = (rows: Row[], t: Token) => {
  const i = rows.findIndex((r) => (r.was === undefined && !holderOk(r.holder)) || parseUnits(r.limit, t.decimals) === null);
  if (i < 0) return null;
  return rows[i].was === undefined && !holderOk(rows[i].holder) ? `Card ${i + 1}: paste a preprod address` : `Card ${i + 1}: type a monthly limit`;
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
      <h3>Open a line</h3>
      <p>Your {t.collateral.ticker} moves into the line&apos;s vault and stays yours. Nothing is owed until a card pays; then interest runs only on what was spent.</p>
      <div className="fields">
        <Field label={`Lock (${t.collateral.ticker})`} value={form.qty} set={set("qty")} />
        <Field label={`Line total (${t.stable.ticker})`} value={form.limit} set={set("limit")} />
      </div>
      {qty > 0n && limit > backs && <p className="hint">At today&apos;s price this {t.collateral.ticker} backs {amount(backs, t.stable)}: the cards stop there, before the line total.</p>}
      <CardRows rows={rows} setRows={setRows} t={t.stable} />
      {me && !me.roles.holder && <p className="hint">Only wallets the issuer enabled can lock {t.collateral.ticker}: get verified first.</p>}
      <Sign need="holder" label="Open the line" problem={problem}
        summary={!problem && <>Locks {amount(qty, t.collateral)} and opens a line of {amount(limit, t.stable)} with {rows.length} card{rows.length === 1 ? "" : "s"}.</>}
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
      {line.state !== "healthy" && <p>{line.state === "liquidatable" ? "The debt is past the liquidation line: anyone may buy the collateral at a discount now." : "The cards stopped: at today's price the collateral backs less than the debt."} Repaying a part or adding collateral brings it back.</p>}
      <LineChart line={line} s={s} />
      <Stats>
        <Stat label="Owed" value={amount(line.debt, t.stable)} caption={`grows at ${s.pool ? percent(s.pool.rateBpsYear) : "the market rate"} a year`} />
        <Stat label="Left to spend" value={amount(lineAvailable(s, line), t.stable)} caption={`line total ${amount(line.creditLimit, t.stable)}`} />
        <Stat label="Locked" value={amount(line.collateralQty, t.collateral)} caption={`worth ${amount(line.value, t.stable)}`} />
        <Stat label="Cards stop at" value={line.debt ? amount(perToken(s, line.stopPrice), t.stable) : "—"} caption={line.debt ? `sold at ${amount(perToken(s, line.liquidationPrice), t.stable)} per ${t.collateral.ticker}` : "Nothing owed"} />
      </Stats>
      <div className="sub">
        <h4>Statement, this period</h4>
        {line.cards.length === 0 ? <p className="hint">No cards on this line.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>Card</th><th>Holder</th><th className="num">Limit</th><th className="num">Spent</th><th className="num">Left</th><th /></tr></thead>
              <tbody>{line.cards.map((c, i) => (
                <tr key={i}><td>{i + 1}</td><td className="mono" title={c.holder.hash}>{short(c.holder.hash, 8, 4)}</td><td className="num">{whole(c.limit, t.stable)}</td><td className="num">{whole(c.spentNow, t.stable)}</td><td className="num">{whole(c.available, t.stable)}</td><td>{c.frozen && <span className="tag warn">Frozen</span>}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="hint">A card&apos;s period lasts {Number(line.periodMs / 86_400_000n)} days and starts again on its first payment after that.</p>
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
  const problem = me?.keyHash !== line.ownerKey ? "Only the line's owner changes its cards" : parseUnits(limit, dec) === null ? "Type the line's total" : rowsProblem(rows, t.stable) ?? (same ? "Change something first" : null);
  return (
    <section className="card">
      <h3>{ix === undefined ? <>Cards of {lineName(line)}</> : `Card ${ix + 1}`}</h3>
      {ix === undefined && <div className="fields"><Field label={`Line total (${t.stable.ticker})`} value={limit} set={setLimit} /></div>}
      <CardRows rows={rows} setRows={setRows} t={t.stable} line={line} only={ix} />
      <Sign label="Save the cards" problem={problem}
        summary={!problem && <>Saves {rows.length} card{rows.length === 1 ? "" : "s"} and a line total of {amount(credit, t.stable)}. A frozen card cannot pay until you unfreeze it.</>}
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
  const stop = (qty: bigint) => (line.debt ? <> The cards then stop at {amount(perToken(s, stopPrice(line.debt, qty, m)), t.stable)} per {t.collateral.ticker}.</> : null);
  const owner = me?.keyHash === line.ownerKey;
  return (
    <section className="card">
      <h3>Collateral of {lineName(line)}</h3>
      <Stats><Stat label="Locked" value={amount(line.collateralQty, t.collateral)} caption={`worth ${amount(line.value, t.stable)}`} /><Stat label="Can take back" value={amount(line.freeCollateral, t.collateral)} caption="at today's price, with the cards still working" /></Stats>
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
      <p>The cards stop for good and the {amount(line.collateralQty, t.collateral)} come back to your wallet.</p>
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
  if (!card) return <p className="card note">That card is no longer on the line.</p>;
  const pay = units(form.amount, t.stable), to = form.to.trim();
  const problem = card.frozen ? "The owner froze this card" : pay <= 0n ? "Type an amount"
    : pay > card.available ? (s.price?.fresh ? `You can spend ${amount(card.available, t.stable)} now` : "Payments are paused until the price updates")
    : to && !ADDRESS.test(to) ? "That is not a preprod address" : null;
  return (
    <section className="card">
      <h3>Card {ix + 1} {card.frozen && <span className="tag warn">Frozen</span>}</h3>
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
  const [form, set] = useForm({ faucet: "100,000", deposit: "10,000", shares: "", holder: "", mintTo: "", mintQty: "100", seed: "100", usd: "", ...Object.fromEntries(SETTINGS.map(([, key]) => [key, ""])) });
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
  const line = s.lines.find((l) => l.id === item.id || l.ref === item.id);
  const gone = <p className="card note">That line is no longer open.</p>;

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
          <p>One pool of {t.stable.ticker} for every provider. Lines pay the operator&apos;s rate on what their cards spend; providers earn it on what is lent, less the protocol&apos;s {percent(p.feeBps)}.</p>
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
          <p>A mock feed in Charli3&apos;s datum format, published by the operator from CoinGecko&apos;s PAX Gold price. The market accepts a price for {Number(m.oracleMaxAgeMs) / 60_000} minutes; after that, card payments, taking collateral and liquidations wait for a new one.</p>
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
              <h4><button className="link" onClick={() => open({ card: "line", id: l.id }, `How is line ${short(l.id, 6, 0)} doing?`)}>{lineName(l)}</button> <Health state={l.state} /> <span className="hint">{l.cards.length} card{l.cards.length === 1 ? "" : "s"}</span></h4>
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
  const line = snapshot && me ? myLine(snapshot) : undefined;
  const tk = snapshot?.tokens;
  const list = suggestions({
    view, installed: wallet.installed, connected, networkId, market: snapshot !== null, pool: Boolean(snapshot?.pool),
    holder: Boolean(me?.roles.holder), hasStable: Boolean(me && me.stable > 0n), hasCollateral: Boolean(me && me.collateral > 0n), hasShares: Boolean(me && me.shares > 0n),
    ticker: tk?.collateral.ticker ?? "", free: tk && me ? whole(me.collateral, tk.collateral) : "0",
    line: line && snapshot && tk ? {
      id: line.id, state: line.state, debt: line.debt > 0n, owed: whole(line.debt, tk.stable), limit: whole(line.creditLimit, tk.stable),
      cards: line.cards.length, takeOut: formatUnits(takeOut(snapshot, line), tk.collateral.decimals),
    } : null,
    cards: snapshot && me ? cardsOf(snapshot, me.keyHash).map(({ line, ix, card }) => ({ id: line.id, ix, frozen: card.frozen, available: card.available > 0n })) : [],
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
      {fresh && view !== "family" && <header className="greeting"><h1>{SCREEN[view].ask}</h1><p className="hint">{SCREEN[view].lead}</p></header>}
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
            const body = <><Icon name={suggestion.id} /><span className="task-text"><b>{suggestion.label}</b>{(reason || (suggestion.kind === "card" && suggestion.note)) && <small>{reason || (suggestion.kind === "card" && suggestion.note)}</small>}</span></>;
            return (
              <li key={suggestion.id}>
                {suggestion.kind !== "link" ? <button className={`chip task ${suggestion.kind === "card" && !suggestion.primary ? "" : "wallet"}`} onClick={() => pick(suggestion)} disabled={Boolean(reason) || wallet.status === "connecting"} title={reason}>{body}</button>
                  : suggestion.href.startsWith("http") ? <a className="chip task wallet" href={suggestion.href} target="_blank" rel="noreferrer">{body}</a>
                  : <Link className="chip task" href={suggestion.href}>{body}</Link>}
              </li>
            );
          })}
          {!fresh && <li><button className="chip quiet" onClick={() => setItems([])}>New session</button></li>}
        </ul>
      </div>
      {view === "family" && <CardPills open={open} />}
      <div ref={end} />
    </div>
    </DoneContext.Provider>
  );
}
