"use client";

import Link from "next/link";

import { ROLES, type RoleKey } from "../nav";
import { useApp } from "../shell";
import { Chip, Row, Sheet, Top } from "../ui";
import { ArchViz, DropViz, MoneyViz, PlanViz, PriceAgeViz } from "./charts";
import "./judges.css";

// The product for the jury: one person per line, a due date, the issuer's buyback. Copy and figures follow
// spec/lending.md and the README's criteria table; update them together. Pictures live in charts.tsx.

const REPO = "https://github.com/francoperezio/LintelMoney";

/** The official criteria, short; the README holds the full table with links. */
const CRITERIA: [string, string][] = [
  ["Technical execution", "One Aiken validator for the pool, the lines, the vaults and every NFT; integer math in math.ak mirrored by quote.ts and shown before signing"],
  ["Innovation", "Credit against CIP-113 real-world assets with KYC, where the token's issuer is the one buyer of the collateral; deposit and withdraw also in Tx3; Ask your data"],
  ["Completeness", "Three live markets on preprod (lXAU, lXAG, lBRKB), screens for every role, and a demo wallet to try it with no extension"],
  ["Security", "192 Aiken tests, 129 of them attacks that must fail; attacks also submitted to a devnet and rejected by the node, each next to an honest control"],
  ["cardano-init, ContractsLibrary", "Scaffolded with cardano-init; Settings for the issuer's KYC list and each market's risk, the CIP-113 core, registerWithdrawalScript"],
  ["Business", "10% of the interest and 1% of every buyback, read from each market's Settings on chain"],
];

const STEPS: [string, string][] = [
  ["Plan", "Rosa asks for a 1,000 USDrf line. The app answers: lock 1 lXAU (gold at 2,000). Spending stops at a 28.6% fall; the buyback line is at 37.5%."],
  ["Lock and open", "She signs once and picks a term, which sets the line's due date. The lXAU moves into the line's vault; the debt is zero."],
  ["Send", "She sends 35 USDrf from the line to any address. The dollars leave the pool and the debt is 35, accruing interest at the market's rate."],
  ["Repay or buyback", "She repays any time and closes at zero debt to get her gold back. If gold falls past the threshold, or she still owes a week after the due date, the issuer buys the gold back and she keeps the rest."],
];

const CHECKS: [string, string][] = [
  ["Spend", "Signed by the line's owner; the whole validity window ends by the due date; debt within the line's credit limit; line still borrowable at 70% at a fresh oracle price; pool has the cash"],
  ["ManageLine", "Owner only: may lower the credit limit; the due date, the line's value and its debt cannot change"],
  ["Repay", "Anyone, no price or settings needed: a stale feed never blocks paying back"],
  ["Buyback", "Signed by the market's buyer, the issuer; only past the liquidation threshold, or past the due date plus the grace with debt left; pays the debt plus Lintel's 1% fee, takes at most the debt plus its discount and the fee at the feed price, the rest goes to the owner"],
  ["Collateral", "Leaves the vault only on close at zero debt (to the owner), on a withdrawal that stays borrowable, or in the issuer's buyback"],
  ["Lines and vaults", "A line UTxO needs its line NFT, minted only by OpenLine; a vault must carry the id of the line spent with it; a UTxO sent to the market without an NFT can never be spent"],
  ["Collateral holder", "The vault never leaves the CIP-113 address, and only a holder the issuer enabled can receive the token"],
];

/** The headline figures, as KPI tiles: the same numbers as the tables below. */
const FACTS: [string, string][] = [["Aiken tests", "192"], ["Attacks that must fail", "129"], ["Markets on preprod", "3"], ["Bytes per payment", "1,318"]];

const MEASURED: [string, string, string][] = [
  ["Spend", "1,318", "372M"],
  ["OpenLine (CIP-113 transfer)", "6,075", "428M"],
  ["Liquidate (CIP-113 transfer)", "6,017", "567M"],
];

/** "Try this" per role, as the prototype's info panel (pitch/prototype.md §2.2): a line on who it is and shortcuts to real screens. */
const TRY: { role: RoleKey; about: string; steps: [string, string][] }[] = [
  { role: "user", about: "Rosa holds tokenized gold. She borrows dollars against it without selling.", steps: [
    ["/app/user/borrow", "Lock lXAU, pick a term and open a line"],
    ["/app/user/send", "Send dollars from your line"],
    ["/app/user/loan", "Repay and close to get the gold back"],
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
    ["/app/issuer/buyback", "Buy back a line past the threshold or past due"],
  ] },
];

