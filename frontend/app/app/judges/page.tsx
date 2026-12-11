"use client";

import { useApp } from "../shell";
import { DropViz, LoanViz, MoneyViz, PoolsViz, PriceAgeViz } from "./charts";

// The lending model in financial terms, for the jury. Copy and figures follow spec/lending.md
// ("Pools", "Formulas", "Threat model") with the demo parameters; update both together. Pictures live in charts.tsx.

const PARAMETERS: [string, string][] = [
  ["Max loan", "70% of collateral"],
  ["Rate and term", "Set by each lender"],
  ["Longest term", "365 days"],
  ["Protocol fee", "10% of interest"],
  ["Liquidation discount", "10%"],
  ["Grace after a call", "72 hours"],
];

export default function Judges() {
  const { market } = useApp();
  return (
    <article className="thread judges">
      <header className="greeting">
        <p className="hint mono">For judges</p>
        <h1>How the lending works</h1>
        <p className="hint">Dollar loans against tokenized apartments, in five pictures. Numbers are the demo values.</p>
      </header>

      <section className="card">
        <h3>1. Each lender has their own pool</h3>
        <p>A lender deposits dollars (USDrf) and quotes a rate and a longest term. A borrower picks one pool and borrows from it.</p>
        <PoolsViz />
        <p className="hint">The shape of FluidTokens&apos; lending v4. We chose it over a shared pool with shares (Liqwid).</p>
      </section>

      <section className="card">
        <h3>2. A loan is at most 70% of the collateral</h3>
        <p>Collateral is apartment tokens, valued at the price the issuer publishes from an appraisal. Interest is simple and fixed for the whole term when the loan opens. Pay any amount at any time; the collateral returns when the debt is zero.</p>
        <LoanViz />
        <div className="stats">
          {PARAMETERS.map(([label, value]) => <div key={label} className="stat"><span>{label}</span><strong>{value}</strong></div>)}
        </div>
      </section>

      <section className="card">
        <h3>3. If the price drops</h3>
        <p>Above 70%, anyone can call the loan. The borrower gets 72 hours to pay down or add collateral. If not, or if the loan is past due, an approved buyer takes all the collateral at 10% under the price.</p>
        <DropViz />
      </section>

      <section className="card">
        <h3>4. Where the money goes</h3>
        <p>The example loan: 66,000 for 180 days at 12%, ending three ways.</p>
        <MoneyViz />
      </section>

      <section className="card">
        <h3>5. The price has an expiry</h3>
        <p>The asset has no daily quote, so the issuer&apos;s appraisal is the price. Only buyers the issuer verified can take collateral. The operator changes risk parameters only after an announced delay, and open loans keep their terms.</p>
        <PriceAgeViz />
        <p className="hint">On the test network both tokens are test tokens with no value. Nobody can seize or freeze collateral in this demo.</p>
      </section>

      <section className="card note">
        <h3>Where it stands</h3>
        {market.status === "none" && <p>No market is deployed on the test network yet.</p>}
        {market.status === "error" && <p>A market is deployed on the test network, but it could not be read: {market.reason}</p>}
        {market.status === "live" && <p>A market is live on the Cardano test network, with {market.snapshot.pools.length} pool(s) and {market.snapshot.loans.length} open loan(s). The other screens read it from the chain.</p>}
      </section>
    </article>
  );
}
