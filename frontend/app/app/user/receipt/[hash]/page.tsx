"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { loadMovement, type Movement } from "../../../../../lib/activity";
import type { MarketSnapshot } from "../../../../../lib/market";
import { Receipt, Top, TxLink, useToast } from "../../../ui";
import { date, Gate, money } from "../../shared";
import "../../user.css";

/** Receipt: one transaction, read from the chain: type, amount, date and the chain data. */
export default function ReceiptPage() {
  return (
    <>
      <Top back="/app/user/activity" title="Receipt" />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const hash = String(useParams<{ hash: string }>().hash ?? ""), t = s.tokens.stable, toast = useToast();
  const [x, setX] = useState<Movement | "missing" | null>(null);
  useEffect(() => {
    let live = true;
    void fetch(`/api/chain/txs/${hash}`).then(async (r) => {
      if (!r.ok) { if (live) setX("missing"); return; }
      const tx = (await r.json()) as { block_time: number };
      const m = await loadMovement({ tx_hash: hash, block_time: tx.block_time }, s.wallet!.address, t.unit);
      if (live) setX(m);
    }).catch(() => live && setX("missing"));
    return () => { live = false; };
  }, [hash, s.wallet, t.unit]);
  if (x === null) return <p className="l-hint" role="status">Reading the chain…</p>;
  if (x === "missing") return <p className="l-hint">This transaction is not on-chain yet, or the provider did not answer. <TxLink hash={hash}>Open it in the explorer</TxLink></p>;
  const abs = x.net < 0n ? -x.net : x.net;
  const when = new Date(x.time).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
  const share = () => navigator.clipboard.writeText(`${x.title} · ${t.ticker} ${money(abs, t)} · ${when} · ${hash}`).then(() => toast("Receipt copied"), () => toast("Copy did not work"));
  return (
    <>
      <Receipt type={x.title} amount={money(abs, t)} currency={t.ticker} date={when}
        rows={[["Movement", x.net > 0n ? "In" : x.net < 0n ? "Out" : "No dollars moved"], ["Date", date(x.time)]]}
        chain={[["Action", x.label ?? "Not built by Lintel"], ["Transaction", <TxLink key="h" hash={hash} />]]} />
      <button type="button" className="l-btn alt" onClick={() => void share()}>Share receipt</button>
    </>
  );
}
