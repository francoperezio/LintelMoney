"use client";

import { useApp } from "../shell";
import { ArchViz, CardsViz, DropViz, MoneyViz, PlanViz, PriceAgeViz } from "./charts";

// The family card for the jury. Copy and figures follow spec/card.md ("Part 1", "Invariants",
// "Threat model", "Measured", "Demo values"); update both together. Pictures live in charts.tsx.

const STEPS: [string, string][] = [
  ["Plan", "Rosa asks for a 1,000 USDrf line. The app answers: lock 1 tXAU (gold at 2,000). Spending stops at a 28.6% fall; liquidation at 37.5%."],
  ["Lock", "She signs once. The tXAU moves into the line's vault; the debt is zero."],
  ["Give allowances", "Mother 500 a month, brother 200, herself 300 for a trip. Each allowance is a key the app keeps on the member's phone."],
  ["Spend and repay", "Her mother pays 35 at the pharmacy: 35 USDrf leave the pool for the local payment partner and the debt is 35. Rosa repays monthly from her salary; the line stays open."],
];

const CHECKS: [string, string][] = [
  ["Spend", "Signed by the allowance's holder (is_authorized); allowance not frozen; within the allowance's period limit; debt within the line's credit limit; line still borrowable at 70% at a fresh oracle price; pool has the cash"],
  ["ManageLine", "Owner only: add, remove, change, freeze allowances; the line's value and debt cannot change"],
  ["Repay", "Anyone, no price or settings needed: a stale feed never blocks paying back"],
  ["Collateral", "Leaves the vault only on close at zero debt (to the owner), on a withdrawal that stays borrowable, or in a liquidation that pays the pool and returns the surplus"],
  ["Lines and vaults", "A line UTxO needs its line NFT, minted only by OpenLine; a vault must carry the id of the line spent with it; a UTxO sent to the market without an NFT can never be spent"],
  ["Collateral holder", "The vault never leaves the CIP-113 address, and only a holder the issuer enabled can receive the token"],
];

const MEASURED: [string, string, string][] = [
  ["Spend, 2 allowances", "1,348", "389M"],
  ["OpenLine (CIP-113 transfer)", "6,075", "428M"],
  ["Liquidate (CIP-113 transfer)", "6,017", "567M"],
];

export default function Judges() {
  const { market } = useApp();
  return (
    <article className="page judges">
      <header className="greeting">
        <p className="hint mono">For judges</p>
        <h1>A family allowance backed by savings</h1>
        <p className="hint">A credit line on Cardano for migrants, spent through allowances their family holds. Numbers are Rosa&apos;s demo line, computed with the protocol&apos;s own formulas.</p>
      </header>

      <section className="card">
        <h3>1. The problem</h3>
        <p>Latin Americans working in Australia save in AUD and send money home every month. Each transfer costs: the World Bank&apos;s average remittance cost is around 6% (to confirm against <em>Remittance Prices Worldwide</em>). On a temporary visa they have no Australian credit history, so no bank lends to them.</p>
        <p>The family allowance: lock part of the savings, held as a tokenized asset, and get a dollar line. The family spends on it directly. Nothing is sent, the savings stay invested, and the owner sees and limits every payment.</p>
      </section>

      <section className="card">
        <h3>2. How it works, in Rosa&apos;s numbers</h3>
        <table><tbody>{STEPS.map(([k, v], i) => <tr key={k}><td><strong>{i + 1}. {k}</strong></td><td>{v}</td></tr>)}</tbody></table>
        <PlanViz />
        <CardsViz />
      </section>

      <section className="card">
        <h3>3. Architecture</h3>
        <p>One Aiken <code>market</code> script per collateral token. Its single pool UTxO holds the providers&apos; USDrf and a borrow index. Each line is a UTxO at the same script, with its allowances (holder, limit, spent, period, frozen) in the datum. The collateral sits apart, in a vault UTxO at the CIP-113 programmable address, owned by the market.</p>
        <ArchViz />
        <p><strong>Why the vault is split from the line.</strong> Every payment updates the line&apos;s debt. If the collateral lived in the line, every payment would be a CIP-113 transfer (registry proofs, the token&apos;s transfer logic) and the allowance list would press on the programmable address&apos;s datum limit. Split, Spend touches two plain UTxOs:</p>
        <table><tbody>
          <tr><td><strong>Transaction</strong></td><td><strong>Bytes · CPU steps</strong></td></tr>
          {MEASURED.map(([k, b, s]) => <tr key={k}><td>{k}</td><td>{b} · {s}</td></tr>)}
        </tbody></table>
        <p className="hint">Measured on a Yaci devnet, every redeemer summed. Scaffolded with cardano-init (Aiken, MeshJS, Yaci DevKit, Next.js, one blueprint between them). From ContractsLibrary: <code>is_authorized</code> for owners and allowance holders (key or script), and Settings instances for the market&apos;s rate, risk and oracle, and for the issuer&apos;s KYC list, each change behind an on-chain delay.</p>
      </section>

      <section className="card">
        <h3>4. Security</h3>
        <p>What the validator checks, action by action:</p>
        <table><tbody>{CHECKS.map(([k, v]) => <tr key={k}><td><strong>{k}</strong></td><td>{v}</td></tr>)}</tbody></table>
        <p>Debt grows only by a Spend from an unfrozen allowance on that line. An allowance holder can only spend; the owner alone changes allowances and takes collateral. If gold falls, spending stops well before anything is sold:</p>
        <DropViz />
        <PriceAgeViz />
        <p><strong>Honest limits.</strong> Every payment, repayment and deposit of a market spends its one pool UTxO: one per block per market, about one every 20 seconds for every family on that collateral. A batcher or several pool UTxOs lift it; both are later work. A stolen allowance key spends up to its period limit until the owner freezes it. The oracle and the operator&apos;s risk settings are trusted; on the test network the price feed is ours.</p>
      </section>

      <section className="card">
        <h3>5. Business</h3>
        <p>Providers deposit USDrf and earn the interest the lines pay. We keep <code>fee_bps</code> of that interest as the market&apos;s reserve; later, a share of the local payment partner&apos;s spread. Users pay interest only on what their family spent, only until they repay.</p>
        <MoneyViz />
        <p className="hint">Assumptions to test with interviews: migrants hold dollar or gold savings, send money monthly, and would lock part of it. The first corridor, payment partner and AUD on-ramp are still open.</p>
      </section>

      <section className="card note">
        <h3>Where it stands</h3>
        {market.status === "none" && <p>No market is deployed on the test network yet.</p>}
        {market.status === "error" && <p>A market is deployed on the test network, but it could not be read: {market.reason}</p>}
        {market.status === "live" && <p>A market is live on the Cardano test network{market.snapshot.pool ? `, with ${market.snapshot.lines.length} open line(s)` : ", waiting for its pool"}. The other screens read it from the chain.</p>}
      </section>
    </article>
  );
}
