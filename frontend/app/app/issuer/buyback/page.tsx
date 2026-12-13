"use client";

import { useState } from "react";
import { t } from "../../../../lib/i18n";
import type { MarketSnapshot } from "../../../../lib/market";
import { amount, percent, useApp } from "../../shell";
import { owner } from "../../admin/shared";
import { Amount, AssetChip, Hero, ListRows, Notice, Row, Sheet, StatusChip, Top, TxLink, useToast } from "../../ui";
import { IssuerGate } from "../gate";
import "../issuer.css";

/** Buybacks: the lines past the liquidation line or past due, and what buying each back costs and returns. Signed server-side with the issuer key. */
export default function IssuerBuyback() {
  return (
    <IssuerGate>
      {(s) => (
        <>
          <Top title={t("Buybacks")} />
          <Desk s={s} />
        </>
      )}
    </IssuerGate>
  );
}

function Desk({ s }: { s: MarketSnapshot }) {
  const app = useApp(), toast = useToast();
  const [state, setState] = useState<{ busy?: string; error?: string; tx?: string }>({});
  const stable = s.tokens.stable;
  const due = s.markets.flatMap((m) => m.lines.filter((l) => l.state === "liquidatable").map((l) => ({ m, l })));
  async function buy(market: number, out: { txHash: string; outputIndex: number }, id: string) {
    setState({ busy: id });
    const r = await fetch("/api/issuer/buyback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ market, ...out }) }).catch(() => null);
    const body = ((await r?.json().catch(() => null)) ?? {}) as { reason?: string; tx?: string };
    if (r?.ok) { setState({ tx: body.tx }); app.reload(); toast(t("Bought back")); }
    else setState({ error: body.reason ?? "The issuer did not answer" });
  }
  const total = due.reduce((a, { l }) => a + l.liquidation.paid, 0n);
  const why = (l: (typeof due)[number]["l"]) => <StatusChip tone={l.defaulted ? "warn" : "bad"}>{l.defaulted ? t("Past due") : t("Past the liquidation line")}</StatusChip>;
  const action = (m: (typeof due)[number]["m"], l: (typeof due)[number]["l"], small?: boolean) => (
    <button type="button" className={small ? "l-btn sm i-act" : "l-btn"} disabled={Boolean(state.busy) || !m.price?.fresh} onClick={() => void buy(m.ix, l.out, l.id)}>
      {state.busy === l.id ? t("Buying back…") : m.price?.fresh ? (small ? t("Buy back") : t("Buy back for {amount}", { amount: amount(l.liquidation.paid, stable) })) : t("The price is stale")}
    </button>
  );
  return (
    <div className={due.length ? "l-wide i-stack" : "i-stack"}>{/* the issuer's 640px column; wide only for the table */}
      <Hero label={t("Lines to buy back")}>
        <Amount value={due.length} currency={due.length === 1 ? t("line") : t("lines")} after />
        {due.length > 0 && <p className="l-hint">{t("{amount} to pay in total", { amount: amount(total, stable) })}</p>}
        {due.length === 0 && <p className="l-hint">{t("No loan needs a buyback now.")}</p>}
      </Hero>
      <Sheet title={t("How a buyback works")}>
        <p className="l-p">{t("You are the only buyer of your tokens in Lintel. When a loan passes its liquidation line or its due date, you pay the debt and Lintel's fee, and take tokens worth the debt plus your buyback discount and the fee. The rest stays with the borrower, so your token is never dumped on the open market.")}</p>
      </Sheet>
      {state.error && <Notice tone="bad" title={t("The buyback failed")}>{t(state.error)}</Notice>}
      {state.tx && <p className="l-hint">{t("Bought back")}: <TxLink hash={state.tx} /></p>}
      {due.length > 0 && (
        <section className="l-sheet tbl l-only-d">
          <table className="l-table">
            <thead><tr><th>Token</th><th>{t("Borrower")}</th><th>{t("Why")}</th><th className="r">{t("You pay")}</th><th className="r">{t("You receive")}</th><th className="r">{t("Your discount")}</th><th className="r">{t("Lintel fee")}</th><th className="r">{t("The borrower keeps")}</th><th className="r"><span className="l-sr">{t("Action")}</span></th></tr></thead>
            <tbody>
              {due.map(({ m, l }) => (
                <tr key={l.id}>
                  <td><span className="who"><AssetChip ticker={m.ticker} />{m.ticker}</span></td>
                  <td>{owner(l.ownerKey)}</td>
                  <td>{why(l)}{l.liquidation.shortfall > 0n && <> <StatusChip tone="bad">{t("{amount} not covered", { amount: amount(l.liquidation.shortfall, stable) })}</StatusChip></>}</td>
                  <td className="r">{amount(l.liquidation.paid, stable)}</td>
                  <td className="r">{amount(l.liquidation.taken, m.collateral)}</td>
                  <td className="r">{percent(m.settings.current.liquidationBonusBps)}</td>
                  <td className="r">{amount(l.liquidation.fee, stable)}</td>
                  <td className="r">{amount(l.liquidation.kept, m.collateral)}</td>
                  <td className="r">{action(m, l, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {due.map(({ m, l }) => (
        <Sheet key={l.id} className="l-only-m">
          <Row chip={<AssetChip ticker={m.ticker} />} name={m.ticker} sub={owner(l.ownerKey)} value={why(l)} />
          <ListRows rows={[
            [t("You pay"), amount(l.liquidation.paid, stable)],
            [t("You receive"), amount(l.liquidation.taken, m.collateral)],
            [t("Your discount"), percent(m.settings.current.liquidationBonusBps)],
            [t("Lintel fee"), amount(l.liquidation.fee, stable)],
            [t("The borrower keeps"), amount(l.liquidation.kept, m.collateral)],
            l.liquidation.shortfall > 0n && [t("Not covered (bad debt)"), amount(l.liquidation.shortfall, stable)],
          ]} />
          <div className="l-foot">{action(m, l)}</div>
        </Sheet>
      ))}
    </div>
  );
}
