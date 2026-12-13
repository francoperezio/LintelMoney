"use client";

import Link from "next/link";

import { t } from "../../../lib/i18n";
import { ROLES, type RoleKey } from "../nav";
import { useApp } from "../shell";
import { Icon } from "../icons";
import { Chip, Gauge, GaugeLegend, Row, Sheet, StatusChip, Top } from "../ui";
import { Bars } from "../ui/drawings";
import { ArchViz, DropViz, MoneyViz, PriceAgeViz } from "./charts";
import "./judges.css";

// The product for the jury: one person per line, a due date, the issuer's buyback. Copy and figures follow
// spec/lending.md and the README's criteria table; update them together. Pictures live in charts.tsx.

const REPO = "https://github.com/francoperezio/LintelMoney";

/** One tile: an icon or a chip, a title and one line. The lists below stay in English and go through t() at render; `raw` keeps the title as written (an on-chain action name). */
type Tile = { icon?: string; chip?: string; title: string; text: string; raw?: boolean };

/** The official criteria, one line each; the README holds the full table with links. */
const CRITERIA: Tile[] = [
  { icon: "tools", title: "Technical execution", text: "One Aiken validator; integer math mirrored off-chain and shown before signing" },
  { icon: "assets", title: "Innovation", text: "Credit against CIP-113 assets with KYC, bought back only by the issuer; Tx3; Ask your data" },
  { icon: "markets", title: "Completeness", text: "Three markets live on preprod, screens for every role, a demo wallet" },
  { icon: "check", title: "Security", text: "192 Aiken tests, 129 of them attacks that must fail; attacks also rejected by a real node" },
  { icon: "line", title: "cardano-init, ContractsLibrary", text: "Scaffolded with cardano-init; Settings for the KYC list and each market's risk" },
  { icon: "price", title: "Business", text: "10% of the interest and 1% of every buyback, read on chain" },
];

/** Rosa's line, step by step (spec/card.md, "Demo values"). */
const STEPS: Tile[] = [
  { icon: "price", title: "Plan", text: "A 1,000 USDrf line asks for 1 lXAU, gold at 2,000" },
  { icon: "loan", title: "Lock and open", text: "One signature; the term sets the due date" },
  { icon: "send", title: "Send", text: "35 USDrf to any address; interest only on what is spent" },
  { icon: "pay", title: "Repay or buyback", text: "Close at zero debt and the gold comes back; past the limits the issuer buys it" },
];

/** What the validator checks, and who may do it. */
const CHECKS: Tile[] = [
  { chip: "Owner", title: "Spend", raw: true, text: "Before the due date, within the limit, borrowable at 70% at a fresh price" },
  { chip: "Owner", title: "ManageLine", raw: true, text: "May only lower the limit; the due date and the debt cannot change" },
  { chip: "Anyone", title: "Repay", raw: true, text: "No price needed: a stale feed never blocks paying back" },
  { chip: "Issuer", title: "Buyback", raw: true, text: "Past 80% or past due plus the grace; pays the debt plus 1%, the rest goes to the owner" },
  { chip: "Vault", title: "Collateral", text: "Leaves only on close at zero debt, a withdrawal that stays borrowable, or a buyback" },
  { chip: "NFT", title: "Lines and vaults", text: "A line needs its NFT, minted only by OpenLine; a vault carries its line's id" },
  { chip: "KYC", title: "Collateral holder", text: "The vault stays at the CIP-113 address; only holders the issuer enabled receive" },
];

/** The headline figures, as KPI tiles. */
const FACTS: [string, string][] = [["Aiken tests", "192"], ["Attacks that must fail", "129"], ["Markets on preprod", "3"], ["Bytes per payment", "1,318"]];

/** Measured on a Yaci devnet on 2026-12-12, every redeemer summed: transaction, bytes, CPU steps. */
const MEASURED: [string, number, string][] = [["Spend", 1318, "372M"], ["OpenLine", 6075, "428M"], ["Liquidate", 6017, "567M"]];

/** "Try this" per role: shortcuts to real screens, following nav.ts. */
const TRY: { role: RoleKey; steps: [string, string][] }[] = [
  { role: "user", steps: [
    ["/app/user/borrow", "Lock lXAU, pick a term and open a line"],
    ["/app/user/send", "Send dollars from your line"],
    ["/app/user/pay", "Repay one payment or all"],
    ["/app/user/loan", "Add collateral, or close to get the gold back"],
    ["/app/user/activity", "Open a payment and see its receipt"],
  ] },
  { role: "provider", steps: [
    ["/app/provider/deposit", "Deposit into the gold market"],
    ["/app/provider/withdraw", "Withdraw part of your dollars"],
  ] },
  { role: "admin", steps: [
    ["/app/admin", "See how each market's lines are doing"],
    ["/app/admin/borrowers", "See every borrower"],
    ["/app/admin/lxau", "Publish the gold price"],
  ] },
  { role: "issuer", steps: [
    ["/app/issuer/ask", "Ask your data for a chart"],
    ["/app/issuer/tools", "Send test tokens to Rosa"],
    ["/app/issuer/buyback", "Buy back a line past the threshold or past due"],
  ] },
];

