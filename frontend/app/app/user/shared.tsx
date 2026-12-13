"use client";

// What the User screens share: the gate, the wallet's lines and assets, borrowing caps, the suggested plan per line,
// and the success flow. Every figure comes from the snapshot; protocol math comes from quote.ts.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { formatShort, parseUnits } from "../../../lib/assets";
import { addMonths, schedule } from "../../../lib/installments";
import { scoped, type Line, type MarketColumn, type MarketSnapshot, type Token } from "../../../lib/market";
import { maxDebt, valueOf } from "../../../lib/quote";
import { useWallet } from "../../../lib/wallet";
import { Icon } from "../icons";
import { DoneContext, useApp } from "../shell";
import { Empty, Notice, Row, Success, useToast, type Action } from "../ui";
import { loadActivity, type Movement } from "../../../lib/activity";
import { dateLocale, t as tr } from "../../../lib/i18n";

export const RECEIPT = (hash: string) => `/app/user/receipt/${hash}`;

/** Money as text, two decimals at most. */
export const money = (q: bigint, t: Token) => formatShort(q, t.decimals, 2);
/** For drawings and the UI plan only. */
// Never Number(formatUnits(...)): it groups thousands with commas, and Number("3,700") is NaN.
export const num = (q: bigint, t: Token) => Number(q) / 10 ** t.decimals;
export const fmt = (n: number) => n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const units = (text: string, t: Token) => parseUnits(text.replace(",", "."), t.decimals) ?? 0n;
export const date = (d: Date | number) => new Date(d).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The snapshot with a wallet on Preprod, or the screen that says what is missing. */
export function Gate({ children }: { children: (s: MarketSnapshot) => ReactNode }) {
  const { market, connected, networkId } = useApp();
  const wallet = useWallet();
  // A Flow's success lives here, above the panels: the reload after a transaction can unmount the panel that signed it.
  const [done, setDone] = useState<Done | null>(null);
  if (done) return <Success title={done.title} subtitle={done.subtitle} hash={done.hash} actions={[{ label: tr("View receipt"), href: RECEIPT(done.hash), alt: true }, ...done.next]} />;
  return <ShowDone.Provider value={setDone}><Gated market={market} connected={connected} networkId={networkId} wallet={wallet}>{children}</Gated></ShowDone.Provider>;
}

type Done = { title: string; subtitle?: ReactNode; next: Action[]; hash: string };
const ShowDone = createContext<((d: Done) => void) | null>(null);

function Gated({ market, connected, networkId, wallet, children }: Pick<ReturnType<typeof useApp>, "market" | "connected" | "networkId"> & { wallet: ReturnType<typeof useWallet>; children: (s: MarketSnapshot) => ReactNode }) {
  if (market.status === "error") return <Notice tone="bad" title={tr("The chain did not answer")}>{market.reason}</Notice>;
  if (market.status === "none") return <Empty title={tr("No market deployed")}>{tr("This network has no Lintel market yet.")}</Empty>;
  const s = market.snapshot;
  if (s.wallet) return <>{children(s)}</>;
  const gate = connected && networkId !== 0
    ? <Notice title={tr("Switch Lace to Preprod")}>{tr("Lintel runs on the Cardano test network. Change the network in Lace and come back.")}</Notice>
    : <Empty title={tr("Connect Lace")} action={<button type="button" className="l-btn" onClick={() => void wallet.connect()} disabled={wallet.status === "connecting"}>{wallet.status === "connecting" ? tr("Connecting…") : tr("Connect Lace")}</button>}>
        {wallet.error ?? tr("Your balance, loans and assets live in your wallet.")}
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
export function capOf(s: MarketSnapshot, m: MarketColumn): { cap: bigint; reason?: string; /** The reason is the wallet's own line on this asset. */ lined: boolean } {
  const held = heldOf(s, m);
  const cap = m.price && m.pool ? (() => { const c = maxDebt(held, m.price.price, { ...m.settings.current, maxLtvBps: targetBps(m) }); return c < m.pool.cash ? c : m.pool.cash; })() : 0n;
  const lined = Boolean(m.pool && m.price?.fresh && m.lines.some((l) => l.ownerKey === s.wallet?.keyHash));
  const reason = !m.pool ? tr("No pool yet") : !m.price?.fresh ? tr("No fresh price")
    // One line per asset per wallet (enforced here, not on-chain): more on the same asset goes through that line.
    : lined ? tr("You already have a {ticker} line", { ticker: m.ticker })
    : !s.wallet?.roles.holder ? tr("Not enabled by the issuer") : held === 0n ? tr("No free collateral")
    : cap <= 0n ? tr("The pool is empty") : undefined;
  return { cap: reason ? 0n : cap, reason, lined };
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
  if (hash) return <Success title={title} subtitle={subtitle} hash={hash} actions={[{ label: tr("View receipt"), href: RECEIPT(hash), alt: true }, ...next]} />;
  return <DoneContext.Provider value={(label, h) => { if (show) show({ title, subtitle, next, hash: h }); else setHash(h); toast(tr("{label}: on-chain", { label })); }}>{children}</DoneContext.Provider>;
}

const ADDRESS = /^addr_test1[0-9a-z]+$/;
export const isAddress = (text: string) => ADDRESS.test(text.trim());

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

/** The icon of a movement: by what the library built, else by direction. */
export const movIcon = (x: Movement) => (x.label?.includes("repay") ? "pay" : x.label?.includes("open") ? "loan" : x.net > 0n ? "receive" : x.net < 0n ? "send" : "activity");
/** The signed amount of a movement, empty when no dollars moved. */
export const movAmount = (x: Movement, t: Token) => (x.net === 0n ? "" : `${x.net > 0n ? "+" : "−"}${money(x.net > 0n ? x.net : -x.net, t)}`);

/** Movement rows that open their receipt. `time` shows the hour instead of the date (for lists already grouped by day). */
export function MovementRows({ list, t, empty = tr("No movements yet."), time }: { list: Movement[] | null | "error"; t: Token; empty?: string; time?: boolean }) {
  if (list === null) return <p className="l-hint" role="status">{tr("Reading the chain…")}</p>;
  if (list === "error") return <p className="l-hint">{tr("The chain provider did not answer. Try again in a moment.")}</p>;
  if (!list.length) return <p className="l-hint">{empty}</p>;
  return <>{list.map((x) => (
    <Row key={x.hash} chip={<span className="l-ficha"><Icon name={movIcon(x)} size={18} /></span>} name={x.title} href={RECEIPT(x.hash)}
      sub={time ? new Date(x.time).toLocaleTimeString(dateLocale(), { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC" : date(x.time)}
      value={movAmount(x, t)} />
  ))}</>;
}
