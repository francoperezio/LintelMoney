"use client";

import { useEffect, useState, type ReactNode } from "react";

import { formatUnits, parseUnits, short } from "../../../../lib/assets";
import type { MarketSnapshot, Stocky } from "../../../../lib/market";
import { amount, Dots, Sign, useApp } from "../../shell";
import { AssetChip, Avatar, Chip, Chips, Notice, Segmented, Sheet, Tech, Top, TxLink, useToast } from "../../ui";
import { IssuerGate } from "../gate";
import "../issuer.css";

// The issuer's tools: the builders of the old issuer screen (session.tsx), restyled. Every Sign needs the issuer key.

const KEY = /^[0-9a-f]{56}$/;
const time = (ms: number) => new Date(ms).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";

type Tool = "send" | "mint" | "holder" | "asset";
const TOOLS: { value: Tool; label: string }[] = [
  { value: "send", label: "Send" }, { value: "mint", label: "Mint" }, { value: "holder", label: "Enable holder" }, { value: "asset", label: "Create asset" },
];

export default function IssuerTools() {
  const [tool, setTool] = useState<Tool>("send");
  return (
    <IssuerGate>
      {(s) => (
        <>
          <Top back="/app/issuer" title="Tools" />
          <Segmented label="Tool" options={TOOLS} value={tool} onChange={setTool} />
          {tool === "send" && (s.wallet?.roles.issuer ? <Move s={s} mint={false} /> : <Desk s={s} />)}
          {tool === "mint" && <Move s={s} mint />}
          {tool === "holder" && <Holder s={s} />}
          {tool === "asset" && <Asset s={s} />}
        </>
      )}
    </IssuerGate>
  );
}

function Field({ label, value, set, mode = "text", hint }: { label: string; value: string; set: (v: string) => void; mode?: "decimal" | "numeric" | "text"; hint?: ReactNode }) {
  return (
    <label className="i-field">
      <span className="l-label">{label}</span>
      <input inputMode={mode} autoComplete="off" spellCheck={false} value={value} onChange={(e) => set(e.target.value)} />
      {hint && <small className="l-hint">{hint}</small>}
    </label>
  );
}

/** The token choice as radio rows in one list card. */
function TokenRows({ s, unit, onPick, sub }: { s: MarketSnapshot; unit: string; onPick: (unit: string) => void; sub: (row: MarketSnapshot["assets"][number]) => string }) {
  return (
    <section className="l-sheet lst" role="group" aria-label="Token">
      {s.assets.map((r) => (
        <button key={r.asset.unit} type="button" className="l-row i-pick" aria-pressed={r.asset.unit === unit} onClick={() => onPick(r.asset.unit)}>
          <AssetChip ticker={r.asset.ticker} />
          <span><b>{r.asset.ticker}</b><small>{[s.markets.find((m) => m.ticker === r.asset.ticker)?.name, sub(r)].filter(Boolean).join(" · ")}</small></span>
          <span className="l-radio" aria-hidden="true" />
        </button>
      ))}
    </section>
  );
}

