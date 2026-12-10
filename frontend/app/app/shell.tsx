"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

import { recommendedActions, type ActionKind, type Chip } from "../../lib/actions";
import { formatUnits, short, type Holding } from "../../lib/assets";
import { actionBlock, DEMO_ROLES, loadMarket, type Block, type DemoRole, type LoanState, type MarketSnapshot, type MarketState, type Need, type Token } from "../../lib/market";
import { useWallet, WalletProvider } from "../../lib/wallet";

const EXPLORER = "https://preprod.cardanoscan.io/";
const ACTION_TITLE: Record<ActionKind, string> = { lend: "Lend dollars", borrow: "Borrow dollars", repay: "Repay a loan", faucet: "Get test tokens" };
const TABS = [["user", "User"], ["provider", "Provider"], ["issuer", "Issuer"], ["admin", "Admin"]] as const;

// What the views share: the market snapshot and why an action is off.

type App = { market: MarketState; block: (need?: Need) => Block };
const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp needs the /app shell above it");
  return value;
}

export const amount = (quantity: bigint, token: Token) => `${formatUnits(quantity, token.decimals)} ${token.ticker}`;
export const percent = (bps: number) => `${formatUnits(BigInt(bps), 2)}%`;
export const day = (ms: number) => new Date(ms).toLocaleDateString("en", { dateStyle: "medium", timeZone: "UTC" });
export const txUrl = (hash: string) => `${EXPLORER}transaction/${hash}`;

const LOAN_STATE: Record<LoanState, [string, string]> = {
  healthy: ["Healthy", "ok"], callable: ["Can be called", "warn"], called: ["Called", "bad"], liquidatable: ["Can be liquidated", "bad"],
};
export function Health({ state }: { state: LoanState }) {
  const [label, tone] = LOAN_STATE[state];
  return <span className={`tag ${tone}`}>{label}</span>;
}

/** Action buttons, off with the reason beside them; hidden behind the reason when the wallet may not act. */
export function Actions({ need = "wallet", labels }: { need?: Need; labels: string[] }) {
  const { reason, hide } = useApp().block(need);
  if (hide) return <p className="hint">{reason}</p>;
  return (
    <div className="actions">
      {labels.map((label) => <button key={label} disabled>{label}</button>)}
      <span className="hint">{reason}</span>
    </div>
  );
}

/** A view: its title, then either the deployed market or how to deploy one. `actions` are listed off while there is none. */
export function View({ title, lead, actions, children }: { title: string; lead: string; actions: string[]; children: (snapshot: MarketSnapshot) => ReactNode }) {
  const { market } = useApp();
  return (
    <section className="view">
      <header><h1>{title}</h1><p className="hint">{lead}</p></header>
      {market.status === "live" ? children(market.snapshot) : (
        <section className="card">
          <h3>No market is deployed on preprod</h3>
          <p>This view reads the pool, the settings and the loans of the market in <code className="mono">deployments/preprod.json</code>. That file has no market yet.</p>
          <p className="hint">To deploy one, with the CIP-113 core and the two tokens on preprod, run from <code className="mono">off-chain/</code>:</p>
          <pre className="mono">{"just issuer-allow <market script hash>\njust market-deploy"}</pre>
          <p className="hint">Both commands arrive with the transaction library. Until then, <Link href="?demo=1">see this view with example data</Link>.</p>
          <Actions labels={actions} />
        </section>
      )}
    </section>
  );
}

// The chat and the wallet sidebar, shared by the four views.

type Item =
  | { id: number; role: "user" | "agent"; kind: "text" | "note"; text: string }
  | { id: number; role: "agent"; kind: "assets" }
  | { id: number; role: "agent"; kind: "asset"; unit: string }
  | { id: number; role: "agent"; kind: "action"; action: ActionKind; unit: string; amount: string };
type NewItem = Item extends infer T ? (T extends Item ? Omit<T, "id"> : never) : never;

