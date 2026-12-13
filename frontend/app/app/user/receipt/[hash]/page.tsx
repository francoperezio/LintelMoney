"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { loadMovement, type Movement } from "../../../../../lib/activity";
import { dateLocale, t as tr } from "../../../../../lib/i18n";
import type { MarketSnapshot } from "../../../../../lib/market";
import { Icon } from "../../../icons";
import { Chip, ListRows, Mini, Tech, Top, TxLink, useToast } from "../../../ui";
import { date, Gate, money, movIcon } from "../../shared";
import "../../user.css";

/** Receipt: one transaction, read from the chain: type, amount, date and the chain data. */
export default function ReceiptPage() {
  return (
    <>
      <Top back="/app/user/activity" title={tr("Receipt")} />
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
  if (x === null) return <p className="l-hint" role="status">{tr("Reading the chain…")}</p>;
  if (x === "missing") return <p className="l-hint">{tr("This transaction is not on-chain yet, or the provider did not answer.")} <TxLink hash={hash}>{tr("Open it in the explorer")}</TxLink></p>;
  const abs = x.net < 0n ? -x.net : x.net;
  const when = new Date(x.time).toLocaleString(dateLocale(), { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
  const share = () => navigator.clipboard.writeText(`${x.title} · ${t.ticker} ${money(abs, t)} · ${when} · ${hash}`).then(() => toast(tr("Receipt copied")), () => toast(tr("Copy did not work")));
  return (
    <>
      <section className="l-hero u-comp">
        <span className="l-check"><Icon name={movIcon(x)} size={26} /></span>
        <p className="l-label">{x.title}</p>
        <p className="u-monto">{money(abs, t)}<small>{t.ticker}</small></p>
        <Chip><Icon name="check" size={14} />{tr("Confirmed · {date}", { date: date(x.time) })}</Chip>
      </section>
      <div className="l-two">
        <Mini icon={x.net > 0n ? "receive" : x.net < 0n ? "send" : "activity"} label={tr("Movement")} value={x.net > 0n ? tr("In") : x.net < 0n ? tr("Out") : tr("None")} />
        <Mini icon="activity" label={tr("Date")} value={date(x.time)} />
      </div>
      <section className="l-sheet lst u-rows">
        <ListRows rows={[[tr("Time"), when], [tr("Transaction"), <TxLink key="h" hash={hash} />]]} />
      </section>
      <Tech label={tr("Chain data")} rows={[[tr("Action"), x.label ?? tr("Not built by Lintel")], [tr("Network"), "Cardano Preprod"], ["Hash", <span key="h" className="l-mono">{hash}</span>]]} />
      <div className="l-pie">
        <button type="button" className="l-btn alt" onClick={() => void share()}><Icon name="send" size={18} />{tr("Share")}</button>
      </div>
    </>
  );
}