/** Test tokens for any wallet: the demo issuer (`/api/issuer`, signed on the server) enables the key once and mints 100 of the picked asset. */
function Desk({ s }: { s: MarketSnapshot }) {
  const app = useApp(), toast = useToast(), me = s.wallet;
  const [on, setOn] = useState<boolean | null>(null);
  const [unit, setUnit] = useState(s.assets[0]?.asset.unit ?? "");
  const [state, setState] = useState<{ busy?: string; error?: string; txs?: Record<string, string> }>({});
  useEffect(() => { void fetch("/api/issuer").then((r) => r.json()).then((b: { on?: boolean }) => setOn(Boolean(b.on)), () => setOn(false)); }, []);
  async function get(ticker: string) {
    setState({ busy: ticker });
    const r = await fetch("/api/issuer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ keyHash: me!.keyHash, ticker }) }).catch(() => null);
    const body = ((await r?.json().catch(() => null)) ?? {}) as { reason?: string; txs?: Record<string, string> };
    if (r?.ok) { setState({ txs: body.txs }); app.reload(); toast(`You got 100 ${ticker}`); }
    else setState({ error: body.reason ?? "The issuer did not answer", txs: body.txs });
  }
  const picked = s.assets.find((r) => r.asset.unit === unit)?.asset;
  return (
    <>
      <section className="l-hero i-to">
        <Avatar letter="U" />
        <span><span className="l-label">To</span><b>{me ? <>Your wallet · <span className="l-mono" title={me.keyHash}>{short(me.keyHash, 6, 4)}</span></> : "Your wallet"}</b></span>
        <Chip>Demo only</Chip>
      </section>
      <p className="l-p">The demo issuer enables your key (KYC) and sends you 100 of the asset you pick, in transactions it signs itself. The first time takes a few minutes; after that, about one.</p>
      {!me ? <p className="l-hint">Connect Lace on Preprod to get test tokens.</p>
        : on === false ? <p className="l-hint">The demo issuer is off on this deployment.</p>
        : <>
            <TokenRows s={s} unit={unit} onPick={setUnit} sub={(r) => (r.held > 0n ? `You hold ${formatUnits(r.held, r.asset.decimals)}` : "")} />
            <Tech rows={[["Transfer", "CIP-113 mint"], ["Requires", "Your key enabled by the issuer (KYC), done here"], ["Signed by", "The demo issuer, on the server"], ["Network", "Cardano Preprod"]]} />
            {state.busy && <p className="l-hint" role="status">The issuer is signing {state.busy}<Dots /></p>}
            {state.txs && Object.entries(state.txs).map(([label, hash]) => <p key={label} className="l-hint">{label}: <TxLink hash={hash} /></p>)}
            {state.error && <p className="l-err" role="alert">{state.error}</p>}
            <div className="l-foot">
              <button type="button" className="l-btn" disabled={on !== true || Boolean(state.busy) || !picked} onClick={() => picked && void get(picked.ticker)}>
                {picked ? `Get 100 ${picked.ticker}` : "No assets yet"}
              </button>
            </div>
          </>}
    </>
  );
}

/** Mint to a holder, or send from the issuer's wallet ("Send test tokens to a holder"). */
function Move({ s, mint }: { s: MarketSnapshot; mint: boolean }) {
  const [unit, setUnit] = useState(s.assets[0]?.asset.unit ?? "");
  const [to, setTo] = useState("");
  const [qty, setQty] = useState(mint ? "100" : "1");
  const row = s.assets.find((r) => r.asset.unit === unit);
  if (!row) return <Notice>The issuer has no assets yet. Create one first.</Notice>;
  const a = row.asset, key = to.trim(), q = parseUnits(qty, a.decimals) ?? 0n;
  const problem = !KEY.test(key) ? "A key hash is 56 hex characters" : !s.holders.current.includes(key) ? "That key is not an enabled holder yet"
    : q <= 0n ? "Type an amount" : !mint && q > row.held ? `You hold ${amount(row.held, a)}` : null;
  return (
    <>
      <h2 className="l-q">{mint ? "Mint to a holder" : "Send test tokens to a holder"}</h2>
      <section className="l-hero i-to">
        <Avatar letter={KEY.test(key) ? key.slice(0, 2) : "?"} />
        <label>
          <span className="l-label">To · key hash of the holder</span>
          <input className="l-mono" autoComplete="off" spellCheck={false} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </section>
      <p className="l-hint">Only a key the issuer already enabled can receive it.</p>
      <TokenRows s={s} unit={unit} onPick={setUnit} sub={(r) => (mint ? `${r.asset.decimals} decimals` : `You hold ${formatUnits(r.held, r.asset.decimals)}`)} />
      <Sheet>
        <Chips label="Quick amounts" options={["1", "10", "100"].map((v) => ({ value: v, label: v }))} value={qty} onPick={setQty} />
        <Field label={`Amount (${a.ticker})`} mode="decimal" value={qty} set={setQty} />
      </Sheet>
      <Tech rows={[["Transfer", "CIP-113"], ["Requires", "The holder enabled by the issuer (KYC)"], ["Network", "Cardano Preprod"]]} />
      <div className="l-foot">
        <Sign need="issuer" label={mint ? `Mint ${a.ticker}` : `Send ${a.ticker}`} problem={problem}
          summary={!problem && <>{mint ? "Mints" : "Sends"} {amount(q, a)} to key <span className="l-mono">{short(key, 8, 4)}</span>{mint ? "" : " from your wallet"}.</>}
          build={async (st, setup) => (mint ? st.build("token-mint", await setup.mintCollateralParts(st, { kind: "key", hash: key }, q, a)) : st.transferCollateral({ kind: "key", hash: key }, q, a))} />
      </div>
    </>
  );
}

/** Enable a holder (KYC): propose, wait the delay, apply. One list covers every asset. */
function Holder({ s }: { s: MarketSnapshot }) {
  const [text, setText] = useState("");
  const hash = text.trim(), pending = s.holders.pending;
  const ready = pending ? Date.now() > pending.applyAfter + 65_000 : false;
  return (
    <Sheet title="Enable a holder (KYC)">
      <p className="l-p">Credentials that may hold every asset of the issuer: wallets after KYC, and scripts such as the market.</p>
      <ul className="i-keys">{s.holders.current.map((h) => <li key={h} className="l-mono" title={h}>{short(h, 16, 8)}</li>)}</ul>
      <Field label="Key hash to enable" value={text} set={setText} />
      <div className="l-foot">
      <Sign need="issuer" label="Enable the holder" problem={!KEY.test(hash) ? "A key hash is 56 hex characters" : s.holders.current.includes(hash) ? "Already enabled" : null}
        summary={KEY.test(hash) && <>Proposes adding key <span className="l-mono">{short(hash, 8, 4)}</span> to the holders. Apply it after the delay.</>}
        build={async (st, setup) => { const i = await st.readIssuer(); const b = i.next ?? i.current; if (b.holders.some((h) => h.hash === hash)) throw new Error("That key is already enabled or pending"); return st.build("issuer-allow", await setup.proposeKycParts(st, { holders: [...b.holders, { kind: "key", hash }] })); }} />
      </div>
      {pending && (
        <>
          <p className="l-hint">Pending: {pending.holders.length} holders, can be applied from {time(pending.applyAfter)}.</p>
          <div className="l-foot"><Sign need="issuer" label="Apply the pending holders" problem={ready ? null : `Wait until a minute after ${time(pending.applyAfter)}`} build={async (st, setup) => st.build("issuer-apply", await setup.applyKycParts(st))} /></div>
        </>
      )}
    </Sheet>
  );
}

/** Create a CIP-113 asset in two signatures: register its scripts, then the registry entry. */
function Asset({ s }: { s: MarketSnapshot }) {
  const [ticker, setTicker] = useState(""), [decimals, setDecimals] = useState("6");
  const t = ticker.trim(), dec = Number(decimals);
  // The rule of assetParam, checked here so the library loads only to build.
  const problem = !/^[\x21-\x7e]{1,31}$/.test(t) ? "A ticker is 1 to 31 letters, digits or signs, no spaces"
    : !/^\d+$/.test(decimals.trim()) || dec > 18 ? "Decimals go from 0 to 18"
    : s.assets.some((r) => r.asset.ticker === t) ? `You already issue ${t}` : null;
  const asset = async (st: Stocky) => st.issuer.asset((await import("stocky-off-chain")).assetParam(t, dec));
  return (
    <Sheet title="Create an asset">
      <p className="l-p">A new CIP-113 token of this issuer. It follows the same holder list: only enabled holders can receive it. Its ticker and decimals are fixed for good.</p>
      <Field label="Ticker" value={ticker} set={setTicker} />
      <Field label="Decimals" mode="numeric" value={decimals} set={setDecimals} />
      <p className="l-hint">Two signatures, in order. It locks about 7.5 ADA: two 2 ADA script deposits, the registry entry and the record this screen reads.</p>
      <h3 className="l-label">1. Register its scripts</h3>
      <div className="l-foot"><Sign need="issuer" label="Register the scripts" problem={problem} summary={!problem && <>Registers the issuance and transfer scripts of {t}. If they are already registered, go on to step 2.</>}
        build={async (st, setup) => st.build("asset-stakes", setup.registerRwaParts(st, [st.issuer.thirdParty.hash], await asset(st)))} /></div>
      <h3 className="l-label">2. Register {t || "the asset"}</h3>
      <div className="l-foot"><Sign need="issuer" label="Register the asset" problem={problem} summary={!problem && <>Adds {t} to the CIP-113 registry with {dec} decimals. It then shows on the Panel, ready to mint.</>}
        build={async (st, setup) => st.build("asset-register", await setup.insertNodeParts(st, await asset(st)))} /></div>
    </Sheet>
  );
}