function Table({ rows, head }: { rows: string[][]; head?: string[] }) {
  return (
    <div className="lj-scroll">
      <table className="l-table lj-t">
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
      <Top eyebrow="For judges" title="Dollars against tokenized gold" />
      <div className="l-dg2 l-wide">
        <Sheet>
          <p className="l-p">A dollar credit line on Cardano against a CIP-113 token: one person per line, a due date, and the token&apos;s issuer as the only buyer on default. Numbers are Rosa&apos;s demo line, computed with the protocol&apos;s own formulas.</p>
          <Link className="l-btn" href="/app/demo">Try it without a wallet</Link>
          <p className="l-hint">No Lace needed: a demo wallet in this browser, funded with test assets in about five minutes.</p>
        </Sheet>
        <Sheet title="Where it stands">
          {market.status === "none" && <p className="l-p">No market is deployed on the test network yet.</p>}
          {market.status === "error" && <p className="l-p">A market is deployed on the test network, but this page could not read it just now. Reload in a minute.</p>}
          {market.status === "live" && <p className="l-p">A market is live on the Cardano test network{market.snapshot.pool ? `, with ${market.snapshot.lines.length} open line${market.snapshot.lines.length === 1 ? "" : "s"}` : ", waiting for its pool"}. The other screens read it from the chain.</p>}
        </Sheet>
      </div>
      <div className="l-dg4 l-wide lj-facts">
        {FACTS.map(([k, v]) => <div key={k} className="l-kpi"><span className="l-label">{k}</span><b>{v}</b></div>)}
      </div>

      <Sheet title="Criteria and evidence" className="tbl l-wide">
        <Table head={["Criterion", "What Lintel does"]} rows={CRITERIA} />
        <p className="l-hint">Every row links to code, tests and preprod transactions in the <a className="lj-a" href={`${REPO}#at-a-glance-criteria-and-evidence`} target="_blank" rel="noreferrer">README</a>, with the <a className="lj-a" href={`${REPO}#attacks-rejected-by-the-node`} target="_blank" rel="noreferrer">attacks rejected by the node</a>.</p>
      </Sheet>

      <section className="lj-try l-wide" aria-labelledby="lj-try">
        <div className="l-sech"><h2 id="lj-try" className="l-h2">Try this</h2></div>
        <div className="l-dg2e">
          {TRY.map(({ role, about, steps }) => {
            const r = ROLES.find((x) => x.key === role)!;
            return (
              <article key={role} className="l-sheet lj-role">
                <header className="lj-role-h">
                  <h3 className="l-h2">{r.title}</h3>
                  <Chip>{r.sub}</Chip>
                </header>
                <p className="l-p">{about}</p>
                <ol>
                  {steps.map(([href, label], i) => (
                    <li key={label}><Row chip={<span className="l-ficha lj-n">{i + 1}</span>} name={label} chevron href={href} /></li>
                  ))}
                </ol>
              </article>
            );
          })}
        </div>
      </section>

      <div className="lj l-wide">
        <Sheet title="1. The problem">
          <div className="lj-cols even">
            <p className="l-p">Latin Americans working in Australia save in AUD and send money home every month, paying a fee on each transfer. On a temporary visa they have no local credit history to borrow on.</p>
            <p className="l-p">Lock part of the savings, held as a tokenized asset, and get a dollar line. Send from it to any address when needed; the savings stay invested, and the debt is repaid by the due date.</p>
          </div>
        </Sheet>

        <Sheet title="2. How it works, in Rosa's numbers">
          <div className="lj-cols">
            <ol className="lj-steps">{STEPS.map(([k, v]) => <li key={k}><b>{k}</b><span>{v}</span></li>)}</ol>
            <PlanViz />
          </div>
        </Sheet>

        <Sheet title="3. Architecture">
          <div className="lj-cols">
            <div>
              <p className="l-p">One Aiken <code>market</code> script per collateral token. Its single pool UTxO holds the providers&apos; USDrf and a borrow index. Each line is a UTxO at the same script, with its debt, credit limit and due date in the datum. The collateral sits apart, in a vault UTxO at the CIP-113 programmable address, owned by the market.</p>
              <p className="l-p"><strong>Why the vault is split from the line.</strong> Every payment updates the line&apos;s debt. If the collateral lived in the line, every payment would be a CIP-113 transfer (registry proofs, the token&apos;s transfer logic). Split, Spend touches two plain UTxOs.</p>
            </div>
            <ArchViz />
          </div>
          <Table head={["Transaction", "Size · CPU"]} rows={MEASURED.map(([k, b, s]) => [k, `${b} bytes · ${s} CPU steps`])} />
          <p className="l-hint">Measured on a Yaci devnet on 2026-12-12, every redeemer summed. Scaffolded with cardano-init (Aiken, MeshJS, Yaci DevKit, Next.js, one blueprint between them). From ContractsLibrary: <code>is_authorized</code> for owners (key or script), and Settings instances for the market&apos;s rate, risk and oracle, and for the issuer&apos;s KYC list, each change behind an on-chain delay.</p>
        </Sheet>

        <Sheet title="4. Security">
          <p className="l-p">What the validator checks, action by action:</p>
          <Table rows={CHECKS} />
          <div className="lj-cols">
            <p className="l-p">Debt grows only by a Spend signed by the line&apos;s owner, before its due date. Only the issuer buys collateral back, and only when the line is past the threshold or in default. If gold falls, spending stops well before anything is bought back.</p>
            <DropViz />
          </div>
          <div className="lj-cols">
            <p className="l-p">A feed price is good for one hour. After that, payments, collateral withdrawals and buybacks wait for a new price; repaying, adding collateral and closing go on.</p>
            <PriceAgeViz />
          </div>
        </Sheet>

        <Sheet title="5. Business">
          <div className="lj-cols">
            <p className="l-p">Providers deposit USDrf and earn the interest the lines pay. Lintel keeps <code>fee_bps</code> (10%) of that interest and 1% of the debt of every buyback, both in the market&apos;s reserve and both read from its Settings on chain. Issuance (CIP-113) and a white-label app are priced per tokenizer. Users pay interest only on what was spent, only until they repay.</p>
            <MoneyViz />
          </div>
          <p className="l-hint">Unit economics and the tokenizer scenario are in <a className="lj-a" href={`${REPO}/blob/main/docs/business-model.md`} target="_blank" rel="noreferrer">docs/business-model.md</a>.</p>
        </Sheet>
      </div>
    </>
  );
}
