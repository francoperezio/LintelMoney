"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { formatUnits, short } from "../../lib/assets";
import { actionBlock, errorText, loadMarket, stockyFor, type Block, type LineState, type MarketState, type Need, type Stocky, type Token } from "../../lib/market";
import { useWallet, WalletProvider } from "../../lib/wallet";
import { Icon } from "./icons";
import { activeHref, roleOf, ROLES, type RoleNav } from "./nav";
import { addressUrl, SigningSheet, ToastProvider, TxLink, txUrl } from "./ui/feedback";

export { TxLink, txUrl };

// What every screen shares: the market snapshot, whether a wallet is acting, why an action is off, and how to sign.

type Setup = typeof import("stocky-off-chain")["setup"];
type Built = Awaited<ReturnType<Stocky["build"]>>;
export type Build = (s: Stocky, setup: Setup) => Promise<Built>;

type App = {
  market: MarketState;
  connected: boolean;
  networkId: number | null;
  block: (need?: Need) => Block;
  reload: () => void;
  /** Builds with the wallet in `market` (default the first), signs in Lace and submits; `step` reports progress. Returns the hash. */
  sign: (build: Build, step: (text: string) => void, market?: number) => Promise<string>;
};
const AppContext = createContext<App | null>(null);

/** The market a Sign acts on when it names none (index of `marketsOf`): Manage market sets it per market. */
export const MarketIx = createContext(0);

/** Told when a signed action is on-chain, so the open card can show the result. */
export const DoneContext = createContext<(label: string, hash: string) => void>(() => {});

export function useApp(): App {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp needs the /app shell above it");
  return value;
}

export const amount = (quantity: bigint, token: Token) => `${formatUnits(quantity, token.decimals)} ${token.ticker}`;
export const percent = (bps: number | bigint) => `${formatUnits(BigInt(bps), 2)}%`;
export const day = (ms: number) => new Date(ms).toLocaleDateString("en", { dateStyle: "medium", timeZone: "UTC" });

const LINE_STATE: Record<LineState, [string, string]> = {
  healthy: ["Healthy", "ok"], watch: ["Spending stopped", "warn"], liquidatable: ["Can be liquidated", "bad"],
};
export function Health({ state }: { state: LineState }) {
  const [label, tone] = LINE_STATE[state];
  return <span className={`l-status${tone === "ok" ? "" : ` ${tone}`}`}>{label}</span>;
}

type Phase = { phase: "idle" } | { phase: "busy"; text: string } | { phase: "sent" | "done"; hash: string } | { phase: "error"; text: string };

/**
 * One action: what will be signed, the button, then the hash and its state.
 * Hidden behind the reason when the wallet may not act; the form above it keeps its values on failure.
 */
export function Sign({ need = "wallet", label, summary, problem, build, market }: { need?: Need; label: string; summary?: ReactNode; problem?: string | null; build: Build; /** Index of the market `build` acts on. */ market?: number }) {
  const app = useApp();
  const { address } = useWallet();
  const done = useContext(DoneContext);
  const scope = useContext(MarketIx);
  const ix = market ?? scope;
  const [state, setState] = useState<Phase>({ phase: "idle" });
  const blocked = app.block(need);
  if (blocked?.hide) return <p className="l-hint">{blocked.reason}</p>;
  async function go() {
    setState({ phase: "busy", text: "Building the transaction…" });
    try {
      const hash = await app.sign(build, (text) => setState({ phase: "busy", text }), ix);
      setState({ phase: "sent", hash });
      await waitFor(hash, address);
      setState({ phase: "done", hash });
      app.reload();
      done(label, hash);
    } catch (cause) {
      console.error(cause);
      setState({ phase: "error", text: errorText(cause) });
    }
  }
  return (
    <div className="l-signrow">
      {summary && <p className="l-p">{summary}</p>}
      <button type="button" className="l-btn" onClick={() => void go()} disabled={Boolean(blocked || problem) || state.phase === "busy" || state.phase === "sent"}>{label}</button>
      {blocked ? <p className="l-hint">{blocked.reason}</p> : problem ? <p className="l-err">{problem}</p> : null}
      {state.phase === "busy" && <p className="l-hint" role="status">{state.text.replace(/…$/, "")}<Dots /></p>}
      {state.phase === "busy" && state.text === SIGN_STEP && <SigningSheet />}
      {(state.phase === "sent" || state.phase === "done") && <p className="l-hint" role="status">{state.phase === "sent" ? "Submitted, waiting for the chain:" : "On-chain:"} <TxLink hash={state.hash} />{state.phase === "sent" && <Dots />}</p>}
      {state.phase === "error" && <p className="l-err" role="alert">{state.text}</p>}
    </div>
  );
}

