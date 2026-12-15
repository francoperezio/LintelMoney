"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { addTransitionType, createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState, ViewTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { formatUnits, short } from "../../lib/assets";
import { dateLocale, getLang, t } from "../../lib/i18n";
import { actionBlock, errorText, loadMarket, stockyFor, type Block, type LineState, type MarketState, type Need, type Stocky, type Token } from "../../lib/market";
import { useWallet, WalletProvider } from "../../lib/wallet";
import { pickLang } from "../lang";
import { COPY, ROLE_DEVICE, ROLE_HREF, type RoleId } from "./bar/copy";
import { DemoBar, NextView } from "./bar/DemoBar";
import { JudgesTour, useJudgesTour } from "./bar/JudgesTour";
import { Icon } from "./icons";
import { activeHref, roleOf, type RoleNav } from "./nav";
import { addressUrl, SigningSheet, ToastProvider, TxLink, txUrl } from "./ui/feedback";
import { AssetChip, ISO_PATHS } from "./ui";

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
export const day = (ms: number) => new Date(ms).toLocaleDateString(dateLocale(), { dateStyle: "medium", timeZone: "UTC" });

const LINE_STATE: Record<LineState, [string, string]> = {
  healthy: ["Healthy", "ok"], watch: ["Spending stopped", "warn"], liquidatable: ["Can be liquidated", "bad"],
};
export function Health({ state }: { state: LineState }) {
  const [label, tone] = LINE_STATE[state];
  return <span className={`l-status${tone === "ok" ? "" : ` ${tone}`}`}>{t(label)}</span>;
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
      {blocked ? <p className="l-hint">{blocked.reason}</p> : problem ? <p className={/^(Type|Choose|Pick|Escribe|Elige|Digite|Escolha) /.test(problem) ? "l-hint" : "l-err"}>{problem}</p> : null}
      {state.phase === "busy" && <p className="l-hint" role="status">{t(state.text).replace(/…$/, "")}<Dots /></p>}
      {state.phase === "busy" && state.text === SIGN_STEP && <SigningSheet />}
      {state.phase === "busy" && state.text === DEMO_SIGN_STEP && <SigningSheet title={t("Signing with the demo wallet")} text={t("Signed in this page, no approval needed")} />}
      {(state.phase === "sent" || state.phase === "done") && <p className="l-hint" role="status">{state.phase === "sent" ? t("Submitted, waiting for the chain:") : t("On-chain:")} <TxLink hash={state.hash} />{state.phase === "sent" && <Dots />}</p>}
      {state.phase === "error" && <p className="l-err" role="alert">{state.text}</p>}
    </div>
  );
}

/** The step text `sign` reports while Lace asks; `Sign` shows the signing sheet during it. */
export const SIGN_STEP = "Sign in Lace…";
const DEMO_SIGN_STEP = "Signing with the demo wallet…";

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
  const start = Date.now();
  while (Date.now() - start < 300_000) {
    await new Promise((r) => setTimeout(r, 1000));
    if (address && Date.now() - start < 60_000) {
      if ((await s.provider.fetchAddressUTxOs(address).catch(() => [])).some((u) => u.input.txHash === hash)) return;
    } else if ((await s.provider.fetchUTxOs(hash).catch(() => [])).length) return;
  }
  throw new Error(t("Not on-chain after five minutes: look up {hash}… in the explorer before trying again", { hash: hash.slice(0, 10) }));
}

/**
 * The one animated view: the screen area on desktop, the phone's screen on the phone (classes in globals.css, "View transitions").
 * A navigation is an update of its content, and its type picks the motion: `forward` into a sub-screen, `back` out of it,
 * `role` on a change of role, a crossfade with a short rise otherwise. Phone and desktop share the name, so the switch morphs.
 */
const VIEW = { forward: "l-vt l-fwd", back: "l-vt l-back", role: "l-vt l-role", default: "l-vt l-page" };
const PHONE_VIEW = { forward: `${VIEW.forward} l-ph`, back: `${VIEW.back} l-ph`, role: `${VIEW.role} l-ph`, default: `${VIEW.default} l-ph` };
const FORWARD = ["forward"];
function View({ phone, children }: { phone?: boolean; children: ReactNode }) {
  return <ViewTransition name="l-view" default="none" update={phone ? PHONE_VIEW : VIEW} share="l-morph">{children}</ViewTransition>;
}

