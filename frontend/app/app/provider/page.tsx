"use client";
// Lender home: what the wallet's shares are worth across markets, each market's APY, and the way to deposit or withdraw.

import Link from "next/link";
import { amount, percent, Sign, useApp } from "../shell";
import { Amount, AssetChip, Hero, Notice, Row, Sheet, StatusChip, Tech, Top } from "../ui";
import { position, usd, WithSnapshot } from "./shared";

export default function Page() {
  const { connected } = useApp();
  return (
    <WithSnapshot>{(s) => {
      const t = s.tokens.stable, faucet = 100_000n * 10n ** BigInt(t.decimals);
      const rows = s.markets.map((m) => ({ m, ...position(m), frozen: Boolean(m.pool) && !m.price?.fresh }));
      const total = rows.reduce((sum, r) => sum + r.value, 0n);
      const slug = (ticker: string) => ticker.toLowerCase();
      return (
        <>
          <Top eyebrow="Lender" title="Your deposits" />
          {!connected && <Notice title="Connect Lace">Connect your wallet to see your deposits. The markets below are live.</Notice>}
          <Hero label="Deposited, value now" actions={[
            { label: "Deposit", icon: "deposit", href: "/app/provider/deposit", primary: true },
            { label: "Withdraw", icon: "withdraw", href: "/app/provider/withdraw" },
          ]}>
            <Amount value={usd(total, t)} currency={t.ticker} />
            <p className="l-hint p-on-hero">At each pool&apos;s share value today. It grows as borrowers pay interest.</p>
          </Hero>
          <Sheet title={`Test ${t.ticker} to lend`}>
            <p className="l-p">Demo only: test {t.ticker} stands in for RealFi&apos;s dollar on preprod. Anyone can mint it and it has no value.{s.wallet ? ` You hold ${t.ticker} ${usd(s.wallet.stable, t)}.` : ""}</p>
            <Sign label={`Get ${amount(faucet, t)}`} build={(st) => st.mintUsdrf(faucet)} />
          </Sheet>

          <Sheet title="Your dollars by market" className="p-phone">
            {rows.map(({ m, value, frozen }) => (
              <Row key={m.ix} chip={<AssetChip ticker={m.ticker} />} href={`/app/provider/deposit?m=${slug(m.ticker)}`} chevron
                name={m.ticker} sub={<>{t.ticker} {usd(value, t)}{frozen && ", paused"}</>}
                value={m.pool ? `${percent(m.pool.supplyRateBps)} a year` : "No pool"} positive={Boolean(m.pool)} />
            ))}
          </Sheet>

          <div className="p-desk l-wide">
            {total > 0n && (
              <Sheet title="How your dollars are split">
                {rows.filter((r) => r.value > 0n).map(({ m, value }) => {
                  const pct = Number((value * 10_000n) / total) / 100;
                  return (
                    <div className="p-split" key={m.ix}>
                      <span>{m.ticker}</span>
                      <span className="p-bar" role="img" aria-label={`${pct}% in ${m.ticker}`}><i style={{ width: `${pct}%` }} /></span>
                      <span className="l-mono">{pct.toFixed(1)}%</span>
                    </div>
                  );
                })}
              </Sheet>
            )}
            <Sheet title="Markets">
              <table className="p-table">
                <thead><tr><th>Market</th><th className="num">Your dollars</th><th>Lent from the pool</th><th className="num">Earns a year</th><th><span className="l-sr">Actions</span></th></tr></thead>
                <tbody>
                  {rows.map(({ m, value, max, frozen }) => {
                    const p = m.pool, used = p ? Number(p.utilizationBps) / 100 : 0;
                    return (
                      <tr key={m.ix}>
                        <td><span className="p-mkt"><AssetChip ticker={m.ticker} />{m.ticker}{frozen && <StatusChip tone="warn">Paused</StatusChip>}</span></td>
                        <td className="num">{usd(value, t)}</td>
                        <td>{p ? <span className="p-use"><span className="p-bar"><i style={{ width: `${used}%` }} /></span><span className="l-hint">{used.toFixed(0)}% of {usd(p.cash + p.borrowed, t)}</span></span> : <span className="l-hint">No pool yet</span>}</td>
                        <td className="num">{p ? percent(p.supplyRateBps) : "—"}</td>
                        <td className="p-acts">
                          {p && <Link className="l-btn sm" href={`/app/provider/deposit?m=${slug(m.ticker)}`}>Deposit</Link>}
                          {p && max > 0n && <Link className="l-btn sm alt" href={`/app/provider/withdraw?m=${slug(m.ticker)}`}>Withdraw</Link>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Sheet>
          </div>

          <Tech rows={[
            ["Currency", t.ticker],
            ["What you earn", "Borrow rate × share of the pool lent × (1 − protocol fee)"],
            ["Pools", "One per market, isolated"],
            ...s.markets.filter((m) => m.pool).map((m): [string, string] => [`${m.ticker} borrow rate`, `${percent(m.pool!.rateBpsYear)}, fee ${percent(m.pool!.feeBps)}`]),
          ]} />
        </>
      );
    }}</WithSnapshot>
  );
}