/** The step text `sign` reports while Lace asks; `Sign` shows the signing sheet during it. */
export const SIGN_STEP = "Sign in Lace…";

/** Three dots that hop in turn while something is on its way. */
export function Dots() {
  return <span className="l-dots" aria-hidden="true"><i /><i /><i /></span>;
}

/**
 * Polls until the chain shows the transaction; throws after five minutes so a dropped transaction never reads as done.
 * With the wallet's address it waits until that address lists the tx's change, since the indexer updates address
 * UTxOs after the tx itself and the reload that follows reads them. After a minute the tx alone is enough.
 */
export async function waitFor(hash: string, address?: string | null) {
  const s = await stockyFor(null);
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    if (address && i < 12) {
      if ((await s.provider.fetchAddressUTxOs(address).catch(() => [])).some((u) => u.input.txHash === hash)) return;
    } else if ((await s.provider.fetchUTxOs(hash).catch(() => [])).length) return;
  }
  throw new Error(`Not on-chain after five minutes: look up ${hash.slice(0, 10)}… in the explorer before trying again`);
}

function Frame({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const pathname = usePathname();
  const [market, setMarket] = useState<MarketState | null>(null);
  const [tick, setTick] = useState(0);
  const connected = wallet.status === "connected";
  const preprod = connected && wallet.networkId === 0 ? wallet.api : null;

  useEffect(() => {
    let current = true;
    void loadMarket(preprod).then((state) => { if (current) setMarket(state); });
    return () => { current = false; };
  }, [preprod, tick]);

  const refreshWallet = wallet.refresh;
  // Everything on screen follows the chain without Ctrl-R: a read every 20 s (about one block) while the tab is
  // visible, and one on coming back to it. Covers dollars and assets received from other wallets and others' actions.
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") { setTick((t) => t + 1); refreshWallet().catch(() => {}); } };
    const timer = setInterval(again, 20_000);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [refreshWallet]);

  // A stale price pauses a market: when a price is over an hour old, ask the demo operator to republish (it only signs
  // for old feeds), then read again.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || market?.status !== "live" || market.snapshot.markets.every((m) => !m.pool || (m.price?.fresh && Date.now() - m.price.created < 3_600_000))) return;
    asked.current = true;
    void fetch("/api/oracle", { method: "POST" }).then((r) => r.json()).then((b: { done?: Record<string, string> }) => { if (b.done && Object.keys(b.done).length) setTick((t) => t + 1); }, () => {});
  }, [market]);

  const reload = useCallback(() => { setTick((t) => t + 1); void wallet.refresh(); }, [wallet]);
  const app = useMemo<App | null>(() => market && {
    market, connected, networkId: wallet.networkId, reload,
    block: (need = "wallet") => actionBlock(market, { connected, networkId: wallet.networkId }, need),
    sign: async (build, step, ix) => {
      const s = await stockyFor(preprod, ix);
      const built = await build(s, (await import("stocky-off-chain")).setup);
      // The demo wallet signs in the page: no Lace sheet to wait for.
      step(wallet.kind === "demo" ? "Signing with the demo wallet…" : SIGN_STEP);
      const hash = await s.send(built);
      return hash;
    },
  }, [market, connected, wallet.networkId, wallet.kind, preprod, reload]);

  const role = roleOf(pathname);

  return (
    <div className={`l-frame${role ? " has-side" : ""}`}>
      <div className="l-body">
        {role && <Sidebar role={role} pathname={pathname} />}
        <main className="l-main">
          <header className="l-strip">
            <Link href="/" className="l-brand" aria-label="Lintel, back to the landing"><Symbol />Lintel</Link>
            <nav className="l-roles" aria-label="See the app as">
              {ROLES.map((r) => (
                <Link key={r.key} href={`/app/${r.key}`} className="l-role" aria-current={role?.key === r.key ? "page" : undefined}>{r.title}</Link>
              ))}
            </nav>
            <div className="l-strip-side">
              <Link href="/app/judges" className="l-jlink" aria-current={pathname === "/app/judges" ? "page" : undefined}>For judges</Link>
              <div className="l-strip-acct"><Account /></div>
            </div>
          </header>
          {wallet.error && <p className="l-jnote" role="alert">{wallet.error}</p>}
          {connected && wallet.networkId !== 0 && <p className="l-jnote" role="alert">Switch Lace to Preprod: Lintel runs on the Cardano test network.</p>}
          {app ? <AppContext.Provider value={app}>{children}</AppContext.Provider> : <Loader />}
        </main>
      </div>
      {role && <TabBar role={role} pathname={pathname} />}
    </div>
  );
}

