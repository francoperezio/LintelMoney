"use client";
// Every borrower across markets, the riskiest line first.

import { borrowers, slugOf } from "../../../../lib/market";
import { AssetChip, Empty, Hero, Row, Sheet, StatusChip, Top } from "../../ui";
import { owner, TONE, usd, WithSnapshot, WORDS } from "../shared";

export default function Page() {
  return (
    <WithSnapshot>{(s) => {
      const t = s.tokens.stable, all = borrowers(s.markets);
      const owed = all.reduce((sum, b) => sum + b.owed, 0n);
      return (
        <>
          <Top eyebrow="Lintel" title="Borrowers" />
          <Hero label="Owed across markets">
            <p className="a-kpi">{t.ticker} {usd(owed, t)}</p>
            <p className="l-hint a-on-hero">{all.length} borrower{all.length === 1 ? "" : "s"}, {all.filter((b) => b.worst !== "healthy").length} at risk</p>
          </Hero>
          {all.length === 0 ? <Empty title="No open lines">No market has an open line yet.</Empty> : (
            <Sheet title="Riskiest line first">
              {all.map((b) => (
                <Row key={b.owner} href={`/app/admin/${slugOf(b.lines[0]!.market.ticker)}`} chevron
                  chip={<AssetChip ticker={b.lines[0]!.market.ticker} />}
                  name={<>{owner(b.owner)} <StatusChip tone={TONE[b.worst]}>{WORDS[b.worst]}</StatusChip></>}
                  sub={b.lines.map(({ market, line }) => `${market.ticker} ${(Number(line.ltvBps) / 100).toFixed(0)}%`).join(" · ")}
                  value={`${t.ticker} ${usd(b.owed, t)}`} />
              ))}
            </Sheet>
          )}
        </>
      );
    }}</WithSnapshot>
  );
}
