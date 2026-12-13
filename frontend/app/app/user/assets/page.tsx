"use client";

import type { MarketSnapshot } from "../../../../lib/market";
import { ago } from "../../../../lib/market";
import { AssetChip, Empty, Row, Sheet, Tech, Top } from "../../ui";
import { Amount } from "../../ui";
import { PartBar } from "../../ui/drawings";
import { Gate, heldOf, money, num, owned, perUnit } from "../shared";
import "../user.css";

/** Assets: total value, and per asset what is held against what is locked in lines. */
export default function Assets() {
  return (
    <>
      <Top title="Your assets" />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const t = s.tokens.stable, mine = owned(s);
  const rows = s.markets.map((m) => {
    const free = heldOf(s, m), locked = mine.filter((o) => o.m.ix === m.ix).reduce((a, o) => a + o.line.collateralQty, 0n);
    const one = 10n ** BigInt(m.collateral.decimals);
    return { m, free, locked, value: ((free + locked) * perUnit(m)) / one };
  });
  const total = rows.reduce((a, r) => a + r.value, 0n);
  if (!rows.length) return <Empty title="No assets">This network lists no issuer assets.</Empty>;
  return (
    <div className="l-wide u-stack">
      <Sheet>
        <p className="l-label">Worth in total</p>
        <Amount value={money(total, t)} currency="USD" size={40} />
        <p className="l-hint">The issuer mints these tokens. They stay yours, locked only while a loan is open.</p>
      </Sheet>
      <div className="u-cols">
        {rows.map(({ m, free, locked, value }) => (
          <Sheet key={m.ticker}>
            <Row chip={<AssetChip ticker={m.ticker} />} name={m.name} sub={m.price ? `USD ${money(perUnit(m), t)} per ${m.ticker}` : "No price yet"} value={`USD ${money(value, t)}`} />
            <PartBar width={250} total={num(free + locked, m.collateral)} part={num(locked, m.collateral)} totalLabel={`You hold ${money(free + locked, m.collateral)}`} partLabel={`Locked ${money(locked, m.collateral)}`} restLabel={`Free ${money(free, m.collateral)}`} />
            {m.price && !m.price.fresh && <p className="l-hint">No fresh price for {ago(Math.max(0, s.asOf - m.price.created))}: it cannot back a loan for now.</p>}
          </Sheet>
        ))}
      </div>
      <Tech rows={rows.map(({ m }) => [m.ticker, m.price ? `USD ${money(perUnit(m), t)}, ${ago(Math.max(0, s.asOf - m.price.created))} ago` : "No price"] as [string, string]).concat([["Type", "CIP-113 (programmable)"]])} />
    </div>
  );
}