/** The brand mark: one bronze lintel over two posts. */
export function Symbol() {
  return <span className="l-symbol" aria-hidden="true"><i /><i /><i /></span>;
}

/** Desktop nav (≥900px): optional primary button, the role's tabs, an optional section, and who is acting. */
function Sidebar({ role, pathname }: { role: RoleNav; pathname: string }) {
  const items = [...role.tabs, ...(role.section?.items ?? []), ...(role.cta ? [role.cta] : [])];
  const current = activeHref(pathname, items.map((i) => i.href));
  const link = (i: { href: string; label: string; icon: string }) => (
    <Link key={i.href} href={i.href} className="l-navi" aria-current={current === i.href ? "page" : undefined}><Icon name={i.icon} />{i.label}</Link>
  );
  return (
    <aside className="l-side" aria-label={`${role.title} navigation`}>
      <Link href="/" className="l-brand l-side-brand" aria-label="Lintel, back to the landing"><Symbol />Lintel</Link>
      {role.cta && <Link href={role.cta.href} className="l-btn l-side-cta" aria-current={current === role.cta.href ? "page" : undefined}><Icon name={role.cta.icon} />{role.cta.label}</Link>}
      <nav aria-label={role.title}>{role.tabs.map(link)}</nav>
      {role.section && <nav aria-label={role.section.title}><p className="l-side-h">{role.section.title}</p>{role.section.items.map(link)}</nav>}
      <Account role={role} />
    </aside>
  );
}

/** Phone nav (<900px): the role's tabs at the bottom; the highlighted tab is the longest matching prefix. */
function TabBar({ role, pathname }: { role: RoleNav; pathname: string }) {
  const current = activeHref(pathname, role.tabs.map((t) => t.href));
  return (
    <nav className="l-tabbar" aria-label={role.title}>
      {role.tabs.map((t) => <Link key={t.href} href={t.href} className="l-tab" aria-current={current === t.href ? "page" : undefined}><Icon name={t.icon} size={24} />{t.label}</Link>)}
    </nav>
  );
}

/**
 * The wallet, in one place: in the sidebar's footer (with the role's avatar) or, without a sidebar, a pill in the top strip.
 * Disconnected it is the way in (Connect or Install Lace); connected it opens upward or downward to the address, the ada
 * balance, copy, the explorer and Disconnect.
 */