function Frame({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const pathname = usePathname();
  const [market, setMarket] = useState<MarketState | null>(null);
  const [tick, setTick] = useState(0);
  const readFor = useRef<unknown>(undefined);
  const connected = wallet.status === "connected";
  const preprod = connected && wallet.networkId === 0 ? wallet.api : null;

  useEffect(() => {
    let current = true;
    // A refresh that fails keeps the last good read of the same wallet on screen; the next one replaces it.
    void loadMarket(preprod).then((state) => {
      if (!current) return;
      const same = readFor.current === preprod;
      if (state.status === "live") readFor.current = preprod;
      setMarket((last) => (state.status === "error" && last?.status === "live" && same ? last : state));
    });
    return () => { current = false; };
  }, [preprod, tick]);

  const refreshWallet = wallet.refresh;
  // Everything on screen follows the chain without Ctrl-R: a read every 60 s while the tab is visible, and one on
  // coming back to it unless the last was under 30 s ago. Each read is a burst of provider requests, and the provider
  // rate-limits: keep this slow. A transaction's own screen reloads right after it, so nothing waits on this timer.
  useEffect(() => {
    let last = Date.now();
    const again = (gap: number) => {
      if (document.visibilityState !== "visible" || Date.now() - last < gap) return;
      last = Date.now();
      setTick((t) => t + 1);
      refreshWallet().catch(() => {});
    };
    const back = () => again(30_000);
    const timer = setInterval(() => again(0), 60_000);
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", back); };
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
      step(wallet.kind === "demo" ? DEMO_SIGN_STEP : SIGN_STEP);
      const hash = await s.send(built);
      return hash;
    },
  }, [market, connected, wallet.networkId, wallet.kind, preprod, reload]);

  const role = roleOf(pathname);
  const [device, setDevice] = useDevice();
  const phone = device === "phone";
  const router = useRouter();
  // Switching role applies its device (user on the phone, the rest on desktop); the judge may change it after.
  const changeRole = useCallback((r: RoleId) => startTransition(() => { addTransitionType("role"); setDevice(ROLE_DEVICE[r]); router.push(ROLE_HREF[r], { transitionTypes: ["role"] }); }), [setDevice, router]);
  // The guide starts on the user's phone, and opens by itself only on a role's screen (never over the demo setup or the judges page).
  const [tourOpen, openTour, closeTour] = useJudgesTour(() => { setDevice("phone"); if (role?.key !== "user") router.push(ROLE_HREF.user); }, Boolean(role));
  const pickWallet = (w: "test" | "lace") => {
    if (w === "test") { if (wallet.kind !== "demo") window.location.assign("/app/demo"); return; }
    if (!wallet.installed) { window.open("https://www.lace.io", "_blank", "noopener"); return; }
    if (wallet.kind !== "demo") { if (wallet.status !== "connected") void wallet.connect(); return; }
    // Leaving the demo forgets its words, so ask first.
    if (window.confirm(t("Leave the demo? This forgets the demo wallet in this browser."))) { wallet.disconnect(); void wallet.connect(); }
  };

  const main = (
    <main className="l-main">
      {wallet.error && <p className="l-jnote" role="alert">{wallet.error}</p>}
      {connected && wallet.networkId !== 0 && <p className="l-jnote" role="alert">{t("Switch Lace to Preprod: Lintel runs on the Cardano test network.")}</p>}
      {app ? <AppContext.Provider value={app}>{children}</AppContext.Provider> : <Loader />}
    </main>
  );
  const body = (
    <div className="l-app" data-guia={phone ? undefined : "app"}>
      <div className="l-body">
        {role && <Sidebar role={role} pathname={pathname} />}
        {phone ? main : <View>{main}</View>}
      </div>
    </div>
  );
  // Fixed layers sit outside the container: container queries would pin them to it.
  const layers = <>{role && <TabBar role={role} pathname={pathname} />}<div id="l-layer" /></>;

  return (
    <div className={`l-frame${role ? " has-side" : ""}${phone ? " is-phone" : ""}${role?.subs && !(Array.isArray(role.subs) ? role.subs : role.tabs.map((t) => t.href)).includes(pathname) ? " is-sub" : ""}`}>
      <DemoBar
        role={role?.key ?? null}
        onRoleChange={changeRole}
        device={device}
        onDeviceChange={(d) => startTransition(() => setDevice(d))}
        wallet={wallet.status !== "connected" ? null : wallet.kind === "demo" ? "test" : "lace"}
        onWalletChange={pickWallet}
        lang={getLang()}
        onLangChange={pickLang}
        onOpenGuide={openTour}
        judgesHref="/app/judges"
      />
      {phone ? <Phone role={role} onRole={changeRole}>{body}{layers}</Phone> : <>{body}{layers}</>}
      <JudgesTour open={tourOpen} lang={getLang()} onClose={closeTour} />
    </div>
  );
}

