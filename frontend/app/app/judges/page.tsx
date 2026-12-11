"use client";

import { useApp } from "../shell";
import { DropViz, LoanViz, MoneyViz, PoolsViz, PriceAgeViz, RateViz } from "./charts";

// The lending model in financial terms, for the jury. Copy and figures follow spec/lending.md
// ("State", "Formulas", "Threat model") with the demo values; update both together. Pictures live in charts.tsx.

const PARAMETERS: [string, string][] = [
  ["Borrow limit", "70% of collateral"],
  ["Liquidation line", "80% of collateral"],
  ["Rate", "Set by the operator per market"],
  ["Term", "None: repay any time"],
  ["Protocol fee", "10% of interest"],
  ["Liquidation discount", "5%"],
];

export default function Judges() {
  const { market } = useApp();
  return (
    <article className="thread judges">
      <header className="greeting">
        <p className="hint mono">For judges</p>
        <h1>How the lending works</h1>
        <p className="hint">Dollar loans against tokenized gold, in six pictures. Numbers are the demo values.</p>
      </header>

      <section className="card">
        <h3>1. One market per asset, one pool per market</h3>
        <p>We create one market for each synthetic asset. Providers deposit dollars (USDrf) into its single pool and receive shares of it; borrowers lock the asset and borrow from the pool.</p>
        <PoolsViz />
        <p className="hint">The shape of Aave and Compound: shares and a borrow index. Markets are isolated, so a loss in one never touches another.</p>
      </section>

      <section className="card">
        <h3>2. A loan is at most 70% of the collateral</h3>
        <p>The collateral is tXAU, a test stand-in for tokenized gold, priced by a feed in Charli3&apos;s format. The loan stays open until it is repaid; pay any amount at any time and the collateral returns when the debt is zero.</p>
        <LoanViz />
        <div className="stats">
          {PARAMETERS.map(([label, value]) => <div key={label} className="stat"><span>{label}</span><strong>{value}</strong></div>)}
        </div>
      </section>

      <section className="card">
        <h3>3. The rate can change</h3>
        <p>The operator sets each market&apos;s rate. Every open loan pays the new rate from the moment it changes; interest already accrued stays.</p>
        <RateViz />
      </section>

      <section className="card">
        <h3>4. If the price drops</h3>
        <p>Past 80% of the collateral&apos;s value, any approved buyer may take all the collateral at 5% under the feed price. The debt goes to the pool; the rest goes back to the borrower.</p>
        <DropViz />
      </section>

      <section className="card">
        <h3>5. Where the money goes</h3>
        <p>The demo loan a year later, at 8%: a debt of 64,800, ending three ways.</p>
        <MoneyViz />
      </section>

      <section className="card">
        <h3>6. The price has an expiry</h3>
        <p>A price older than an hour is stale. Only buyers the issuer verified can take collateral, and the operator changes rates and risk only after an announced delay.</p>
        <PriceAgeViz />
        <p className="hint">On the test network both tokens are test tokens with no value, and the price feed is ours. Nobody can seize or freeze collateral in this demo.</p>
      </section>

      <section className="card note">
        <h3>Where it stands</h3>
        {market.status === "none" && <p>No market is deployed on the test network yet.</p>}
        {market.status === "error" && <p>A market is deployed on the test network, but it could not be read: {market.reason}</p>}
        {market.status === "live" && <p>A market is live on the Cardano test network{market.snapshot.pool ? `, with ${market.snapshot.loans.length} open loan(s)` : ", waiting for its pool"}. The other screens read it from the chain.</p>}
      </section>
    </article>
  );
}
