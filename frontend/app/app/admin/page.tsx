"use client";
// Lintel markets: four totals, then one row per market with its price, status, pool use, lines and health.

import Link from "next/link";
import { ago, marketFlag, slugOf } from "../../../lib/market";
import { Icon } from "../icons";
import { AssetChip, Hero, Row, Sheet, StatusChip, Top } from "../ui";
import { HealthStackMini } from "../ui/drawings";
import { health, lines, priceText, usd, WithSnapshot } from "./shared";

export default function Page() {
  return (
    <WithSnapshot>{(s) => {
      const t = s.tokens.stable;
      const pools = s.markets.flatMap((m) => (m.pool ? [m.pool] : []));
      const borrowed = pools.reduce((sum, p) => sum + p.borrowed, 0n), cash = pools.reduce((sum, p) => sum + p.cash, 0n);
      const open = s.markets.reduce((n, m) => n + m.lines.length, 0);
      const frozen = s.markets.filter((m) => m.pool && !m.price?.fresh).length;
      const status = (m: (typeof s.markets)[number]) => {
        const f = marketFlag(m);
        return <StatusChip tone={f.tone}>{f.text}</StatusChip>;
      };
      const age = (m: (typeof s.markets)[number]) => (m.price ? `${m.price.fresh ? "published" : "last price"} ${ago(s.asOf - m.price.created)} ago` : "no price yet");
      return (
        <>
          <Top eyebrow="Lintel" title="Markets" />
          <Hero label="Across all markets">
            <div className="a-kpis">
              {[
                ["Borrowed", `${t.ticker} ${usd(borrowed, t)}`],
                ["In the pools", `${t.ticker} ${usd(cash, t)}`],
                ["Open lines", String(open)],
                ["Paused markets", String(frozen)],
              ].map(([label, value]) => <div key={label}><p className="l-label">{label}</p><p className="a-kpi">{value}</p></div>)}
            </div>
          </Hero>

          <Sheet className="a-phone">
            {s.markets.map((m) => (
              <Row key={m.ix} chip={<AssetChip ticker={m.ticker} />} href={`/app/admin/${slugOf(m.ticker)}`} chevron
                name={m.ticker}
                sub={<><span className="a-chip">{status(m)}</span>{m.pool ? `${t.ticker} ${usd(m.pool.borrowed, t)} of ${usd(m.pool.cash + m.pool.borrowed, t)} lent` : "No pool yet"} · {lines(m.lines.length)}</>}
                value={priceText(s, m)} />
            ))}
          </Sheet>

          <Sheet className="a-desk l-wide">
            <table className="a-table">
              <thead><tr><th>Market</th><th className="num">Price</th><th>Status</th><th>Pool use</th><th className="num">Lines</th><th>Health</th><th><span className="l-sr">Open</span></th></tr></thead>
              <tbody>
                {s.markets.map((m) => {
                  const href = `/app/admin/${slugOf(m.ticker)}`, used = m.pool ? Number(m.pool.utilizationBps) / 100 : 0;
                  return (
                    <tr key={m.ix}>
                      <td><Link href={href} className="a-mkt"><AssetChip ticker={m.ticker} /><span>{m.ticker}<br /><span className="l-hint">{m.name}</span></span></Link></td>
                      <td className="num">{priceText(s, m)}<br /><span className="l-hint">{age(m)}</span></td>
                      <td>{status(m)}</td>
                      <td>{m.pool ? <span className="a-use"><span className="a-bar"><i style={{ width: `${used}%` }} /></span><span className="l-hint">{used.toFixed(0)}% of {usd(m.pool.cash + m.pool.borrowed, t)}</span></span> : <span className="l-hint">No pool yet</span>}</td>
                      <td className="num">{m.lines.length}</td>
                      <td><HealthStackMini {...health(m)} /></td>
                      <td><Link href={href} aria-label={`Open ${m.ticker}`}><Icon name="chevron" /></Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Sheet>
          <p className="l-hint">A new market starts from the CLI (<span className="l-mono">just market-deploy</span>).</p>
        </>
      );
    }}</WithSnapshot>
  );
}
