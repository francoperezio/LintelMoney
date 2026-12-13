"use client";

import { useMemo } from "react";

import type { MarketSnapshot } from "../../../../lib/market";
import { qr } from "../../../../lib/qr";
import { Sheet, Tech, Top, useToast } from "../../ui";
import { Gate } from "../shared";
import "../user.css";

/** Receive: the wallet address as a scannable QR, and a copy button. */
export default function Receive() {
  return (
    <>
      <Top back="/app/user" title="Receive" />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const address = s.wallet!.address, toast = useToast();
  const m = useMemo(() => qr(address), [address]);
  const n = m.length + 8; // 4-module quiet zone on each side
  const path = m.flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("");
  const copy = () => navigator.clipboard.writeText(address).then(() => toast("Address copied"), () => toast("Copy did not work: select the address"));
  return (
    <Sheet className="u-receive">
      <svg className="u-qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label="QR code of your address" shapeRendering="crispEdges">
        <rect width={n} height={n} fill="#fff" />
        <path d={path} fill="#15191A" />
      </svg>
      <p className="l-label">Your Cardano address</p>
      <p className="l-mono u-addr">{address}</p>
      <button type="button" className="l-btn" onClick={() => void copy()}>Copy address</button>
      <p className="l-hint">Receive {s.tokens.stable.ticker} and your asset tokens here, from the Cardano network only.</p>
      <Tech rows={[["Network", "Cardano Preprod"], ["Accepts", `ADA, ${s.tokens.stable.ticker} and CIP-113 tokens`]]} />
    </Sheet>
  );
}
