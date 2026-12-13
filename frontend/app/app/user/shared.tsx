"use client";

// What the User screens share: the gate, the wallet's lines and assets, borrowing caps, the suggested plan per line,
// the allowance editor and the success flow. Every figure comes from the snapshot; protocol math comes from quote.ts.

import { createContext, useContext, useEffect, useId, useState, type ReactNode } from "react";

import { formatShort, formatUnits, parseUnits, short } from "../../../lib/assets";
import { addMonths, schedule } from "../../../lib/installments";
import { scoped, type Credential, type Line, type LineCard, type MarketColumn, type MarketSnapshot, type Token } from "../../../lib/market";
import { maxDebt, valueOf } from "../../../lib/quote";
import { MAX_CARDS } from "../../../lib/send";
import { useWallet } from "../../../lib/wallet";
import { DoneContext, Sign, useApp } from "../shell";
import { Empty, Notice, Row, Success, useToast, type Action } from "../ui";
import { loadActivity, type Movement } from "../../../lib/activity";

export const RECEIPT = (hash: string) => `/app/user/receipt/${hash}`;

/** Money as text, two decimals at most. */
export const money = (q: bigint, t: Token) => formatShort(q, t.decimals, 2);
/** For drawings and the UI plan only. */
export const num = (q: bigint, t: Token) => Number(formatUnits(q, t.decimals));
export const fmt = (n: number) => n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const units = (text: string, t: Token) => parseUnits(text.replace(",", "."), t.decimals) ?? 0n;
export const date = (d: Date | number) => new Date(d).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The snapshot with a wallet on Preprod, or the screen that says what is missing. */
export function Gate({ children }: { children: (s: MarketSnapshot) => ReactNode }) {
  const { market, connected, networkId } = useApp();
  const wallet = useWallet();
  // A Flow's success lives here, above the panels: the reload after a transaction can unmount the panel that signed it.
  const [done, setDone] = useState<Done | null>(null);
  if (done) return <Success title={done.title} subtitle={done.subtitle} hash={done.hash} actions={[{ label: "View receipt", href: RECEIPT(done.hash) }, ...done.next.map((a) => ({ ...a, alt: true }))]} />;
  return <ShowDone.Provider value={setDone}><Gated market={market} connected={connected} networkId={networkId} wallet={wallet}>{children}</Gated></ShowDone.Provider>;
}

type Done = { title: string; subtitle?: ReactNode; next: Action[]; hash: string };
const ShowDone = createContext<((d: Done) => void) | null>(null);

function Gated({ market, connected, networkId, wallet, children }: Pick<ReturnType<typeof useApp>, "market" | "connected" | "networkId"> & { wallet: ReturnType<typeof useWallet>; children: (s: MarketSnapshot) => ReactNode }) {
  if (market.status === "error") return <Notice tone="bad" title="The chain did not answer">{market.reason}</Notice>;
  if (market.status === "none") return <Empty title="No market deployed">This network has no Lintel market yet.</Empty>;
  const s = market.snapshot;
  if (s.wallet) return <>{children(s)}</>;
  const gate = connected && networkId !== 0
    ? <Notice title="Switch Lace to Preprod">Lintel runs on the Cardano test network. Change the network in Lace and come back.</Notice>
    : <Empty title="Connect Lace" action={<button type="button" className="l-btn" onClick={() => void wallet.connect()} disabled={wallet.status === "connecting"}>{wallet.status === "connecting" ? "Connecting…" : "Connect Lace"}</button>}>
        {wallet.error ?? "Your balance, loans and assets live in your wallet."}
      </Empty>;
  return gate;
}

export type Owned = { m: MarketColumn; line: Line; sm: MarketSnapshot };
/** The wallet's lines on every market. */
export const owned = (s: MarketSnapshot): Owned[] =>
  s.markets.flatMap((m) => m.lines.filter((l) => l.ownerKey === s.wallet?.keyHash).map((line) => ({ m, line, sm: scoped(s, m) })));
export const owing = (s: MarketSnapshot) => owned(s).filter((o) => o.line.debt > 0n);

/** What the wallet holds of the market's collateral, outside any line. */
export const heldOf = (s: MarketSnapshot, m: MarketColumn) => s.assets.find((a) => a.asset.unit === m.collateral.unit)?.held ?? 0n;
/** What one whole token is worth in USDrf at the feed price. */
export const perUnit = (m: MarketColumn) => (m.price ? valueOf(10n ** BigInt(m.collateral.decimals), m.price.price, m.settings.current) : 0n);
/** The LTV a new line targets (the plan's 50%, never past the market's max). */
export const targetBps = (m: MarketColumn) => (m.settings.current.maxLtvBps < 5000n ? m.settings.current.maxLtvBps : 5000n);

