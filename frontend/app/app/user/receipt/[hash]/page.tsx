"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { loadMovement, type Movement } from "../../../../../lib/activity";
import type { MarketSnapshot } from "../../../../../lib/market";
import { Icon } from "../../../icons";
import { Amount, Chip, Hero, ListRows, Mini, Tech, Top, TxLink, txUrl, useToast } from "../../../ui";
import { date, Gate, money, movIcon } from "../../shared";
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
      <Hero>
        <div className="u-center">
          <span className="l-check"><Icon name={movIcon(x)} size={26} /></span>
          <p className="l-label">{x.title}</p>
          <Amount value={money(abs, t)} currency={t.ticker} after />
          <Chip><Icon name="check" size={14} />Confirmed · {date(x.time)}</Chip>
        </div>
      </Hero>
      <div className="l-two">
        <Mini icon={x.net > 0n ? "receive" : x.net < 0n ? "send" : "activity"} label="Movement" value={x.net > 0n ? "In" : x.net < 0n ? "Out" : "No dollars moved"} />
        <Mini icon="activity" label="Date" value={date(x.time)} />
      </div>
      <section className="l-sheet lst">
        <ListRows rows={[["Time", when], ["Transaction", <TxLink key="h" hash={hash} />]]} />
      </section>
      <Tech label="Chain data" rows={[["Action", x.label ?? "Not built by Lintel"], ["Network", "Cardano Preprod"], ["Hash", <span key="h" className="l-mono">{hash}</span>]]} />
      <div className="l-foot">
        <a className="l-btn alt" href={txUrl(hash)} target="_blank" rel="noreferrer">Open in the explorer</a>
        <button type="button" className="l-btn" onClick={() => void share()}>Copy receipt</button>
      </div>
    </>
  );
}
