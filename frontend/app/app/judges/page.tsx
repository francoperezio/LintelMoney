"use client";

import Link from "next/link";

import { ROLES, type RoleKey } from "../nav";
import { useApp } from "../shell";
import { Sheet, Top } from "../ui";
import { ArchViz, CardsViz, DropViz, MoneyViz, PlanViz, PriceAgeViz } from "./charts";
import "./judges.css";

// The allowance product for the jury. Copy and figures follow spec/card.md ("Part 1", "Invariants",
// "Threat model", "Measured", "Demo values"); update both together. Pictures live in charts.tsx.

const STEPS: [string, string][] = [
  ["Plan", "Rosa asks for a 1,000 USDrf line. The app answers: lock 1 lXAU (gold at 2,000). Spending stops at a 28.6% fall; liquidation at 37.5%."],
  ["Lock", "She signs once. The lXAU moves into the line's vault; the debt is zero."],
  ["Give allowances", "Mother 500 a month, brother 200, herself 300 for a trip. Each allowance is a key the app keeps on the holder's phone."],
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

/** "Try this" per role, as the prototype's info panel (pitch/prototype.md §2.2): a line on who it is and shortcuts to real screens. */
const TRY: { role: RoleKey; about: string; steps: [string, string][] }[] = [
  { role: "user", about: "Rosa holds tokenized gold. She borrows dollars against it without selling, and gives allowances.", steps: [
    ["/app/user/borrow", "Simulate a loan and pick the collateral"],
    ["/app/user/send", "Send money from your balance or your line"],
    ["/app/user/activity", "Open a payment and see its receipt"],
  ] },
  { role: "provider", about: "Deposits USDrf into a market's pool and earns the interest the lines pay.", steps: [
    ["/app/provider/deposit", "Deposit into the gold market"],
    ["/app/provider/withdraw", "Withdraw part of your dollars"],
  ] },
  { role: "admin", about: "The operator: opens one market per asset, sets its risk rules and watches its lines.", steps: [
    ["/app/admin", "See how the gold market's lines are doing"],
    ["/app/admin", "Find out why a market is paused"],
  ] },
  { role: "issuer", about: "Tokenizes the asset, keeps its KYC list and sees how its token is used.", steps: [
    ["/app/issuer/ask", "Ask your data for a chart"],
    ["/app/issuer/tools", "Send test tokens to Rosa"],
  ] },
];

function Table({ rows, head }: { rows: string[][]; head?: string[] }) {
  return (
    <div className="lj-table">
      <table>
        {head && <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>}
        <tbody>{rows.map(([k, ...v]) => <tr key={k}><th scope="row">{k}</th>{v.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export default function Judges() {
  const { market } = useApp();
  return (
    <>
      <div className="lj-intro">
        <Top eyebrow="For judges" title="Dollar allowances backed by savings" />
        <p className="l-p">A credit line on Cardano for migrants, spent through allowances with a monthly limit each. Numbers are Rosa&apos;s demo line, computed with the protocol&apos;s own formulas.</p>
      </div>

      <section className="lj-try" aria-labelledby="lj-try">
        <h2 id="lj-try" className="l-h2">Try this</h2>
        <div className="lj-roles">
          {TRY.map(({ role, about, steps }) => {
            const r = ROLES.find((x) => x.key === role)!;
            return (
              <article key={role} className="l-sheet lj-role">
                <header>
                  <h3>{r.title}</h3>
                  <span className="l-label">{r.sub}</span>
                </header>
                <p className="l-p">{about}</p>
                <ol>
                  {steps.map(([href, label], i) => (
                    <li key={label}><Link href={href}><span className="lj-n">{i + 1}</span>{label}<span aria-hidden="true" className="lj-go">→</span></Link></li>
                  ))}
                </ol>
              </article>
            );
          })}
        </div>
      </section>

      <div className="lj">
        <Sheet title="1. The problem">
          <p className="l-p">Latin Americans working in Australia save in AUD and send money home every month. Each transfer costs: the World Bank&apos;s average remittance cost is around 6% (to confirm against <em>Remittance Prices Worldwide</em>). On a temporary visa they have no Australian credit history, so no bank lends to them.</p>
          <p className="l-p">Lock part of the savings, held as a tokenized asset, and get a dollar line. Each allowance spends on it directly. Nothing is sent, the savings stay invested, and the owner sees and limits every payment.</p>
        </Sheet>

        <Sheet title="2. How it works, in Rosa's numbers">
          <ol className="lj-steps">{STEPS.map(([k, v]) => <li key={k}><b>{k}</b><span>{v}</span></li>)}</ol>
          <PlanViz />
          <CardsViz />
        </Sheet>

        <Sheet title="3. Architecture">
          <p className="l-p">One Aiken <code>market</code> script per collateral token. Its single pool UTxO holds the providers&apos; USDrf and a borrow index. Each line is a UTxO at the same script, with its allowances (holder, limit, spent, period, frozen) in the datum. The collateral sits apart, in a vault UTxO at the CIP-113 programmable address, owned by the market.</p>
          <ArchViz />
          <p className="l-p"><strong>Why the vault is split from the line.</strong> Every payment updates the line&apos;s debt. If the collateral lived in the line, every payment would be a CIP-113 transfer (registry proofs, the token&apos;s transfer logic) and the allowance list would press on the programmable address&apos;s datum limit. Split, Spend touches two plain UTxOs:</p>
          <Table head={["Transaction", "Bytes · CPU steps"]} rows={MEASURED.map(([k, b, s]) => [k, `${b} · ${s}`])} />
          <p className="l-hint">Measured on a Yaci devnet, every redeemer summed. Scaffolded with cardano-init (Aiken, MeshJS, Yaci DevKit, Next.js, one blueprint between them). From ContractsLibrary: <code>is_authorized</code> for owners and allowance holders (key or script), and Settings instances for the market&apos;s rate, risk and oracle, and for the issuer&apos;s KYC list, each change behind an on-chain delay.</p>
        </Sheet>

        <Sheet title="4. Security">
          <p className="l-p">What the validator checks, action by action:</p>
          <Table rows={CHECKS} />
          <p className="l-p">Debt grows only by a Spend from an unfrozen allowance on that line. An allowance holder can only spend; the owner alone changes allowances and takes collateral. If gold falls, spending stops well before anything is sold:</p>
          <DropViz />
          <PriceAgeViz />
          <p className="l-p"><strong>Honest limits.</strong> Every payment, repayment and deposit of a market spends its one pool UTxO: one per block per market, about one every 20 seconds for every line on that collateral. A batcher or several pool UTxOs lift it; both are later work. A stolen allowance key spends up to its period limit until the owner freezes it. The oracle and the operator&apos;s risk settings are trusted; on the test network the price feed is ours.</p>
        </Sheet>

        <Sheet title="5. Business">
          <p className="l-p">Providers deposit USDrf and earn the interest the lines pay. We keep <code>fee_bps</code> of that interest as the market&apos;s reserve; later, a share of the local payment partner&apos;s spread. Users pay interest only on what was spent, only until they repay.</p>
          <MoneyViz />
          <p className="l-hint">Assumptions to test with interviews: migrants hold dollar or gold savings, send money monthly, and would lock part of it. The first corridor, payment partner and AUD on-ramp are still open.</p>
        </Sheet>

        <Sheet title="Where it stands" className="lj-note">
          {market.status === "none" && <p className="l-p">No market is deployed on the test network yet.</p>}
          {market.status === "error" && <p className="l-p">A market is deployed on the test network, but it could not be read: {market.reason}</p>}
          {market.status === "live" && <p className="l-p">A market is live on the Cardano test network{market.snapshot.pool ? `, with ${market.snapshot.lines.length} open line(s)` : ", waiting for its pool"}. The other screens read it from the chain.</p>}
        </Sheet>
      </div>
    </>
  );
}