function Tiles({ items, three }: { items: Tile[]; three?: boolean }) {
  return (
    <ul className={three ? "lj-tiles three" : "lj-tiles"}>
      {items.map(({ icon, chip, title, text, raw }) => (
        <li key={title}>
          {icon && <span className="l-ficha"><Icon name={icon} /></span>}
          <b>{raw ? title : t(title)}{chip && <Chip>{t(chip)}</Chip>}</b>
          <span>{t(text)}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Judges() {
  const { market } = useApp();
  const live = market.status === "live";
  return (
    <>
      <Top eyebrow={t("For judges")} title={t("Dollars against tokenized gold")} />
      <div className="l-dg2 l-wide">
        <Sheet>
          <div><StatusChip tone={live ? "ok" : market.status === "error" ? "warn" : "muted"}>
            {live ? `${t("Live on preprod")}${market.snapshot.pool ? ` · ${t(market.snapshot.lines.length === 1 ? "{n} open line" : "{n} open lines", { n: market.snapshot.lines.length })}` : ""}` : market.status === "error" ? t("Deployed · could not read it just now") : t("No market deployed yet")}
          </StatusChip></div>
          <p className="l-p">{t("A dollar credit line on Cardano against a CIP-113 token: one person per line, a due date, and the token's issuer as the only buyer on default.")}</p>
          <Link className="l-btn" href="/app/demo">{t("Try it without a wallet")}</Link>
          <p className="l-hint">{t("No Lace needed. Ready in about five minutes.")}</p>
        </Sheet>
        <Sheet>
          <div className="l-between"><p className="l-label">{t("Rosa's line · 1,000 USDrf on 1 lXAU")}</p><Chip>{t("Healthy")}</Chip></div>
          <Gauge ratio={0.5} warnAt={0.7} sellAt={0.8}>50<small>%</small></Gauge>
          <GaugeLegend warnAt={0.7} sellAt={0.8} />
        </Sheet>
      </div>
      <div className="l-dg4 l-wide lj-facts">
        {FACTS.map(([k, v]) => <div key={k} className="l-kpi"><span className="l-label">{t(k)}</span><b>{v}</b></div>)}
      </div>

      <div className="lj l-wide">
        <Sheet title={t("Criteria and evidence")}>
          <Tiles items={CRITERIA} three />
          <p className="l-hint">{t("Code, tests and preprod transactions for each are in the")} <a className="lj-a" href={`${REPO}#at-a-glance-criteria-and-evidence`} target="_blank" rel="noreferrer">README</a>{t(", with the")} <a className="lj-a" href={`${REPO}#attacks-rejected-by-the-node`} target="_blank" rel="noreferrer">{t("attacks rejected by the node")}</a>.</p>
        </Sheet>
      </div>

      <section className="lj-try l-wide" aria-labelledby="lj-try">
        <div className="l-sech"><h2 id="lj-try" className="l-h2">{t("Try this")}</h2></div>
        <div className="l-dg2e">
          {TRY.map(({ role, steps }) => {
            const r = ROLES.find((x) => x.key === role)!;
            return (
              <article key={role} className="l-sheet lj-role">
                <header className="lj-role-h">
                  <h3 className="l-h2">{t(r.title)}</h3>
                  <Chip>{t(r.sub)}</Chip>
                </header>
                <ol>
                  {steps.map(([href, label], i) => (
                    <li key={label}><Row chip={<span className="l-ficha lj-n">{i + 1}</span>} name={t(label)} chevron href={href} /></li>
                  ))}
                </ol>
              </article>
            );
          })}
        </div>
      </section>

      <div className="lj l-wide">
        <Sheet title={t("1. The problem, and Rosa's line")}>
          <p className="l-p">{t("Latin Americans working in Australia send money home every month and have no local credit history. Lintel gives them a dollar line against savings held as a tokenized asset, without selling it.")}</p>
          <Tiles items={STEPS} />
        </Sheet>

        <Sheet title={t("2. Architecture")}>
          <div className="lj-cols">
            <div>
              <p className="l-p">{t("One Aiken")} <code>market</code> {t("script per collateral token. The collateral sits apart from the line, so a payment is never a CIP-113 transfer.")}</p>
              <Bars width={280} values={MEASURED.map(([, b]) => b)} labels={MEASURED.map(([k]) => k)} title={t("Bytes per transaction")} highlight={1} />
              <p className="l-hint">{t("Yaci devnet, 2026-12-12. CPU steps: {list}.", { list: MEASURED.map(([k, , s]) => `${k} ${s}`).join(", ") })}</p>
            </div>
            <ArchViz />
          </div>
        </Sheet>

        <Sheet title={t("3. Security")}>
          <Tiles items={CHECKS} />
          <div className="lj-cols">
            <p className="l-p">{t("If gold falls, spending stops well before anything is bought back.")}</p>
            <DropViz />
          </div>
          <div className="lj-cols">
            <p className="l-p">{t("A feed price is good for one hour. Repaying never waits for it.")}</p>
            <PriceAgeViz />
          </div>
        </Sheet>

        <Sheet title={t("4. Business")}>
          <div className="lj-cols">
            <p className="l-p">{t("Lenders earn the interest the lines pay. Lintel keeps 10% of it and 1% of every buyback, both read from the market's Settings on chain.")}</p>
            <MoneyViz />
          </div>
          <p className="l-hint">{t("Unit economics are in")} <a className="lj-a" href={`${REPO}/blob/main/docs/business_model_canvas.pdf`} target="_blank" rel="noreferrer">docs/business_model_canvas.pdf</a>.</p>
        </Sheet>
      </div>
    </>
  );
}
