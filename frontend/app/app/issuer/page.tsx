"use client";

import { assetStats, holdersWithLoan } from "../../../lib/issuer";
import { Bars } from "../ui/drawings";
import { AssetChip, ListRows, Row, Sheet, StatusChip, Top } from "../ui";
import { IssuerGate, useWidth } from "./gate";
import "./issuer.css";

const n = (x: number, digits = 0) => x.toLocaleString("en", { maximumFractionDigits: digits });

/** Panel: how much of each token backs loans today, read from the chain. No history exists, so no period switcher. */
export default function IssuerPanel() {
  const [ref, width] = useWidth();
  return (
    <IssuerGate>
      {(s) => {
        const stats = assetStats(s);
        const supply = stats.reduce((t, a) => t + (a.supply ?? 0), 0), locked = stats.reduce((t, a) => t + a.locked, 0);
        const known = stats.every((a) => a.supply !== null);
        const borrowed = stats.reduce((t, a) => t + a.borrowed, 0);
        return (
          <>
            <Top eyebrow="Issuer" title="Your tokens in Lintel" />
            <div className="i-grid l-wide">
              <Sheet className="i-big">
                <p className="l-label">Collateralized today</p>
                <p className="i-figure">{supply > 0 && known ? `${n((locked / supply) * 100, 1)}%` : "—"}<small> of your tokens back a loan</small></p>
                <div ref={ref} className="i-chart">
                  {width > 0 && <Bars width={width} values={stats.map((a) => a.lockedPct ?? 0)} labels={stats.map((a) => a.ticker)} title="Locked in loan vaults, % of supply" />}
                </div>
                {!known && <p className="l-hint">The provider could not read the supply of every asset; those show 0%.</p>}
              </Sheet>
              <div className="i-side">
                <Sheet title="Today">
                  <ListRows rows={[
                    ["Holders with a loan", n(holdersWithLoan(s))],
                    ["Borrowed against your tokens", `${n(borrowed, 2)} ${s.tokens.stable.ticker}`],
                    ["Holders enabled (KYC)", n(s.holders.current.length)],
                  ]} />
                </Sheet>
                <Row href="/app/issuer/ask" chip={<span className="i-ico" aria-hidden="true">?</span>} name="Ask your data" sub="Questions about these figures" chevron />
                <Row href="/app/issuer/tools" chip={<span className="i-ico" aria-hidden="true">+</span>} name="Send test tokens" sub="Demo only" chevron />
              </div>
            </div>
            <Sheet title="By asset" className="l-wide">
              {stats.map((a) => (
                <div key={a.ticker} className="i-asset">
                  <Row chip={<AssetChip ticker={a.ticker} />} name={`${a.ticker} · ${a.name}`}
                    sub={a.supply === null ? "Supply unknown" : `${n(a.locked, 2)} of ${n(a.supply, 2)} locked`}
                    value={a.lockedPct === null ? "—" : `${n(a.lockedPct, 1)}%`} />
                  <ListRows rows={[
                    ["Borrowed against it", `${n(a.borrowed, 2)} ${s.tokens.stable.ticker}`],
                    ["Holders with a loan", n(a.holdersWithLoan)],
                    ["Lines", <span key="l" className="i-states">
                      <StatusChip tone="ok">{a.lines.healthy} healthy</StatusChip>
                      {a.lines.watch > 0 && <StatusChip tone="warn">{a.lines.watch} spending stopped</StatusChip>}
                      {a.lines.liquidatable > 0 && <StatusChip tone="bad">{a.lines.liquidatable} can be liquidated</StatusChip>}
                    </span>],
                  ]} />
                </div>
              ))}
            </Sheet>
          </>
        );
      }}
    </IssuerGate>
  );
}