function Account({ role }: { role?: RoleNav }) {
  const wallet = useWallet();
  const menu = useRef<HTMLDetailsElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menu.current?.contains(event.target as Node)) menu.current?.removeAttribute("open");
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", close); };
  }, []);
  const address = wallet.status === "connected" ? wallet.address : null;
  const where = role ? "l-me" : "l-me top";
  if (!address) {
    const busy = wallet.status === "connecting";
    const way = wallet.installed
      ? <button type="button" className={role ? "l-btn sm" : "l-wbtn"} onClick={() => void wallet.connect()} disabled={busy}>{busy ? "Connecting…" : "Connect Lace"}</button>
      : <a className={role ? "l-btn sm" : "l-wbtn"} href="https://www.lace.io" target="_blank" rel="noreferrer">Install Lace</a>;
    const demo = <Link className={role ? "l-btn sm alt" : "l-wbtn alt"} href="/app/demo">Try without a wallet</Link>;
    if (!role) return <>{demo}{way}</>;
    return (
      <div className={`${where} off`}>
        <span className="l-me-row"><span className="l-avatar" aria-hidden="true">{role.ident.letter}</span><span><b>{role.ident.name}</b><small>{role.ident.detail}</small></span></span>
        {way}
        {demo}
      </div>
    );
  }
  const lovelace = wallet.holdings.find((h) => h.policyId === "")?.quantity;
  const ada = lovelace === undefined ? null : (Number(lovelace) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const copy = () => void navigator.clipboard.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <details className={where} ref={menu}>
      <summary aria-label="Your wallet">
        {role ? (
          <span className="l-me-row">
            <span className="l-avatar" aria-hidden="true">{role.ident.letter}</span>
            <span><b>{role.ident.name}</b><small className="l-mono"><i className="l-acct-dot" aria-hidden="true" />{short(address, 8, 4)}</small></span>
            <Icon name="chevron" size={16} />
          </span>
        ) : <span className="l-wbtn"><i className="l-acct-dot" aria-hidden="true" />{short(address, 6, 4)}</span>}
      </summary>
      <div className="l-me-menu">
        <div className="l-me-head">
          <span><small>Balance</small><b>{ada ?? "—"} <em>ADA</em></b></span>
          <span className="l-me-net"><i className="l-acct-dot" aria-hidden="true" />{wallet.networkId !== 0 ? "Wrong network" : wallet.kind === "demo" ? "Demo wallet · Preprod" : "Preprod"}</span>
        </div>
        <button type="button" className="l-me-addr" onClick={copy} title={address} aria-label={copied ? "Address copied" : "Copy address"}>
          <span className="l-mono">{short(address, 12, 6)}</span>
          <span className="l-me-copy">{copied ? <><Icon name="check" size={16} />Copied</> : <Icon name="copy" size={16} />}</span>
        </button>
        {wallet.kind === "demo" && <p className="l-hint l-me-note">A demo wallet: its words live in this browser only and it holds test funds with no value.</p>}
        <a className="l-me-item" href={addressUrl(address)} target="_blank" rel="noreferrer"><Icon name="external" size={18} />View on explorer</a>
        <button type="button" className="l-me-item out" onClick={() => { menu.current?.removeAttribute("open"); wallet.disconnect(); }}><Icon name="logout" size={18} />{wallet.kind === "demo" ? "Exit demo (forgets this wallet)" : "Disconnect"}</button>
      </div>
    </details>
  );
}

const LOADING = ["Reading the market", "Reading the pool", "Checking open lines", "Reading the price feed", "Reading the risk settings", "Matching your wallet"];

/** Centered wheel of phrases while the market loads: a new one rolls in every 800 ms. */
function Loader() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTurn((n) => n + 1), 800);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="l-loader" role="status">
      <span className="l-sr">Reading the market</span>
      <span className="l-wheel" aria-hidden="true">
        {/* The key remounts both lines each turn, which restarts their animations. */}
        {turn > 0 && <span key={`out-${turn}`} className="out">{LOADING[(turn - 1) % LOADING.length]}</span>}
        <span key={`in-${turn}`} className="in">{LOADING[turn % LOADING.length]}</span>
      </span>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <WalletProvider>
      <ToastProvider>
        <Frame>{children}</Frame>
      </ToastProvider>
    </WalletProvider>
  );
}
