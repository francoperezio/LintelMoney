"use client";

import { useRouter } from "next/navigation";

import { assetStats, holdersWithLoan } from "../../../lib/issuer";
import { Icon } from "../icons";
import { Bars } from "../ui/drawings";
import { AssetChip, Hero, ListRows, Mini, Row, Sheet, StatusChip, Tech, Top } from "../ui";
import { AskForm, IssuerGate, Suggestions, useWidth } from "./gate";
import "./issuer.css";

const n = (x: number, digits = 0) => x.toLocaleString("en", { maximumFractionDigits: digits });

/** Panel: how much of each token backs loans today, read from the chain. No history exists, so no period switcher. */
export default function IssuerPanel() {
  const [ref, width] = useWidth();
  const router = useRouter();
  const ask = (q: string) => router.push(`/app/issuer/ask?q=${encodeURIComponent(q)}`);
  return (
    <IssuerGate>
      {(s) => {
        const stats = assetStats(s);
        const supply = stats.reduce((t, a) => t + (a.supply ?? 0), 0), locked = stats.reduce((t, a) => t + a.locked, 0);
        const known = stats.every((a) => a.supply !== null);
        const borrowed = stats.reduce((t, a) => t + a.borrowed, 0);
        const share = supply > 0 && known ? (locked / supply) * 100 : null;
        // Bars only when at least one would be visible; otherwise one short line instead of a blank chart.
        const charted = stats.some((a) => (a.lockedPct ?? 0) >= 0.1);
        return (
          <>
            <Top title="Your tokens" />
            <div className="l-dg2 l-wide">
              <div className="i-stack">
              <Hero label="Collateralized today">
                <span className="l-amount">{share === null ? "—" : share > 0 && share < 0.1 ? "<0.1%" : `${n(share, 1)}%`}</span>
                <p className="l-hint">of your tokens back a loan</p>
                {!charted && <p className="i-none">{locked > 0 ? "Under 0.1% of each token is locked so far, too little to chart." : "No tokens are locked in a loan yet."}</p>}
                <div ref={ref} className="i-chart" hidden={!charted}>
                  {charted && width > 0 && <Bars width={width} values={stats.map((a) => a.lockedPct ?? 0)} labels={stats.map((a) => a.ticker)} title="Locked in loan vaults, % of supply" />}
                </div>
                {!known && <p className="l-hint">The provider could not read the supply of every asset; those show 0%.</p>}
              </Hero>
                <div className="l-two">
                  <Mini icon="people" label="Holders with a loan" value={n(holdersWithLoan(s))} />
                  <Mini icon="pay" label="Borrowed" value={`${n(borrowed, 2)} ${s.tokens.stable.ticker}`} />
                </div>
              </div>
              <div className="i-stack">
                <section className="l-sheet">
                  <div className="i-askh"><Icon name="chat" size={20} /><h2 className="l-h2">Ask your data</h2></div>
                  <AskForm onAsk={ask} placeholder="E.g. lines near liquidation" />
                  <Suggestions onAsk={ask} />
                </section>
                <section className="l-sheet lst">
                  <Row href="/app/issuer/tools" chip={<span className="l-ficha"><Icon name="send" size={20} /></span>} name="Send test tokens" sub="Demo only" chevron />
                </section>
              </div>
            </div>
            <Sheet title="By asset" className="l-wide">
              {stats.map((a) => (
                <div key={a.ticker} className="i-asset">
                  <Row chip={<AssetChip ticker={a.ticker} />} name={`${a.ticker} · ${a.name}`}
                    sub={a.supply === null ? "Supply unknown" : `${n(a.locked, 2)} of ${n(a.supply, 2)} locked`}
                    value={a.lockedPct === null ? "—" : a.lockedPct > 0 && a.lockedPct < 0.1 ? "<0.1%" : `${n(a.lockedPct, 1)}%`} />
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
            <Tech rows={[
              ["Holders enabled (KYC)", n(s.holders.current.length)],
              ["Holders with a loan", n(holdersWithLoan(s))],
              ["Borrowed against your tokens", `${n(borrowed, 2)} ${s.tokens.stable.ticker}`],
              ["Source", "Chain reads on Cardano Preprod"],
            ]} />
          </>
        );
      }}
    </IssuerGate>
  );
}
