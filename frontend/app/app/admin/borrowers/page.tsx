"use client";
// Every borrower across markets, the riskiest line first.

import Link from "next/link";
import { borrowers, slugOf, type Borrower } from "../../../../lib/market";
import { Icon } from "../../icons";
import { Amount, AssetChip, Chip, Empty, HealthBar, Hero, Row, StatusChip, Top } from "../../ui";
import { owner, TONE, usd, WithSnapshot, WORDS } from "../shared";

const href = (b: Borrower) => `/app/admin/${slugOf(b.lines[0]!.market.ticker)}`;
const ltvs = (b: Borrower) => b.lines.map(({ market, line }) => `${market.ticker} ${(Number(line.ltvBps) / 100).toFixed(0)}%`).join(" · ");
const count = (b: Borrower, state: Borrower["worst"]) => b.lines.filter(({ line }) => line.state === state).length;

export default function Page() {
  return (
    <WithSnapshot>{(s) => {
      const t = s.tokens.stable, all = borrowers(s.markets);
      const owed = all.reduce((sum, b) => sum + b.owed, 0n);
      const risky = all.filter((b) => b.worst !== "healthy").length;
      return (
        <>
          <Top eyebrow={<span className="l-only-d">Lintel</span>} title="Borrowers" />
          <div className="l-only-m">
            <Hero label="Owed across markets">
              <Amount value={usd(owed, t)} currency={t.ticker} />
              <div className="a-chips"><Chip>{all.length} borrower{all.length === 1 ? "" : "s"}</Chip><Chip tone={risky ? "warn" : undefined}>{risky} at risk</Chip></div>
            </Hero>
          </div>
          <div className="l-only-d l-wide">
            <div className="l-dg4 a-kpis">
              <section className="l-kpi"><p className="l-label">Owed across markets</p><b><small>{t.ticker}</small>{usd(owed, t)}</b></section>
              <section className="l-kpi"><p className="l-label">Borrowers</p><b>{all.length}</b></section>
              <section className="l-kpi"><p className="l-label">Open lines</p><b>{all.reduce((n, x) => n + x.lines.length, 0)}</b></section>
              <section className="l-kpi"><p className="l-label">At risk</p><b>{risky}</b></section>
            </div>
          </div>
          {all.length === 0 ? <div className="l-wide"><Empty title="No open lines">No market has an open line yet.</Empty></div> : <>
            <div className="l-sech l-wide"><h2 className="l-h2">Riskiest line first</h2></div>
            <section className="l-sheet lst l-only-m">
              {all.map((b) => (
                <Row key={b.owner} href={href(b)} chevron
                  chip={<AssetChip ticker={b.lines[0]!.market.ticker} />}
                  name={<>{owner(b.owner)} <StatusChip tone={TONE[b.worst]}>{WORDS[b.worst]}</StatusChip></>}
                  sub={ltvs(b)}
                  value={`${t.ticker} ${usd(b.owed, t)}`} />
              ))}
            </section>
            <div className="l-only-d l-wide">
              <section className="l-sheet tbl">
                <table className="l-table">
                  <thead><tr><th>Borrower</th><th>Loan against collateral</th><th>Owes</th><th>Lines</th><th>Status</th><th className="r"><span className="l-sr">Open</span></th></tr></thead>
                  <tbody>
                    {all.map((b) => (
                      <tr key={b.owner}>
                        <td><Link href={href(b)} className="who a-lnk"><AssetChip ticker={b.lines[0]!.market.ticker} />{owner(b.owner)}</Link></td>
                        <td>{ltvs(b)}</td>
                        <td>{t.ticker} {usd(b.owed, t)}</td>
                        <td><HealthBar mini ok={count(b, "healthy")} warn={count(b, "watch")} bad={count(b, "liquidatable")} /></td>
                        <td><StatusChip tone={TONE[b.worst]}>{WORDS[b.worst]}</StatusChip></td>
                        <td className="r"><Link href={href(b)} className="a-lnk a-go" aria-label="Open the market"><Icon name="chevron" /></Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>
          </>}
        </>
      );
    }}</WithSnapshot>
  );
}
