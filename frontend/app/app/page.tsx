"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { recommendedActions, type ActionKind, type Chip } from "../../lib/actions";
import { short, type Holding } from "../../lib/assets";
import { useWallet, WalletProvider } from "../../lib/wallet";

// ponytail: no market is deployed yet, so protocol actions are shown and cannot
// run. Read this from deployments/preprod.json once it exists.
const MARKET_LIVE = false;
const EXPLORER = "https://preprod.cardanoscan.io/token/";
const ACTION_TITLE: Record<ActionKind, string> = { lend: "Lend dollars", borrow: "Borrow dollars", repay: "Repay a loan", faucet: "Get test tokens" };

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
      {holding.policyId && <div className="actions"><a className="button" href={EXPLORER + holding.unit} target="_blank" rel="noreferrer">View on explorer</a></div>}
    </section>
  );
}

function ActionCard({ action, name, amount }: { action: ActionKind; name: string; amount: string }) {
  return (
    <section className="card">
      <h3>{ACTION_TITLE[action]}</h3>
      <dl className="facts">
        {name && <div><dt>Asset</dt><dd>{name}</dd></div>}
        {amount && <div><dt>Amount</dt><dd>{amount}</dd></div>}
      </dl>
      <div className="actions">
        <button className="primary" disabled={!MARKET_LIVE}>Confirm</button>
        {!MARKET_LIVE && <span className="hint">Available when the market is deployed on preprod.</span>}
      </div>
    </section>
  );
}

function Screen() {
  const wallet = useWallet();
  const [items, setItems] = useState<Item[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [chatOn, setChatOn] = useState<boolean | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const nextId = useRef(1);
  const end = useRef<HTMLDivElement>(null);

  const connected = wallet.status === "connected";
  const byUnit = useMemo(() => new Map(wallet.holdings.map((h) => [h.unit, h])), [wallet.holdings]);
  const chips = recommendedActions({ installed: wallet.installed, connected, networkId: wallet.networkId, holdings: wallet.holdings, marketLive: MARKET_LIVE });

  useEffect(() => {
    fetch("/api/chat").then((r) => r.json()).then((d: { on: boolean }) => setChatOn(d.on)).catch(() => setChatOn(false));
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [items, busy]);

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
        <div className={items.length === 0 ? "thread start" : "thread"}>
          {items.length === 0 && (
            <section className="greeting">
              <h1>{connected ? "What do you want to do with your assets?" : "Connect your wallet to begin."}</h1>
              <p className="hint">See what you hold, ask about it, and act on it from here.</p>
            </section>
          )}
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

export default function Page() {
  return (
    <WalletProvider>
      <Screen />
    </WalletProvider>
  );
}
