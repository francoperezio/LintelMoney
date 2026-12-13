"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "../lib/i18n";
import { LangToggle } from "./lang";
import "./landing.css";

const REPO = "https://github.com/francoperezio/stocky";
const PHOTOS = "/brand/photos";

/** The logo is always the brand file (public/brand/logo), never retyped or recoloured. */
function Logo() {
  return <img className="lp-logo" src="/brand/logo/lintel-logo-horizontal-naranja-blanco.svg" alt="Lintel" width={378} height={76} />;
}

/** Tickers use Inter's tailed l (cv05), so lXAU does not read IXAU. */
function Ticker({ children }: { children: ReactNode }) {
  return <span className="lp-ticker">{children}</span>;
}

function OpenApp({ look = "" }: { look?: string }) {
  return (
    <Link href="/app" className={`lp-cta ${look}`}>
      {t("Open app")} <span aria-hidden="true">→</span>
    </Link>
  );
}

/** The photo pill that names each actor. */
function Pill({ photo, children }: { photo: string; children: ReactNode }) {
  return (
    <span className="lp-pill">
      <img src={`${PHOTOS}/${photo}`} alt="" width={40} height={40} loading="lazy" />
      {children}
    </span>
  );
}

/** Rosa's demo loan as the wallet's home shows it: 1 lXAU at 2,000 locked, 1,000 borrowed. */
function Phone() {
  return (
    <div className="lp-phone" role="img" aria-label={t("Rosa's loan in the app: 1,000 USDrf, with 1 lXAU worth 2,000 dollars locked. The loan is 50% of the value of her gold.")}>
      <div className="lp-ph-screen">
        <div className="lp-ph-hero">
          <span>{t("Your loan")}</span>
          <b>1,000 <small>USDrf</small></b>
          <span>1 <Ticker>lXAU</Ticker> {t("locked · gold at 2,000")}</span>
        </div>
        <div className="lp-ph-sheet">
          <span className="lp-ph-h">{t("Your collateral")}</span>
          <div className="lp-ph-row"><div><b>{t("Gold locked")}</b><span>1 <Ticker>lXAU</Ticker></span></div></div>
          <div className="lp-ph-row"><div><b>{t("Worth")}</b><span>USD 2,000</span></div></div>
          <div className="lp-ph-row">
            <div><b>{t("Loan to value")}</b><span>50%</span></div>
            <i><i style={{ width: "50%" }} /></i>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-in">
          <Link href="/" className="lp-brand"><Logo /></Link>
          <LangToggle className="lp-lang" />
          <OpenApp look="sm" />
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <img
            className="lp-hero-photo"
            src={`${PHOTOS}/portada-mujer-atardecer.jpg`}
            alt={t("A woman with her eyes closed, facing the sunset.")}
            width={1920}
            height={1080}
            fetchPriority="high"
          />
          <div className="lp-in">
            <div className="lp-hero-copy">
              <span className="lp-tag">{t("Lending for tokenized assets")}</span>
              <h1>{t("Spend in dollars")} <span>{t("without selling your savings.")}</span></h1>
              <p className="lp-lead">
                {t("Lock part of your savings, held as tokenized gold, and get dollars in your wallet. Send them or pay with them, and repay month by month. Your savings stay yours.")}
              </p>
              <div className="lp-row">
                <OpenApp />
                <a className="lp-cta line" href="#how">{t("See how")}</a>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="lp-example">
          <div className="lp-in">
            <h2 id="lp-example" className="lp-sr">{t("An example line")}</h2>
            <div className="lp-example">
              <figure className="lp-shot sup">
                <img src={`${PHOTOS}/lingotes-oro.jpg`} alt={t("A hand resting on three gold bars.")} width={1100} height={733} loading="lazy" />
                <figcaption className="lp-gap">
                  <span className="lp-eyebrow">{t("Rosa locks")}</span>
                  <span className="lp-fig">1 <Ticker>lXAU</Ticker></span>
                  <span className="lp-note">{t("gold at 2,000")}</span>
                </figcaption>
              </figure>
              <Phone />
              <dl className="lp-stats">
                <div><dt>{t("Rosa locks")} <small>{t("1 gold token at 2,000")}</small></dt><dd>2,000</dd></div>
                <div><dt>{t("She gets")} <small>{t("dollars, in her wallet")}</small></dt><dd>1,000</dd></div>
                <div><dt>{t("She pays")} <small>{t("at the pharmacy")}</small></dt><dd>35</dd></div>
                <div><dt>{t("Gold can fall")} <small>{t("before anything is sold")}</small></dt><dd>37.5%</dd></div>
              </dl>
            </div>
          </div>
        </section>

        <section id="how" className="lp-how" aria-labelledby="lp-how">
          <div className="lp-in">
            <div className="lp-head">
              <span className="lp-eyebrow">{t("How it works")}</span>
              <h2 id="lp-how">{t("Lock, get dollars, repay.")}</h2>
              <p className="lp-lead">{t("Your savings stay invested. Repay and they come back to you.")}</p>
            </div>
            <div className="lp-how-grid">
              <ol className="lp-steps">
                <li><span className="lp-num">1</span><h3>{t("Lock")}</h3><p>{t("Choose the asset you pledge and say how much you need. The app shows how much it locks, and at what price part of it could be sold.")}</p></li>
                <li><span className="lp-num">2</span><h3>{t("Get dollars")}</h3><p>{t("Pick how many months you want to repay over. You sign, and the dollars arrive in your wallet at once, ready to send or to pay with.")}</p></li>
                <li><span className="lp-num">3</span><h3>{t("Repay")}</h3><p>{t("Pay month by month, or earlier at no cost. When the loan is paid, your gold comes back to your wallet.")}</p></li>
              </ol>
              <div className="lp-spend">
                <figure className="lp-shot inf">
                  <img src={`${PHOTOS}/persona-celular-ventana.jpg`} alt={t("A man checks his phone by a window at sunset.")} width={720} height={900} loading="lazy" />
                  <figcaption className="lp-gap"><h3>{t("Send or pay in dollars")}</h3></figcaption>
                </figure>
                <p>{t("Open the app, see your dollars, and send them or pay with them. Nothing to install but the wallet.")}</p>
                <div className="lp-row">
                  <Link className="lp-cta" href="/app/user">{t("Open my line")} <span aria-hidden="true">→</span></Link>
                  <Link className="lp-cta line" href="/app/demo">{t("Try it without a wallet")} <span aria-hidden="true">→</span></Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-dark" aria-labelledby="lp-chain">
          <div className="lp-in">
            <span className="lp-eyebrow">{t("Transparency")}</span>
            <h2 id="lp-chain">{t("Every step is public")}</h2>
            <p className="lp-lead">{t("Rates, risk settings, prices, deposits, payments, repayments and liquidations are transactions anyone can read. A rate or risk change is announced first and waits before it applies.")}</p>
            <ul className="lp-facts">
              <li>{t("Your wallet is your identity.")}</li>
              <li>{t("The chain is the record.")}</li>
              <li>{t("The price comes from a public feed, read with its age.")}</li>
            </ul>
          </div>
        </section>

        <section aria-labelledby="lp-sides">
          <div className="lp-in">
            <div className="lp-head split">
              <span className="lp-eyebrow">{t("Who uses it")}</span>
              <h2 id="lp-sides">{t("Two sides of one market")}</h2>
              <p className="lp-lead">{t("Spend in dollars backed by your savings, or provide the dollars the lines lend.")}</p>
              <img className="lp-photo" src={`${PHOTOS}/acuerdo-en-mesa.jpg`} alt={t("Two people go over a document at a table at sunset.")} width={1200} height={800} loading="lazy" />
            </div>
            <div className="lp-sides">
              <article className="accent">
                <Pill photo="persona-celular-ventana.jpg">{t("Borrowers")}</Pill>
                <h3>{t("Keep your savings.")}</h3>
                <p>{t("Latin Americans working in Australia who send money home every month. They keep their savings invested and skip the cost of every transfer.")}</p>
                <OpenApp look="ink" />
              </article>
              <article>
                <Pill photo="perfil-luz-naranja.jpg">{t("Lenders")}</Pill>
                <h3>{t("Earn the interest.")}</h3>
                <p>{t("People who hold digital dollars deposit them into a market's pool and earn the interest the lines pay. Withdraw whenever the pool has cash.")}</p>
                <Link href="/app/provider" className="lp-cta line">{t("Lend dollars")} <span aria-hidden="true">→</span></Link>
              </article>
            </div>
            <div className="lp-also">
              <article>
                <Pill photo="tokenizadora-tablet.jpg">{t("Issuer")}</Pill>
                <h3>{t("Tokenizes the asset.")}</h3>
                <p>{t("Issues the gold token, keeps the list of verified holders on the chain and sees how its token is used across markets.")}</p>
              </article>
              <article>
                <span className="lp-pill">
                  <img className="sym" src="/brand/logo/lintel-simbolo-naranja.svg" alt="" width={40} height={40} loading="lazy" />
                  Lintel
                </span>
                <h3>{t("Runs the markets.")}</h3>
                <p>{t("Opens one market per asset and sets its rate and risk rules, each change announced before it applies.")}</p>
              </article>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-in">
          <span className="lp-brand"><Logo /></span>
          <span>{t("Cardano preprod · built with cardano-init and ContractsLibrary")}</span>
          <Link href="/app/judges">{t("For judges")}</Link>
          <Link href="/app/demo">{t("Try without a wallet")}</Link>
          <a href={REPO}>GitHub</a>
        </div>
      </footer>
    </div>
  );
}
