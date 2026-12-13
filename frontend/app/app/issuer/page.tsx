"use client";

import { useRouter } from "next/navigation";

import { t } from "../../../lib/i18n";
import { assetStats, holdersWithLoan } from "../../../lib/issuer";
import { Icon } from "../icons";
import { Bars } from "../ui/drawings";
import { AssetChip, ListRows, Mini, Row, StatusChip, Tech, Top } from "../ui";
import { AskForm, IssuerGate, Suggestions, useWidth } from "./gate";
import "./issuer.css";

const n = (x: number, digits = 0) => x.toLocaleString("en", { maximumFractionDigits: digits });

/** Panel: how much of each token backs loans today, read from the chain, in the prototype's one column. No history exists, so no period switcher. */
export default function IssuerPanel() {
  const [ref, width] = useWidth();
  const router = useRouter();
  const ask = (q: string) => router.push(`/app/issuer/ask?q=${encodeURIComponent(q)}`);
  return (
    <IssuerGate>
      {(s) => {
        const stats = assetStats(s);
        const supply = stats.reduce((sum, a) => sum + (a.supply ?? 0), 0), locked = stats.reduce((sum, a) => sum + a.locked, 0);
        const known = stats.every((a) => a.supply !== null);
        const borrowed = stats.reduce((sum, a) => sum + a.borrowed, 0);
        const share = supply > 0 && known ? (locked / supply) * 100 : null;
        // Bars only when at least one would be visible; otherwise one short line instead of a blank chart.
        const charted = stats.some((a) => (a.lockedPct ?? 0) >= 0.1);
        return (
          <>
            <Top title={t("Your tokens")} />
            <section className="l-hero i-hero">
              <p className="l-label">{t("Collateralized today")}</p>
              <span className="l-amount">{share === null ? "—" : share > 0 && share < 0.1 ? "<0.1%" : `${n(share, 1)}%`}</span>
              {!charted && <p className="i-none">{locked > 0 ? t("Under 0.1% of each token is locked so far, too little to chart.") : t("No tokens are locked in a loan yet.")}</p>}
              <div ref={ref} className="i-chart" hidden={!charted}>
                {charted && width > 0 && <Bars width={width} values={stats.map((a) => a.lockedPct ?? 0)} labels={stats.map((a) => a.ticker)} title={t("Locked in loan vaults, % of supply")} />}
              </div>
              {!known && <p className="l-hint">{t("The provider could not read the supply of every asset; those show 0%.")}</p>}
            </section>
            <div className="l-two">
              <Mini icon="people" label={t("Holders with a loan")} value={n(holdersWithLoan(s))} />
              <Mini icon="add" label={t("Open loans")} value={n(stats.reduce((sum, a) => sum + a.lines.healthy + a.lines.watch + a.lines.liquidatable, 0))} />
            </div>
            <section className="l-sheet i-ask">
              <div className="i-askh"><Icon name="chat" size={20} /><h2 className="l-h2">{t("Ask your data")}</h2></div>
              <AskForm onAsk={ask} placeholder={t("E.g. lines near liquidation")} />
              <Suggestions onAsk={ask} />
            </section>
            <section className="l-sheet lst">
              <Row href="/app/issuer/tools" chip={<span className="l-ficha"><Icon name="send" size={20} /></span>} name={t("Send test tokens")} sub={t("Demo only")} chevron />
            </section>
            <Tech label={t("By asset")}>
              <div className="i-byasset">
                {stats.map((a) => (
                  <div key={a.ticker} className="i-asset">
                    <Row chip={<AssetChip ticker={a.ticker} />} name={`${a.ticker} · ${a.name}`}
                      sub={a.supply === null ? t("Supply unknown") : t("{locked} of {supply} locked", { locked: n(a.locked, 2), supply: n(a.supply, 2) })}
                      value={a.lockedPct === null ? "—" : a.lockedPct > 0 && a.lockedPct < 0.1 ? "<0.1%" : `${n(a.lockedPct, 1)}%`} />
                    <ListRows rows={[
                      [t("Borrowed against it"), `${n(a.borrowed, 2)} ${s.tokens.stable.ticker}`],
                      [t("Holders with a loan"), n(a.holdersWithLoan)],
                      [t("Lines"), <span key="l" className="i-states">
                        <StatusChip tone="ok">{t("{n} healthy", { n: a.lines.healthy })}</StatusChip>
                        {a.lines.watch > 0 && <StatusChip tone="warn">{t("{n} spending stopped", { n: a.lines.watch })}</StatusChip>}
                        {a.lines.liquidatable > 0 && <StatusChip tone="bad">{t("{n} can be liquidated", { n: a.lines.liquidatable })}</StatusChip>}
                      </span>],
                    ]} />
                  </div>
                ))}
              </div>
            </Tech>
            <Tech rows={[
              [t("Holders enabled (KYC)"), n(s.holders.current.length)],
              [t("Holders with a loan"), n(holdersWithLoan(s))],
              [t("Borrowed against your tokens"), `${n(borrowed, 2)} ${s.tokens.stable.ticker}`],
              [t("Source"), t("Chain reads on Cardano Preprod")],
            ]} />
          </>
        );
      }}
    </IssuerGate>
  );
}
