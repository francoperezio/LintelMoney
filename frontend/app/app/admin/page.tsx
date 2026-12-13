"use client";
// Lintel markets: the totals, then one row per market with its price, status, pool use, lines and health.

import Link from "next/link";
import { t as tr } from "../../../lib/i18n";
import { marketFlag, slugOf } from "../../../lib/market";
import { Icon } from "../icons";
import { Amount, AssetChip, Chip, HealthBar, Hero, StatusChip, Top, Usage } from "../ui";
import { shortName } from "../provider/shared";
import { health, lines, priceText, usd, WithSnapshot } from "./shared";

export default function Page() {
  return (
    <WithSnapshot>{(s) => {
      const t = s.tokens.stable;
      const pools = s.markets.flatMap((m) => (m.pool ? [m.pool] : []));
      const borrowed = pools.reduce((sum, p) => sum + p.borrowed, 0n), cash = pools.reduce((sum, p) => sum + p.cash, 0n);
      const open = s.markets.reduce((n, m) => n + m.lines.length, 0);
      const frozen = s.markets.filter((m) => m.pool && !m.price?.fresh).length;
      type M = (typeof s.markets)[number];
      const status = (m: M) => { const f = marketFlag(m); return <StatusChip tone={f.tone}>{f.text}</StatusChip>; };
      const href = (m: M) => `/app/admin/${slugOf(m.ticker)}`;
      const used = (m: M) => (m.pool ? Number(m.pool.utilizationBps) / 10_000 : 0);
      const of = (m: M) => (m.pool ? tr("{amount} of {total}", { amount: `${t.ticker} ${usd(m.pool.borrowed, t)}`, total: usd(m.pool.cash + m.pool.borrowed, t) }) : tr("No pool yet"));
      return (
        <>
          <Top eyebrow={<span className="l-only-d">Lintel</span>} title={tr("Markets")} />
          <div className="l-only-m">
            <Hero label={tr("Lent")}>
              <Amount value={usd(borrowed, t)} currency={t.ticker} />
              <div className="a-chips"><Chip>{lines(open)}</Chip>{frozen > 0 && <Chip tone="warn">{tr("{n} paused", { n: frozen })}</Chip>}</div>
            </Hero>
          </div>
          <div className="l-only-d l-wide">
            <div className="l-dg4 a-kpis">
              <section className="l-kpi"><p className="l-label">{tr("Lent")}</p><b><small>{t.ticker}</small>{usd(borrowed, t)}</b></section>
              <section className="l-kpi"><p className="l-label">{tr("In the pools")}</p><b><small>{t.ticker}</small>{usd(cash, t)}</b></section>
              <section className="l-kpi"><p className="l-label">{tr("Open lines")}</p><b>{open}</b></section>
              <section className="l-kpi"><p className="l-label">{tr("Paused")}</p><b>{frozen}</b></section>
            </div>
          </div>

          <section className="l-sheet lst l-only-m">
            {s.markets.map((m) => (
              <Link key={m.ix} className="l-row a-mrow" href={href(m)}>
                <AssetChip ticker={m.ticker} />
                <span><b>{shortName(m)}</b><small>USD {priceText(s, m)}</small></span>
                {status(m)}
                <span className="a-muse">
                  <Usage value={used(m)} label={tr("Pool use: {use}", { use: of(m) })} />
                  <span className="l-between"><span>{of(m)}</span><span>{lines(m.lines.length)}</span></span>
                </span>
              </Link>
            ))}
          </section>

          <div className="l-only-d l-wide">
            <section className="l-sheet tbl">
              <table className="l-table">
                <thead><tr><th>{tr("Market")}</th><th>{tr("Price")}</th><th>{tr("Status")}</th><th>{tr("Pool usage")}</th><th>{tr("Lines")}</th><th>{tr("Health")}</th><th className="r"><span className="l-sr">{tr("Open")}</span></th></tr></thead>
                <tbody>
                  {s.markets.map((m) => (
                    <tr key={m.ix}>
                      <td><Link href={href(m)} className="who a-lnk"><AssetChip ticker={m.ticker} /><span>{shortName(m)}<small className="a-sub2">{m.ticker}</small></span></Link></td>
                      <td>USD {priceText(s, m)}</td>
                      <td>{status(m)}</td>
                      <td className="a-use"><Usage value={used(m)} label={tr("Pool use: {use}", { use: of(m) })} /><small className="a-sub2">{of(m)}</small></td>
                      <td>{m.lines.length}</td>
                      <td><HealthBar mini {...health(m)} /></td>
                      <td className="r"><Link href={href(m)} className="a-lnk a-go" aria-label={tr("Open {ticker}", { ticker: m.ticker })}><Icon name="chevron" /></Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
          <p className="l-hint l-wide">{tr("A new market starts from the CLI")} (<span className="l-mono">just market-deploy</span>).</p>
        </>
      );
    }}</WithSnapshot>
  );
}
