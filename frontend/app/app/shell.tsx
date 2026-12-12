"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { formatUnits, short } from "../../lib/assets";
import { actionBlock, errorText, loadMarket, stockyFor, type Block, type LineState, type MarketState, type Need, type Stocky, type Token } from "../../lib/market";
import { useWallet, WalletProvider } from "../../lib/wallet";

const EXPLORER = "https://preprod.cardanoscan.io/";
const TABS = [["user", "My line"], ["admin", "Manage market"], ["provider", "Liquidity"], ["issuer", "Assets"]] as const;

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
export const txUrl = (hash: string) => `${EXPLORER}transaction/${hash}`;
export const TxLink = ({ hash }: { hash: string }) => <a className="mono" href={txUrl(hash)} target="_blank" rel="noreferrer">{short(hash, 8, 6)}</a>;

const LINE_STATE: Record<LineState, [string, string]> = {
  healthy: ["Healthy", "ok"], watch: ["Spending stopped", "warn"], liquidatable: ["Can be liquidated", "bad"],
};
export function Health({ state }: { state: LineState }) {
  const [label, tone] = LINE_STATE[state];
  return <span className={`tag ${tone}`}>{label}</span>;
}

type Phase = { phase: "idle" } | { phase: "busy"; text: string } | { phase: "sent" | "done"; hash: string } | { phase: "error"; text: string };

/**
 * One action: what will be signed, the button, then the hash and its state.
 * Hidden behind the reason when the wallet may not act; the form above it keeps its values on failure.
 */
export function Sign({ need = "wallet", label, summary, problem, build, market }: { need?: Need; label: string; summary?: ReactNode; problem?: string | null; build: Build; /** Index of the market `build` acts on. */ market?: number }) {
  const app = useApp();
  const done = useContext(DoneContext);
  const scope = useContext(MarketIx);
  const ix = market ?? scope;
  const [state, setState] = useState<Phase>({ phase: "idle" });
  const blocked = app.block(need);
  if (blocked?.hide) return <p className="hint">{blocked.reason}</p>;
  async function go() {
    setState({ phase: "busy", text: "Building the transaction…" });
    try {
      const hash = await app.sign(build, (text) => setState({ phase: "busy", text }), ix);
      setState({ phase: "sent", hash });
      await waitFor(hash);
      setState({ phase: "done", hash });
      app.reload();
      done(label, hash);
    } catch (cause) {
      console.error(cause);
      setState({ phase: "error", text: errorText(cause) });
    }
  }
  return (
    <>
      {summary && <p>{summary}</p>}
      <div className="actions">
        <button className="primary" onClick={() => void go()} disabled={Boolean(blocked || problem) || state.phase === "busy" || state.phase === "sent"}>{label}</button>
        {blocked ? <span className="hint">{blocked.reason}</span> : problem ? <span className="error">{problem}</span> : null}
        {state.phase === "busy" && <span className="hint" role="status">{state.text.replace(/…$/, "")}<Dots /></span>}
        {(state.phase === "sent" || state.phase === "done") && <span className="hint" role="status">{state.phase === "sent" ? "Submitted, waiting for the chain:" : "On-chain:"} <TxLink hash={state.hash} />{state.phase === "sent" && <Dots />}</span>}
      </div>
      {state.phase === "error" && <p className="error" role="alert">{state.text}</p>}
    </>
  );
}

/** Three dots that hop in turn while something is on its way. */
export function Dots() {
  return <span className="dots" aria-hidden="true"><i /><i /><i /></span>;
}

/** Polls until the chain shows the transaction's outputs, up to five minutes. */
async function waitFor(hash: string) {
  const s = await stockyFor(null);
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    if ((await s.provider.fetchUTxOs(hash).catch(() => [])).length) return;
  }
}

function Frame({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [pathname]);
  const [market, setMarket] = useState<MarketState | null>(null);
  const [tick, setTick] = useState(0);
  const connected = wallet.status === "connected";
  const preprod = connected && wallet.networkId === 0 ? wallet.api : null;

  useEffect(() => {
    let current = true;
    void loadMarket(preprod).then((state) => { if (current) setMarket(state); });
    return () => { current = false; };
  }, [preprod, tick]);

  const reload = useCallback(() => { setTick((t) => t + 1); void wallet.refresh(); }, [wallet]);
  const app = useMemo<App | null>(() => market && {
    market, connected, networkId: wallet.networkId, reload,
    block: (need = "wallet") => actionBlock(market, { connected, networkId: wallet.networkId }, need),
    sign: async (build, step, ix) => {
      const s = await stockyFor(preprod, ix);
      const built = await build(s, (await import("stocky-off-chain")).setup);
      step("Sign in Lace…");
      const hash = await s.send(built);
      return hash;
    },
  }, [market, connected, wallet.networkId, preprod, reload]);

  return (
    <div className="app">
      <header className="bar">
        <div className="bar-in">
          <Link href="/" className="brand" aria-label="LintelMoney, back to the landing">LintelMoney</Link>
          <button type="button" className="burger" aria-label="Menu" aria-expanded={menu} aria-controls="screens" onClick={() => setMenu(!menu)}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">{menu ? <path d="M5 5l10 10M15 5L5 15" /> : <path d="M3 6h14M3 10h14M3 14h14" />}</svg>
          </button>
          <nav id="screens" className={menu ? "tabs open" : "tabs"} aria-label="Screens">
            {TABS.map(([slug, label]) => (
              <Link key={slug} href={`/app/${slug}`} aria-current={pathname === `/app/${slug}` || pathname.startsWith(`/app/${slug}/`) ? "page" : undefined}>{label}</Link>
            ))}
            <Link href="/app/judges" className="mobile-only" aria-current={pathname === "/app/judges" ? "page" : undefined}>For judges</Link>
          </nav>
          <div className="account">
            <Link href="/app/judges" className="tab" aria-current={pathname === "/app/judges" ? "page" : undefined}>For judges</Link>
            {connected && wallet.address ? (
              <AccountMenu address={wallet.address} disconnect={wallet.disconnect} />
            ) : wallet.installed ? (
              <button onClick={() => void wallet.connect()} disabled={wallet.status === "connecting"}>{wallet.status === "connecting" ? "Connecting…" : "Connect Lace"}</button>
            ) : (
              <a className="button" href="https://www.lace.io" target="_blank" rel="noreferrer">Install Lace</a>
            )}
          </div>
        </div>
        {wallet.error && <p className="error bar-note" role="alert">{wallet.error}</p>}
        {connected && wallet.networkId !== 0 && <p className="error bar-note" role="alert">Switch Lace to Preprod: LintelMoney runs on the Cardano test network.</p>}
      </header>
      <main>
        {app ? <AppContext.Provider value={app}>{children}</AppContext.Provider> : <Loader />}
      </main>
    </div>
  );
}

/** The connected wallet as one button the size of "Connect Lace": it opens the address and the way out. */
function AccountMenu({ address, disconnect }: { address: string; disconnect: () => void }) {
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
  const copy = () => void navigator.clipboard.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <details className="menu" ref={menu}>
      <summary className="button"><i className="dot" aria-hidden="true" />Settings</summary>
      <div className="menu-list">
        <span className="mono" title={address}>{short(address, 12, 6)}</span>
        <button className="item" onClick={copy}>{copied ? "Copied" : "Copy my address"}</button>
        <button className="item" onClick={disconnect}>Disconnect</button>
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
    <div className="loader" role="status">
      <span className="sr">Reading the market</span>
      <span className="wheel" aria-hidden="true">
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
      <Frame>{children}</Frame>
    </WalletProvider>
  );
}
