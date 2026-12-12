import Link from "next/link";

import "./landing.css";

const REPO = "https://github.com/francoperezio/stocky";

function OpenApp({ look = "" }: { look?: string }) {
  return (
    <Link href="/app" className={`lp-cta ${look}`}>
      Open app <span aria-hidden="true">→</span>
    </Link>
  );
}

export default function Landing() {
  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-in">
          <span className="lp-brand">LintelMoney</span>
          <OpenApp />
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-in">
            <h1>Your savings back a dollar card for your family back home.</h1>
            <p className="lp-lead">
              Working in Australia? Lock part of your savings, held as tokenized gold, and give your family cards that spend in
              dollars. No remittance to send, a limit per card, and your savings stay yours.
            </p>
            <div className="lp-row">
              <OpenApp look="big" />
              <a className="lp-ghost" href="#how">See how</a>
            </div>
          </div>
        </section>

        <dl className="lp-stats" aria-label="Example line">
          <div><dt>Rosa locks <small>1 gold token at 2,000</small></dt><dd>2,000</dd></div>
          <div><dt>Her family line <small>dollars, three cards</small></dt><dd>1,000</dd></div>
          <div><dt>Her mother spends <small>at the pharmacy</small></dt><dd>35</dd></div>
          <div><dt>Gold can fall <small>before anything is sold</small></dt><dd>37.5%</dd></div>
        </dl>

        <section id="how" className="lp-how">
          <div className="lp-in">
            <div className="lp-panel">
              <span className="lp-eyebrow">How it works</span>
              <h2>Lock, give cards, repay.</h2>
              <p className="lp-lead">Your savings stay invested. You only owe what your family spends.</p>
              <OpenApp />
            </div>
            <div className="lp-cards">
              <article><span className="lp-eyebrow">01</span><h3>Lock</h3><p>Say how much your family may spend. The app tells you how much gold to lock, and at what price the cards would stop.</p></article>
              <article><span className="lp-eyebrow">02</span><h3>Give cards</h3><p>One card for your mother, one for your brother, one for your trip. Each with its own monthly limit, which you change or freeze any time.</p></article>
              <article><span className="lp-eyebrow">03</span><h3>Repay</h3><p>Every month you see what each card spent and repay from your salary. The line stays open and the gold stays yours.</p></article>
              <article><span className="lp-eyebrow">Family</span><h3>A card, no bank.</h3><p>Your family opens their card screen, sees what they can spend and pays. Nothing to install but the wallet.</p><Link className="lp-more" href="/app/card">Open my card →</Link></article>
            </div>
          </div>
        </section>

        <section className="lp-dark">
          <div className="lp-in">
            <span className="lp-eyebrow">Transparency</span>
            <h2>Every step is on-chain</h2>
            <p className="lp-lead">Rates, risk settings, prices, deposits, card payments, repayments and liquidations are transactions anyone can read. A rate or risk change is announced on-chain and waits before it applies.</p>
            <ul className="lp-facts">
              <li>Your wallet is your identity.</li>
              <li>The chain is the record.</li>
              <li>The price comes from an oracle feed, read with its age.</li>
            </ul>
          </div>
        </section>

        <section>
          <div className="lp-in lp-sides">
            <div>
              <h2>Two sides of one market</h2>
              <p className="lp-lead">Give your family a card backed by your savings, or provide the dollars the cards spend.</p>
            </div>
            <article className="dark"><span className="lp-eyebrow">Migrants</span><h3>Keep your savings.</h3><p>Latin Americans working in Australia who support a family at home and would rather not sell their savings or pay for every transfer.</p><OpenApp look="light" /></article>
            <article><span className="lp-eyebrow">Providers</span><h3>Earn the interest.</h3><p>Holders of dollar stablecoins who deposit into a market&apos;s pool and earn the interest the family lines pay. Withdraw whenever the pool has cash.</p><OpenApp look="line" /></article>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-in">
          <span>Cardano preprod · built with cardano-init and ContractsLibrary</span>
          <a href={REPO}>GitHub</a>
        </div>
      </footer>
    </div>
  );
}