/** Phone or desktop, from the judge bar; kept in localStorage. Under 900px wide there is no choice: the page is the phone. */
function useDevice(): ["phone" | "desktop", (d: "phone" | "desktop") => void] {
  const [device, set] = useState<"phone" | "desktop">("desktop");
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 900px)");
    const read = () => { let saved = null; try { saved = localStorage.getItem("lintel.device"); } catch { /* none */ } set(wide.matches && saved === "phone" ? "phone" : "desktop"); };
    read();
    wide.addEventListener("change", read);
    return () => wide.removeEventListener("change", read);
  }, []);
  const pick = useCallback((d: "phone" | "desktop") => { try { localStorage.setItem("lintel.device", d); } catch { /* best effort */ } set(window.matchMedia("(min-width: 900px)").matches ? d : "desktop"); }, []);
  return [device, pick];
}

/** The app inside a phone (island, status bar, home indicator), scaled to fit the window, with who you are beside it. */
function Phone({ role, onRole, children }: { role: RoleNav | null; onRole: (r: RoleId) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fit = () => {
      const el = ref.current; if (!el) return;
      const top = el.parentElement?.getBoundingClientRect().top ?? 0;
      const k = Math.max(0.62, Math.min(1, (window.innerHeight - top - 48) / 872));
      el.style.transform = `scale(${k})`; el.style.marginBottom = `${-872 * (1 - k)}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div className="l-stage">
      {role && <section className="l-info" aria-live="polite"><p className="eb">{t("You are seeing the app as")}</p><h2>{t(role.title)}</h2><p>{t(ROLE_DESC[role.key]!)}</p><p className="l-try"><b>{COPY[getLang()].stage.tryThis}</b> {COPY[getLang()].roles[role.key].tryThis}</p><NextView role={role.key} lang={getLang()} onRoleChange={onRole} /></section>}
      <div className="l-phone" ref={ref} data-guia="app">
        {/* The screen is the animated view: its own clip keeps a sliding page inside the bezel. */}
        <View phone>
          <div className="l-screen">
            <div className="l-island" aria-hidden="true" />
            <div className="l-sbar" aria-hidden="true"><span>9:41</span><span /></div>
            <div className="l-scroll">{children}</div>
            <div className="l-homebar" aria-hidden="true" />
          </div>
        </View>
      </div>
    </div>
  );
}

const ROLE_DESC: Record<string, string> = {
  user: "Holds tokenized gold, silver or Berkshire. Needs dollars and does not want to sell: borrows USDrf with the assets as collateral.",
  provider: "Puts USDrf in the market of their choice. Loans come out of that pool, and the lender earns the interest borrowers pay.",
  admin: "The operator. Opens one market per asset, sets the risk rules and watches that the loans stay healthy.",
  issuer: "Issues the tokens. Sees how much is used as collateral, asks its data for any chart, and buys back lines past due.",
};

/** The brand mark: the approved isotype, three arcs. */
export function Symbol() {
  return <svg className="l-iso" viewBox="-607.457 -517.457 907.757 755.198" aria-hidden="true"><g fill="currentColor">{ISO_PATHS.map((d) => <path key={d} d={d} />)}</g></svg>;
}

/** The approved wordmark. */
function Wordmark() {
  return <svg className="l-logo" viewBox="550.822 -591.954 2694.657 856.161" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M602.642 -458.504L759.759 -458.504L759.759 5.062L1015.074 5.062L1015.074 162.179L602.642 162.179ZM1083.193 -295.725L1240.311 -295.725L1240.311 162.179L1083.193 162.179ZM1091.049 -397.851A70.703 70.703 0 1 1 1232.455 -397.851A70.703 70.703 0 1 1 1091.049 -397.851ZM1299.76 162.179L1299.76 -295.725L1564.895 -295.725A265.135 157.117 0 0 1 1830.03 -138.608L1830.03 162.179L1672.913 162.179L1672.913 -99.329A108.018 78.559 0 0 0 1564.895 -177.887A108.018 78.559 0 0 0 1456.877 -99.329L1456.877 162.179ZM1932.475 -419.579L2089.592 -419.579L2089.592 -295.725L2309.556 -295.725L2309.556 -177.887L2089.592 -177.887L2089.592 -42.073A47.135 86.414 0 0 0 2136.727 44.341L2305.628 44.341L2305.628 162.179L2136.727 162.179A204.252 204.252 0 0 1 1932.475 -42.073L1932.475 -177.887L1844.096 -177.887L1844.096 -295.725L1932.475 -295.725ZM2996.257 -43.205A337.802 244.664 0 1 0 2948.899 60.053L2660.026 60.053A180.685 126.826 0 0 1 2482.488 -43.205ZM2492.283 -113.908A180.685 126.826 0 0 1 2827.768 -113.908ZM3036.541 -408.297L3193.658 -540.134L3193.658 80.549L3036.541 212.386Z" /></svg>;
}

/** Desktop nav (≥900px): optional primary button, the role's tabs, an optional section, and who is acting. */
function Sidebar({ role, pathname }: { role: RoleNav; pathname: string }) {
  // Where every non-tab screen is a sub-screen (`subs`), the button is never the current item: its tab stays lit, as in the prototype.
  const items = [...role.tabs, ...(role.section?.items ?? []), ...(role.cta && !role.subs ? [role.cta] : [])];
  const current = activeHref(pathname, items.map((i) => i.href));
  const link = (i: { href: string; label: string; icon: string }) => (
    <Link key={i.href} href={i.href} className="l-navi" aria-current={current === i.href ? "page" : undefined}>{i.icon.startsWith("asset:") ? <AssetChip ticker={i.icon.slice(6)} /> : <Icon name={i.icon} />}{t(i.label)}</Link>
  );
  return (
    <aside className="l-side" aria-label={t("{role} navigation", { role: t(role.title) })}>
      <Link href="/" className="l-brand l-side-brand" aria-label={t("Lintel, back to the landing")}><Symbol /><Wordmark /></Link>
      {role.cta && <Link href={role.cta.href} transitionTypes={FORWARD} className="l-btn l-side-cta" aria-current={current === role.cta.href ? "page" : undefined}><Icon name={role.cta.icon} />{t(role.cta.label)}</Link>}
      <nav aria-label={t(role.title)}>{role.tabs.map(link)}</nav>
      {role.section && <nav aria-label={t(role.section.title)}><p className="l-side-h">{t(role.section.title)}</p>{role.section.items.map(link)}</nav>}
      <Account role={role} />
    </aside>
  );
}

/** Phone nav (<900px): a pill with the role's tabs (icons) and, beside it, the round primary action; the highlighted tab is the longest matching prefix. */
function TabBar({ role, pathname }: { role: RoleNav; pathname: string }) {
  const current = activeHref(pathname, role.tabs.map((t) => t.href));
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);
  const layer = open && typeof document !== "undefined" ? document.getElementById("l-layer") : null;
  return (
    <nav className="l-tabbar" aria-label={t(role.title)}>
      <div className="pill">{role.tabs.map((tab) => <Link key={tab.href} href={tab.href} className="l-tab" aria-label={t(tab.label)} aria-current={current === tab.href ? "page" : undefined}><Icon name={tab.icon} size={22} /></Link>)}</div>
      {role.more
        ? <button type="button" className="more" aria-label={role.more.slice(0, 3).map((m) => t(m.label)).join(", ")} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="borrow" size={26} /></button>
        : role.cta && <Link href={role.cta.href} transitionTypes={FORWARD} className="more" aria-label={t(role.cta.label)}><Icon name={role.cta.icon} size={26} /></Link>}
      {/* The "+" sheet, in the frame's layer like the signing sheet. */}
      {layer && role.more && createPortal(
        <div className="l-scrim" onClick={() => setOpen(false)}>
          <div className="l-more" role="dialog" aria-modal="true" aria-labelledby="l-more-t" onClick={(e) => e.stopPropagation()}>
            <span className="asa" aria-hidden="true" />
            <h2 id="l-more-t">{t("What do you want to do?")}</h2>
            {role.more.map((m, i) => (
              <Link key={m.href} href={m.href} transitionTypes={FORWARD} className={`l-oph${i === 0 ? " pri" : ""}`} onClick={() => setOpen(false)} autoFocus={i === 0}>
                <span className="c"><Icon name={m.icon} size={22} /></span><span><b>{t(m.label)}</b><small>{t(m.sub)}</small></span><Icon name="chevron" />
              </Link>
            ))}
          </div>
        </div>, layer)}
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
      ? <button type="button" className={role ? "l-btn sm" : "l-wbtn"} onClick={() => void wallet.connect()} disabled={busy}>{busy ? t("Connecting…") : t("Connect Lace")}</button>
      : <a className={role ? "l-btn sm" : "l-wbtn"} href="https://www.lace.io" target="_blank" rel="noreferrer">{t("Install Lace")}</a>;
    const demo = <Link className={role ? "l-btn sm alt" : "l-wbtn alt"} href="/app/demo">{t("Try without a wallet")}</Link>;
    if (!role) return null; // the strip's Demo / Lace switch is the way in
    return (
      <div className={`${where} off`}>
        <span className="l-me-row"><span className="l-avatar" aria-hidden="true">{role.ident.letter}</span><span><b>{t(role.ident.name)}</b><small>{t(role.ident.detail)}</small></span></span>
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
      <summary aria-label={t("Your wallet")}>
        {role ? (
          <span className="l-me-row">
            <span className="l-avatar" aria-hidden="true">{role.ident.letter}</span>
            <span><b>{t(role.ident.name)}</b><small className="l-mono"><i className="l-acct-dot" aria-hidden="true" />{short(address, 8, 4)}</small></span>
            <Icon name="chevron" size={16} />
          </span>
        ) : <span className="l-wbtn"><i className="l-acct-dot" aria-hidden="true" />{short(address, 6, 4)}</span>}
      </summary>
      <div className="l-me-menu">
        <div className="l-me-head">
          <span><small>{t("Balance")}</small><b>{ada ?? "—"} <em>ADA</em></b></span>
          <span className="l-me-net"><i className="l-acct-dot" aria-hidden="true" />{wallet.networkId !== 0 ? t("Wrong network") : wallet.kind === "demo" ? t("Demo wallet · Preprod") : "Preprod"}</span>
        </div>
        <button type="button" className="l-me-addr" onClick={copy} title={address} aria-label={copied ? t("Address copied") : t("Copy address")}>
          <span className="l-mono">{short(address, 12, 6)}</span>
          <span className="l-me-copy">{copied ? <><Icon name="check" size={16} />{t("Copied")}</> : <Icon name="copy" size={16} />}</span>
        </button>
        {wallet.kind === "demo" && <p className="l-hint l-me-note">{t("A demo wallet: it lives in this browser and holds test funds with no value. Never send real funds to it.")}</p>}
        <a className="l-me-item" href={addressUrl(address)} target="_blank" rel="noreferrer"><Icon name="external" size={18} />{t("View on explorer")}</a>
        <button type="button" className="l-me-item out" onClick={() => { menu.current?.removeAttribute("open"); wallet.disconnect(); }}><Icon name="logout" size={18} />{wallet.kind === "demo" ? t("Exit demo (forgets this wallet)") : t("Disconnect")}</button>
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
      <span className="l-sr">{t("Reading the market")}</span>
      <span className="l-wheel" aria-hidden="true">
        {/* The key remounts both lines each turn, which restarts their animations. */}
        {turn > 0 && <span key={`out-${turn}`} className="out">{t(LOADING[(turn - 1) % LOADING.length]!)}</span>}
        <span key={`in-${turn}`} className="in">{t(LOADING[turn % LOADING.length]!)}</span>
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
