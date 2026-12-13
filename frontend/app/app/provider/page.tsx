"use client";
// Lender home: what the wallet's shares are worth across markets, each market's APY, and the way to deposit or withdraw.

import Link from "next/link";
import { useState } from "react";
import { amount, percent, Sign } from "../shell";
import { Icon } from "../icons";
import { Amount, AssetChip, Chip, Hero, Row, Sheet, StatusChip, Tech, Top, Usage } from "../ui";
import { position, shortName, usd, WithSnapshot } from "./shared";

/** The demo faucet, tucked behind one row as the prototype does with its test tokens. */
function Faucet({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <section className="l-sheet lst">
        <button type="button" className="l-row" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="p-ficha"><Icon name="deposit" /></span>
          <span><b>{label}</b><small>Demo only</small></span>
          <Icon name="chevron" />
        </button>
      </section>
      {open && children}
    </>
  );
}

export default function Page() {
  return (
    <WithSnapshot>{(s) => {
      const t = s.tokens.stable, faucet = 100_000n * 10n ** BigInt(t.decimals);
      const rows = s.markets.map((m) => ({ m, ...position(m), frozen: Boolean(m.pool) && !m.price?.fresh }));
      const total = rows.reduce((sum, r) => sum + r.value, 0n);
      // ponytail: a display estimate at today's APY, same as the deposit screen; the real yield moves with each pool's use.
      const monthly = rows.reduce((sum, r) => sum + (r.m.pool ? (r.value * r.m.pool.supplyRateBps) / 10_000n / 12n : 0n), 0n);
      const to = (ticker: string) => `/app/provider/deposit?m=${ticker.toLowerCase()}`;
      return (
        <div className="p-home l-wide">
          <Top eyebrow={<span className="l-only-d">Lender</span>} title="Your deposits" />
          <div className="p-head">
            <Hero label="You deposited" actions={[
              { label: "Deposit", icon: "deposit", href: "/app/provider/deposit" },
              { label: "Withdraw", icon: "withdraw", href: "/app/provider/withdraw" },
            ]}>
              <Amount value={usd(total, t)} currency={t.ticker} />
              {monthly > 0n && <div><Chip>About +{t.ticker} {usd(monthly, t)} a month at today&apos;s yield</Chip></div>}
            </Hero>
          </div>

          <div className="l-sech l-only-m"><h2 className="l-h2">By market</h2></div>
          <section className="l-sheet lst l-only-m">
            {rows.map(({ m, value, frozen }) => (
              <Row key={m.ix} chip={<AssetChip ticker={m.ticker} />} href={to(m.ticker)}
                name={shortName(m)} sub={<>{t.ticker} {usd(value, t)}{frozen && " · paused"}</>}
                value={m.pool ? <>{percent(m.pool.supplyRateBps)}<span className="p-sub">a year</span></> : "No pool"} />
            ))}
          </section>
          <section className="l-sheet tbl l-only-d">
            <table className="l-table">
              <thead><tr><th>Market</th><th>Your dollars</th><th>Lent from the pool</th><th className="r">Yearly yield</th></tr></thead>
              <tbody>
                {rows.map(({ m, value, frozen }) => {
                  const p = m.pool, used = p ? Number(p.utilizationBps) / 10_000 : 0;
                  return (
                    <tr key={m.ix}>
                      <td><Link className="who p-lnk" href={to(m.ticker)}><AssetChip ticker={m.ticker} />{shortName(m)}{frozen && <StatusChip tone="warn">Paused</StatusChip>}</Link></td>
                      <td>{t.ticker} {usd(value, t)}</td>
                      <td className="p-use">{p ? <><Usage value={used} label={`${(used * 100).toFixed(0)}% of the ${m.ticker} pool is lent`} /><span className="p-sub">{(used * 100).toFixed(0)} %</span></> : <span className="p-sub">No pool yet</span>}</td>
                      <td className="r"><b>{p ? percent(p.supplyRateBps) : "—"}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <Faucet label={`Get test ${t.ticker}`}>
            <Sheet className="p-faucet" title={`Test ${t.ticker} to lend`}>
              <p className="l-p">Demo only: test {t.ticker} stands in for RealFi&apos;s dollar on preprod. Anyone can mint it and it has no value.{s.wallet ? ` You hold ${t.ticker} ${usd(s.wallet.stable, t)}.` : ""}</p>
              <Sign label={`Get ${amount(faucet, t)}`} build={(st) => st.mintUsdrf(faucet)} />
            </Sheet>
          </Faucet>
          <Tech rows={[
            ["Currency", t.ticker],
            ["Your deposits are worth", "Each pool's share value today; it grows as borrowers pay interest"],
            ["What you earn", "Borrow rate × share of the pool lent × (1 − protocol fee)"],
            ["Pools", "One per market, isolated"],
            ...s.markets.filter((m) => m.pool).map((m): [string, string] => [`${m.ticker} borrow rate`, `${percent(m.pool!.rateBpsYear)}, fee ${percent(m.pool!.feeBps)}`]),
          ]} />
        </div>
      );
    }}</WithSnapshot>
  );
}
