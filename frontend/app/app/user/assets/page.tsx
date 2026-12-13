"use client";

import Link from "next/link";

import type { MarketSnapshot } from "../../../../lib/market";
import { ago } from "../../../../lib/market";
import { Icon } from "../../icons";
import { Amount, AssetChip, assetColor, Chip, Empty, Hero, Split, Top } from "../../ui";
import { capOf, Gate, heldOf, money, num, owned, perUnit } from "../shared";
import "../user.css";

/** Assets: total value split by asset, then per asset what is held, what is locked in lines and what it is worth. */
export default function Assets() {
  return (
    <>
      <Top title="Assets" />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

/** "Berkshire Hathaway B" reads "Berkshire" where one line is all there is. */
const brief = (name: string) => name.split(" ")[0]!;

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
      <span className="arr"><span className="l-ficha"><Icon name="loan" size={18} /></span><span className="u-ch"><Icon name="chevron" size={18} /></span></span>
      <span><small>You can borrow up to</small><b>{t.ticker} {money(cap, t)}</b></span>
    </Link>
  );
  const stale = rows.filter(({ m }) => m.price && !m.price.fresh);
  return (
    <div className="l-wide u-px u-assets">
      <div className="u-atop">
        <Hero label="Total value">
          <Amount value={money(total, t)} currency="USD" />
          {total > 0n && <Split label="Your assets by value" parts={rows.map(({ m, value }) => ({ label: brief(m.name), value: num(value, t), color: assetColor(m.ticker) }))} />}
        </Hero>
      </div>
      <div className="l-grid2 l-only-m">
        {rows.map(({ m, free, locked, value }) => (
          <div key={m.ticker} className="l-gtile u-still">
            <span className="arr"><AssetChip ticker={m.ticker} />{locked > 0n && <Chip>{money(locked, m.collateral)} locked</Chip>}</span>
            <span>
              <small>{brief(m.name)} · {money(free + locked, m.collateral)} {m.ticker}</small>
              <b>{m.price ? `USD ${money(value, t)}` : "No price"}</b>
            </span>
          </div>
        ))}
        {borrow}
      </div>
      <section className="l-sheet tbl l-only-d">
        <table className="l-table">
          <thead><tr><th>Asset</th><th>Quantity</th><th>Price</th><th>Locked</th><th className="r">Value</th></tr></thead>
          <tbody>
            {rows.map(({ m, free, locked, value }) => (
              <tr key={m.ticker}>
                <td><span className="who"><AssetChip ticker={m.ticker} />{brief(m.name)}</span></td>
                <td>{money(free + locked, m.collateral)} {m.ticker}</td>
                <td>{m.price ? `USD ${money(perUnit(m), t)}` : <span className="u-mut">No price</span>}</td>
                <td className="u-mut">{money(locked, m.collateral)}</td>
                <td className="r u-b6">{m.price ? `USD ${money(value, t)}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {stale.map(({ m }) => <p key={m.ticker} className="l-hint">{m.ticker}: no fresh price for {ago(Math.max(0, s.asOf - m.price!.created))}. It cannot back a loan for now.</p>)}
    </div>
  );
}