function AssetsCard({ holdings }: { holdings: Holding[] }) {
  if (holdings.length === 0) return <p className="card note">This wallet holds nothing on this network.</p>;
  return (
    <section className="card">
      <h3>Your assets</h3>
      <table>
        <thead><tr><th>Asset</th><th className="num">Amount</th><th>Policy</th></tr></thead>
        <tbody>
          {holdings.map((h) => (
            <tr key={h.unit}><td>{h.name}</td><td className="num">{h.display}</td><td className="mono">{h.policyId ? short(h.policyId, 8, 6) : "native"}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function AssetCard({ holding }: { holding: Holding | undefined }) {
  if (!holding) return <p className="card note">That asset is not in this wallet.</p>;
  return (
    <section className="card">
      <h3>{holding.name}</h3>
      <dl className="facts">
        <div><dt>Amount</dt><dd>{holding.display}</dd></div>
        {holding.policyId && <div><dt>Policy id</dt><dd className="mono wrap">{holding.policyId}</dd></div>}
      </dl>
      <p className="hint">What you can borrow against it depends on the market price and its 70% limit. The market is not deployed on preprod yet.</p>
      {holding.policyId && <div className="actions"><a className="button" href={`${EXPLORER}token/${holding.unit}`} target="_blank" rel="noreferrer">View on explorer</a></div>}
    </section>
  );
}

function ActionCard({ action, name, amount: quantity }: { action: ActionKind; name: string; amount: string }) {
  return (
    <section className="card">
      <h3>{ACTION_TITLE[action]}</h3>
      <dl className="facts">
        {name && <div><dt>Asset</dt><dd>{name}</dd></div>}
        {quantity && <div><dt>Amount</dt><dd>{quantity}</dd></div>}
      </dl>
      <div className="actions">
        <button className="primary" disabled>Confirm</button>
        <span className="hint">Available when the market is deployed on preprod.</span>
      </div>
    </section>
  );
}

function Screen({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const pathname = usePathname();
  const params = useSearchParams();
  const [market, setMarket] = useState<MarketState | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [chatOn, setChatOn] = useState<boolean | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const nextId = useRef(1);
  const end = useRef<HTMLDivElement>(null);

  const connected = wallet.status === "connected";
  const byUnit = useMemo(() => new Map(wallet.holdings.map((h) => [h.unit, h])), [wallet.holdings]);
  // The example data shows only with ?demo=1; &as=<role> stands in for a connected wallet of that role.
  const demo = params.get("demo") === "1";
  const as = demo ? DEMO_ROLES.find((role) => role === params.get("as")) ?? null : null;
  const query = params.size ? `?${params}` : "";
  // ponytail: the chips stay "soon" until an action can run; pass the market state here when lending.ts is wired.
  const chips = recommendedActions({ installed: wallet.installed, connected, networkId: wallet.networkId, holdings: wallet.holdings, marketLive: false });

  useEffect(() => {
    let current = true;
    void loadMarket({ demo, as, address: wallet.address }).then((state) => { if (current) setMarket(state); });
    return () => { current = false; };
  }, [demo, as, wallet.address]);
  useEffect(() => {
    fetch("/api/chat").then((r) => r.json()).then((d: { on: boolean }) => setChatOn(d.on)).catch(() => setChatOn(false));
  }, []);
  useEffect(() => { if (items.length > 0 || busy) end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [items, busy]);

  const app = useMemo<App | null>(() => market && {
    market,
    block: (need = "wallet") => actionBlock(market, as ? { connected: true, networkId: 0 } : { connected, networkId: wallet.networkId }, need),
  }, [market, as, connected, wallet.networkId]);

  const add = (...fresh: NewItem[]) => setItems((old) => [...old, ...fresh.map((item) => ({ ...item, id: nextId.current++ }) as Item)]);

  async function send(text: string) {
    const said = text.trim();
    if (!said || busy) return;
    setDraft("");
    add({ role: "user", kind: "text", text: said });
    if (!connected) return add({ role: "agent", kind: "note", text: "Connect Lace first so I can read your assets." });
    setBusy(true);
    try {
      const history = items
        .flatMap((i) => (i.kind === "text" ? [{ role: i.role === "user" ? "user" : "assistant", content: i.text }] : []))
        .concat({ role: "user", content: said });
      const snapshot = { address: wallet.address, networkId: wallet.networkId, holdings: wallet.holdings.map(({ unit, name, display }) => ({ unit, name, display })) };
      const response = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: history, snapshot }) });
      if (!response.ok) {
        const { reason } = (await response.json().catch(() => ({}))) as { reason?: string };
        return add({ role: "agent", kind: "note", text: reason === "rate_limited" ? "Too many requests. Try again in a moment." : "The chat could not answer. Use the actions below." });
      }
      const { text: reply, tool } = (await response.json()) as { text: string; tool: { name: string; input: Record<string, string> } | null };
      if (reply) add({ role: "agent", kind: "text", text: reply });
      if (tool?.name === "show_assets") add({ role: "agent", kind: "assets" });
      else if (tool?.name === "show_asset") add({ role: "agent", kind: "asset", unit: String(tool.input.unit) });
      else if (tool?.name === "propose_action" && tool.input.kind in ACTION_TITLE) {
        add({ role: "agent", kind: "action", action: tool.input.kind as ActionKind, unit: String(tool.input.unit ?? ""), amount: String(tool.input.amount ?? "").replace(/[^\d.,]/g, "") });
      }
    } catch {
      add({ role: "agent", kind: "note", text: "The chat could not answer. Use the actions below." });
    } finally {
      setBusy(false);
    }
  }

  function pick(chip: Chip) {
    if (chip.kind === "connect") return void wallet.connect();
    if (chip.kind === "notice") return add({ role: "agent", kind: "note", text: "Stocky runs on Cardano preprod. In Lace, open Settings, Network, and choose Preprod, then reconnect." });
    if (chip.kind === "assets") return add({ role: "user", kind: "text", text: chip.label }, { role: "agent", kind: "assets" });
    if (chip.kind === "asset") return add({ role: "user", kind: "text", text: chip.label }, { role: "agent", kind: "asset", unit: chip.unit });
    if (chip.kind === "action") add({ role: "user", kind: "text", text: chip.label }, { role: "agent", kind: "action", action: chip.action, unit: "", amount: "" });
  }

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(draft); }
  };
  const onSubmit = (event: FormEvent) => { event.preventDefault(); void send(draft); };

  const chipRow = (
    <ul className="chips" aria-label="Recommended actions">
      {chips.map((chip) => (
        <li key={chip.id}>
          {chip.kind === "link"
            ? <a className="chip" href={chip.href} target="_blank" rel="noreferrer">{chip.label}</a>
            : <button className="chip" onClick={() => pick(chip)} disabled={busy || wallet.status === "connecting"}>{chip.label}{chip.kind === "action" && chip.soon && <small>soon</small>}</button>}
        </li>
      ))}
    </ul>
  );
  const composer = chatOn === false
    ? <p className="chat-off">Chat is off. Set ANTHROPIC_API_KEY to turn it on. The actions above work without it.</p>
    : (
      <form className="composer" onSubmit={onSubmit}>
        <label className="sr" htmlFor="note">Message</label>
        <textarea id="note" rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} placeholder={connected ? "Ask about your assets, or say what you want to do" : "Connect Lace to start"} />
        <button className="send" aria-label="Send" disabled={busy || !draft.trim()}>↑</button>
      </form>
    );

  return (
    <div className="layout">
      <aside className={sideOpen ? "open" : ""}>
        <header className="side-head">
          <Link href="/" className="to-landing" aria-label="Back to the landing">←</Link>
          <strong className="brand">Stocky</strong>
          <button className="side-toggle" onClick={() => setSideOpen(!sideOpen)} aria-expanded={sideOpen}>Assets</button>
        </header>
        <nav className="assets" aria-label="Your assets">
          <h2>Assets</h2>
          {!connected && <p className="hint">Connect Lace to see what your wallet holds.</p>}
          {connected && wallet.holdings.length === 0 && <p className="hint">Nothing on this network.</p>}
          {wallet.holdings.map((h) => (
            <button key={h.unit} className="asset" onClick={() => add({ role: "agent", kind: "asset", unit: h.unit })}>
              <span>{h.name}</span><span className="num">{h.display}</span>
            </button>
          ))}
        </nav>
        <div className="account">
          {connected && wallet.address ? (
            <>
              <span className="lines"><strong className="mono" title={wallet.address}>{short(wallet.address, 12, 6)}</strong><small>{wallet.networkId === 0 ? "Lace · testnet" : "Lace · mainnet"}</small></span>
              <button className="link" onClick={wallet.disconnect}>Disconnect</button>
            </>
          ) : wallet.installed ? (
            <button className="primary" onClick={() => void wallet.connect()} disabled={wallet.status === "connecting"}>{wallet.status === "connecting" ? "Connecting…" : "Connect Lace"}</button>
          ) : (
            <a className="button" href="https://www.lace.io" target="_blank" rel="noreferrer">Install Lace</a>
          )}
          {wallet.error && <p className="error">{wallet.error}</p>}
        </div>
      </aside>

      <main>
        <header className="bar">
          <nav className="tabs" aria-label="Views">
            {TABS.map(([slug, label]) => (
              <Link key={slug} href={`/app/${slug}${query}`} aria-current={pathname === `/app/${slug}` ? "page" : undefined}>{label}</Link>
            ))}
          </nav>
          {demo && (
            <p className="demo" role="status">
              <strong>Example data.</strong> Nothing here is on-chain. View as:{" "}
              {([null, ...DEMO_ROLES] as (DemoRole | null)[]).map((role) => (
                <Link key={role ?? "none"} href={`${pathname}?demo=1${role ? `&as=${role}` : ""}`} aria-current={role === as ? "true" : undefined}>{role ?? "no wallet"}</Link>
              ))}
            </p>
          )}
        </header>
        <div className="thread">
          {app ? <AppContext.Provider value={app}>{children}</AppContext.Provider> : <p className="hint" role="status">Reading the market…</p>}
          {items.map((item) => (
            <div key={item.id} className={`msg ${item.role}`}>
              {item.kind === "text" && (item.role === "user" ? <p className="bubble">{item.text}</p> : <p>{item.text}</p>)}
              {item.kind === "note" && <p className="card note">{item.text}</p>}
              {item.kind === "assets" && <AssetsCard holdings={wallet.holdings} />}
              {item.kind === "asset" && <AssetCard holding={byUnit.get(item.unit)} />}
              {item.kind === "action" && <ActionCard action={item.action} name={byUnit.get(item.unit)?.name ?? ""} amount={item.amount} />}
            </div>
          ))}
          {busy && <p className="thinking" role="status"><i /><i /><i /><span className="shimmer">Reading your wallet</span></p>}
          <div className="foot">
            {chipRow}
            {composer}
          </div>
          <div ref={end} />
        </div>
      </main>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <WalletProvider>
      <Screen>{children}</Screen>
    </WalletProvider>
  );
}
