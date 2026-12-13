"use client";

import { useState } from "react";
import type { MarketSnapshot } from "../../../../lib/market";
import { amount, percent, useApp } from "../../shell";
import { owner } from "../../admin/shared";
import { ListRows, Notice, Sheet, Top, TxLink, useToast } from "../../ui";
import { IssuerGate } from "../gate";
import "../issuer.css";

/** Buybacks: the lines past the liquidation line or past due, and what buying each back costs and returns. Signed server-side with the issuer key. */
export default function IssuerBuyback() {
  return (
    <IssuerGate>
      {(s) => (
        <>
          <Top eyebrow="Issuer" title="Buybacks" />
          <Desk s={s} />
        </>
      )}
    </IssuerGate>
  );
}

function Desk({ s }: { s: MarketSnapshot }) {
  const app = useApp(), toast = useToast();
  const [state, setState] = useState<{ busy?: string; error?: string; tx?: string }>({});
  const t = s.tokens.stable;
  const due = s.markets.flatMap((m) => m.lines.filter((l) => l.state === "liquidatable").map((l) => ({ m, l })));
  async function buy(market: number, out: { txHash: string; outputIndex: number }, id: string) {
    setState({ busy: id });
    const r = await fetch("/api/issuer/buyback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ market, ...out }) }).catch(() => null);
    const body = ((await r?.json().catch(() => null)) ?? {}) as { reason?: string; tx?: string };
    if (r?.ok) { setState({ tx: body.tx }); app.reload(); toast("Bought back"); }
    else setState({ error: body.reason ?? "The issuer did not answer" });
  }
  return (
    <Sheet title="Lines to buy back">
      <p className="l-p">You are the only buyer of your tokens in Lintel. When a loan passes its liquidation line or its due date, you pay the debt and Lintel&apos;s fee, and take tokens worth the debt plus your buyback discount and the fee. The rest stays with the borrower, so your token is never dumped on the open market.</p>
      {due.length === 0 && <p className="l-hint">No loan needs a buyback now.</p>}
      {due.map(({ m, l }) => (
        <div className="a-sub" key={l.id}>
          <ListRows rows={[
            ["Asset", m.ticker],
            ["Borrower", owner(l.ownerKey)],
            ["Why", l.defaulted ? "Past due" : "Past the liquidation line"],
            ["You pay", amount(l.liquidation.paid, t)],
            ["You receive", amount(l.liquidation.taken, m.collateral)],
            ["Your discount", percent(m.settings.current.liquidationBonusBps)],
            ["Lintel fee", amount(l.liquidation.fee, t)],
            ["The borrower keeps", amount(l.liquidation.kept, m.collateral)],
            l.liquidation.shortfall > 0n && ["Not covered (bad debt)", amount(l.liquidation.shortfall, t)],
          ]} />
          <button type="button" className="l-btn" disabled={Boolean(state.busy) || !m.price?.fresh} onClick={() => void buy(m.ix, l.out, l.id)}>
            {state.busy === l.id ? "Buying back…" : m.price?.fresh ? `Buy back for ${amount(l.liquidation.paid, t)}` : "The price is stale"}
          </button>
        </div>
      ))}
      {state.error && <Notice tone="bad" title="The buyback failed">{state.error}</Notice>}
      {state.tx && <TxLink hash={state.tx} />}
    </Sheet>
  );
}
