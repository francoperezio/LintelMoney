"use client";

import { useMemo } from "react";

import { t as tr } from "../../../../lib/i18n";
import type { MarketSnapshot } from "../../../../lib/market";
import { qr } from "../../../../lib/qr";
import { short } from "../../../../lib/assets";
import { Icon } from "../../icons";
import { AssetChip, Row, Tech, Top, useToast } from "../../ui";
import { Gate } from "../shared";
import "../user.css";

/** Receive: the wallet address as a scannable QR, and a copy button. */
export default function Receive() {
  return (
    <>
      <Top back="/app/user" title={tr("Receive")} />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const address = s.wallet!.address, toast = useToast();
  const m = useMemo(() => qr(address), [address]);
  const n = m.length; // the box's 14px white padding is the quiet zone
  const path = m.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  const copy = () => navigator.clipboard.writeText(address).then(() => toast(tr("Address copied")), () => toast(tr("Copy did not work: select the address")));
  // Shares through the system sheet where there is one; a dismissed sheet is not an error.
  const share = () => (typeof navigator.share === "function" ? navigator.share({ text: address }).catch(() => undefined) : copy());
  return (
    <>
      <section className="l-hero u-recv">
          <p className="l-label">{tr("Send tokens to your address")}</p>
          <div className="u-qrbox">
            <svg viewBox={`0 0 ${n} ${n}`} role="img" aria-label={tr("QR code of your address")} shapeRendering="crispEdges">
              <rect width={n} height={n} fill="#fff" />
              <path d={path} fill="#1C1C1E" />
            </svg>
          </div>
          <p className="l-mono u-addr" title={address}>{short(address, 14, 4)}</p>
          <div className="l-hero-acts">
            <button type="button" className="l-tile" onClick={() => void copy()}><span className="c"><Icon name="copy" size={22} /></span>{tr("Copy")}</button>
            <button type="button" className="l-tile" onClick={() => void share()}><span className="c"><Icon name="send" size={22} /></span>{tr("Share")}</button>
          </div>
      </section>
      <section className="l-sheet lst">
        <Row chip={<AssetChip ticker={s.tokens.stable.ticker} />} name={s.tokens.stable.ticker} sub={tr("Dollars to send and pay")} />
        {s.markets.map((m) => <Row key={m.ticker} chip={<AssetChip ticker={m.ticker} />} name={m.ticker} sub={tr("{name} · counts up to {pct} %", { name: m.name.split(" ")[0]!, pct: Number(m.settings.current.maxLtvBps) / 100 })} />)}
      </section>
      <Tech rows={[[tr("Network"), tr("Cardano Preprod only")], [tr("Accepts"), tr("ADA, {ticker} and CIP-113 tokens", { ticker: s.tokens.stable.ticker })]]} />
    </>
  );
}
