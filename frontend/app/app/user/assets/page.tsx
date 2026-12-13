"use client";

import Link from "next/link";

import type { MarketSnapshot } from "../../../../lib/market";
import { ago } from "../../../../lib/market";
import { Icon } from "../../icons";
import { Amount, AssetChip, assetColor, Chip, Empty, Hero, Split, Tech, Top } from "../../ui";
import { capOf, Gate, heldOf, money, num, owned, perUnit } from "../shared";
import "../user.css";

/** Assets: total value split by asset, then per asset what is held, what is locked in lines and what it is worth. */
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
  const cap = s.markets.reduce((a, m) => a + capOf(s, m).cap, 0n);
  if (!rows.length) return <Empty title="No assets">This network lists no issuer assets.</Empty>;
  const borrow = (
    <Link className="l-gtile" href="/app/user/borrow">
      <span className="arr"><span className="l-ficha"><Icon name="borrow" size={18} /></span><span style={{ marginLeft: "auto" }}><Icon name="chevron" size={18} /></span></span>
      <span><small>You can borrow up to</small><b>{t.ticker} {money(cap, t)}</b></span>
    </Link>
  );
  const stale = rows.filter(({ m }) => m.price && !m.price.fresh);
  return (
    <div className="l-wide u-stack">
      <div className="u-atop">
        <Hero label="Worth in total">
          <Amount value={money(total, t)} currency="USD" />
          {total > 0n && <Split label="Your assets by value" parts={rows.map(({ m, value }) => ({ label: m.ticker, value: num(value, t), color: assetColor(m.ticker) }))} />}
          <p className="l-hint">The issuer mints these tokens. They stay yours, locked only while a loan is open.</p>
        </Hero>
        <div className="l-only-d">{borrow}</div>
      </div>
      <div className="l-grid2 l-only-m">
        {rows.map(({ m, free, locked, value }) => (
          <div key={m.ticker} className="l-gtile u-still">
            <span className="arr"><AssetChip ticker={m.ticker} />{locked > 0n && <Chip>{money(locked, m.collateral)} locked</Chip>}</span>
            <span>
              <small>{m.name} · {money(free + locked, m.collateral)} {m.ticker}</small>
              <b>{m.price ? `USD ${money(value, t)}` : "No price"}</b>
              <small>Free {money(free, m.collateral)}</small>
            </span>
          </div>
        ))}
        {borrow}
      </div>
      <section className="l-sheet tbl l-only-d">
        <table className="l-table">
          <thead><tr><th>Asset</th><th>Quantity</th><th>Free</th><th>Locked</th><th>Price</th><th className="r">Value</th></tr></thead>
          <tbody>
            {rows.map(({ m, free, locked, value }) => (
              <tr key={m.ticker}>
                <td><span className="who"><AssetChip ticker={m.ticker} />{m.name}</span></td>
                <td>{money(free + locked, m.collateral)} {m.ticker}</td>
                <td>{money(free, m.collateral)}</td>
                <td>{money(locked, m.collateral)}</td>
                <td>{m.price ? `USD ${money(perUnit(m), t)}` : <span className="u-mut">No price</span>}</td>
                <td className="r"><b>{m.price ? `USD ${money(value, t)}` : "—"}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {stale.map(({ m }) => <p key={m.ticker} className="l-hint">{m.ticker}: no fresh price for {ago(Math.max(0, s.asOf - m.price!.created))}. It cannot back a loan for now.</p>)}
      <Tech rows={rows.map(({ m }) => [m.ticker, m.price ? `USD ${money(perUnit(m), t)}, ${ago(Math.max(0, s.asOf - m.price.created))} ago` : "No price"] as [string, string]).concat([["Type", "CIP-113 (programmable)"]])} />
    </div>
  );
}