/** Most the wallet could borrow on `m` with what it holds, at the plan target, within the pool's cash; or why not. */
export function capOf(s: MarketSnapshot, m: MarketColumn): { cap: bigint; reason?: string } {
  const held = heldOf(s, m);
  const cap = m.price && m.pool ? (() => { const c = maxDebt(held, m.price.price, { ...m.settings.current, maxLtvBps: targetBps(m) }); return c < m.pool.cash ? c : m.pool.cash; })() : 0n;
  const reason = !m.pool ? "No pool yet" : !m.price?.fresh ? "No fresh price"
    // One line per asset per wallet (enforced here, not on-chain): more on the same asset goes through that line.
    : m.lines.some((l) => l.ownerKey === s.wallet?.keyHash) ? `You already have a ${m.ticker} line`
    : !s.wallet?.roles.holder ? "Not enabled by the issuer" : held === 0n ? "No free collateral"
    : cap <= 0n ? "The pool is empty" : undefined;
  return { cap: reason ? 0n : cap, reason };
}

// The suggested plan of a line: the term the owner picked (12 months by default) from when they picked it.
type Term = { months: number; start: number };
const KEY = (id: string) => `lintel:plan:${id}`;
export function termOf(id: string): Term {
  try {
    const t = JSON.parse(localStorage.getItem(KEY(id)) ?? "null") as Term | null;
    if (t && t.months > 0) return t;
  } catch { /* no storage: the default */ }
  return { months: 12, start: Date.now() };
}
export const saveTerm = (id: string, months: number, start = Date.now()) => { try { localStorage.setItem(KEY(id), JSON.stringify({ months, start })); } catch { /* best effort */ } };

/** The line's suggested schedule from today: what is owed, over the months left of its term. */
export function usePlan(o: Owned | undefined) {
  const [term, setTerm] = useState<Term | null>(null);
  const id = o?.line.id;
  useEffect(() => { if (id) setTerm(termOf(id)); }, [id]);
  if (!o || !term || !o.m.pool) return null;
  const now = Date.now(), elapsed = Math.max(0, Math.floor((now - term.start) / (30 * 86_400_000)));
  const left = Math.max(1, term.months - elapsed);
  const plan = schedule(num(o.line.debt, o.sm.tokens.stable), Number(o.m.pool.rateBpsYear), left, addMonths(new Date(term.start), elapsed));
  return { ...plan, months: term.months, left, setMonths: (months: number) => { saveTerm(o.line.id, months); setTerm({ months, start: Date.now() }); } };
}

/** Signs inside, then the success screen with "View receipt" and the next steps. */
/** Signed actions inside show the success screen, with the title and figures as they were when the transaction landed. */
export function Flow({ title, subtitle, next = [], children }: { title: string; subtitle?: ReactNode; next?: Action[]; children: ReactNode }) {
  const show = useContext(ShowDone);
  const [hash, setHash] = useState<string | null>(null);
  const toast = useToast();
  if (hash) return <Success title={title} subtitle={subtitle} hash={hash} actions={[{ label: "View receipt", href: RECEIPT(hash) }, ...next.map((a) => ({ ...a, alt: true }))]} />;
  return <DoneContext.Provider value={(label, h) => { if (show) show({ title, subtitle, next, hash: h }); else setHash(h); toast(`${label}: on-chain`); }}>{children}</DoneContext.Provider>;
}

// Allowances: one per person, a monthly limit, paid from the line.
const KEYHASH = /^[0-9a-f]{56}$/;
const ADDRESS = /^addr_test1[0-9a-z]+$/;
export const isAddress = (text: string) => ADDRESS.test(text.trim());
const holderOk = (text: string) => KEYHASH.test(text.trim()) || ADDRESS.test(text.trim());
export async function holderOf(text: string): Promise<Credential> {
  const t = text.trim();
  if (KEYHASH.test(t)) return { kind: "key", hash: t };
  const { deserializeAddress } = await import("@meshsdk/core");
  const a = deserializeAddress(t);
  return a.pubKeyHash ? { kind: "key", hash: a.pubKeyHash } : { kind: "script", hash: a.scriptHash };
}

export type AllowanceRow = { holder: string; limit: string; frozen: boolean; /** Index on the line; unset for a new one. */ was?: number };
export const rowsProblem = (rows: AllowanceRow[], t: Token) => {
  const i = rows.findIndex((r) => (r.was === undefined && !holderOk(r.holder)) || parseUnits(r.limit, t.decimals) === null);
  if (i < 0) return null;
  return rows[i].was === undefined && !holderOk(rows[i].holder) ? `Allowance ${i + 1}: paste a preprod address` : `Allowance ${i + 1}: type a monthly limit`;
};
/** The new allowances of `rows` (not yet on a line) as line cards. */
export const newCards = (rows: AllowanceRow[], t: Token) => Promise.all(rows.map(async (r): Promise<LineCard> => ({ holder: await holderOf(r.holder), limit: units(r.limit, t), spent: 0n, periodStart: 0n, frozen: r.frozen })));

function TextField({ label, value, onChange, mode = "decimal" }: { label: string; value: string; onChange: (v: string) => void; mode?: "decimal" | "text" }) {
  const id = useId();
  return (
    <label className="u-field" htmlFor={id}>
      <span className="l-label">{label}</span>
      <input id={id} inputMode={mode} autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** The editable allowance list: holder (address) and monthly limit; on a line, frozen too. */
export function AllowanceRows({ rows, setRows, t, line }: { rows: AllowanceRow[]; setRows: (r: AllowanceRow[]) => void; t: Token; line?: Line }) {
  const edit = (i: number, patch: Partial<AllowanceRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="u-allow">
      {rows.length === 0 && <p className="l-hint">No allowances yet.</p>}
      {rows.map((r, i) => {
        const now = r.was !== undefined ? line?.cards[r.was] : undefined;
        return (
          <fieldset className="u-allow-row" key={i}>
            <legend className="l-label">Allowance {i + 1}</legend>
            {now
              ? <p className="l-p"><span className="l-mono" title={now.holder.hash}>{short(now.holder.hash, 8, 4)}</span> · {money(now.spentNow, t)} of {money(now.limit, t)} spent this period</p>
              : <TextField label="Their address" mode="text" value={r.holder} onChange={(v) => edit(i, { holder: v })} />}
            <TextField label={`Monthly limit (${t.ticker})`} value={r.limit} onChange={(v) => edit(i, { limit: v })} />
            <div className="u-allow-acts">
              {line && <label className="u-check"><input type="checkbox" checked={r.frozen} onChange={(e) => edit(i, { frozen: e.target.checked })} /> Frozen</label>}
              <button type="button" className="l-btn sm alt" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </fieldset>
        );
      })}
      <button type="button" className="l-btn sm alt" disabled={rows.length >= MAX_CARDS} onClick={() => setRows([...rows, { holder: "", limit: "", frozen: false }])}>
        {rows.length >= MAX_CARDS ? `${MAX_CARDS} allowances at most` : "Add an allowance"}
      </button>
      <p className="l-hint">One per person: paste the address they copy from their Lace. The limit renews every period.</p>
    </div>
  );
}

/** The line's allowances, saved with the manage-line transaction. */
export function ManageAllowances({ o }: { o: Owned }) {
  const { line, sm } = o, t = sm.tokens.stable;
  const init = (): AllowanceRow[] => line.cards.map((c, i) => ({ holder: c.holder.hash, limit: formatUnits(c.limit, t.decimals), frozen: c.frozen, was: i }));
  const [rows, setRows] = useState<AllowanceRow[]>(init);
  const same = rows.length === line.cards.length && rows.every((r, i) => r.was === i && units(r.limit, t) === line.cards[i].limit && r.frozen === line.cards[i].frozen);
  const problem = sm.wallet?.keyHash !== line.ownerKey ? "Only the line's owner changes its allowances" : rowsProblem(rows, t) ?? (same ? "Change something first" : null);
  return (
    <Flow title="Allowances saved" subtitle="They pay from this line up to their monthly limit." next={[{ label: "Back to loan", href: "/app/user/loan" }]}>
      <AllowanceRows rows={rows} setRows={setRows} t={t} line={line} />
      <Sign market={o.m.ix} label="Save allowances" problem={problem}
        build={async (st) => st.manageLine(line.out, {
          cards: await Promise.all(rows.map(async (r): Promise<LineCard> => (r.was !== undefined
            ? { ...line.datum.cards[r.was], limit: units(r.limit, t), frozen: r.frozen }
            : { holder: await holderOf(r.holder), limit: units(r.limit, t), spent: 0n, periodStart: 0n, frozen: r.frozen }))),
        })} />
    </Flow>
  );
}

/** The wallet's latest movements (null while loading, "error" when the provider does not answer). */
export function useActivity(s: MarketSnapshot, count = 20) {
  const address = s.wallet?.address, unit = s.tokens.stable.unit;
  const [list, setList] = useState<Movement[] | null | "error">(null);
  useEffect(() => {
    if (!address) return;
    let live = true;
    void loadActivity(address, unit, count).then((r) => { if (live) setList(r ?? "error"); });
    return () => { live = false; };
  }, [address, unit, count, s.asOf]);
  return list;
}

/** Movement rows that open their receipt. */
export function MovementRows({ list, t, empty = "No movements yet." }: { list: Movement[] | null | "error"; t: Token; empty?: string }) {
  if (list === null) return <p className="l-hint" role="status">Reading the chain…</p>;
  if (list === "error") return <p className="l-hint">The chain provider did not answer. Try again in a moment.</p>;
  if (!list.length) return <p className="l-hint">{empty}</p>;
  return <>{list.map((x) => (
    <Row key={x.hash} name={x.title} sub={date(x.time)} href={RECEIPT(x.hash)} chevron
      value={x.net === 0n ? "" : `${x.net > 0n ? "+" : "−"}${money(x.net > 0n ? x.net : -x.net, t)}`} positive={x.net > 0n} />
  ))}</>;
}
