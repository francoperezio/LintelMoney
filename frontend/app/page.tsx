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
          <span className="lp-brand">Stocky</span>
          <OpenApp />
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-in">
            <span className="lp-badge">Real-world asset lending · Cardano</span>
            <h1>Borrow dollars against your tokenized real estate. Keep the asset.</h1>
            <p className="lp-lead">
              Lock a tokenized real-world asset as collateral and receive a dollar stablecoin on Cardano. Repay and it is
              yours again. No sale, no buyer to find.
            </p>
            <div className="lp-row">
              <OpenApp look="big" />
              <a className="lp-ghost" href="#how">See how</a>
            </div>
          </div>
        </section>

        <dl className="lp-stats" aria-label="Example loan">
          <div><dt>Collateral locked <small>in apartment tokens</small></dt><dd>100,000</dd></div>
          <div><dt>You receive <small>dollars, 70% of the value</small></dt><dd>70,000</dd></div>
          <div><dt>You repay <small>at the end of the term</small></dt><dd>73,500</dd></div>
          <div><dt>You get back</dt><dd>Every token</dd></div>
        </dl>

        <section id="how" className="lp-how">
          <div className="lp-in">
            <div className="lp-panel">
              <span className="lp-eyebrow">How it works</span>
              <h2>Lock, borrow, repay.</h2>
              <p className="lp-lead">Your tokens are the collateral. They come back when the debt is paid.</p>
              <OpenApp />
            </div>
            <div className="lp-cards">
              <article><span className="lp-eyebrow">01</span><h3>Lock</h3><p>Connect Lace and lock your tokens in the market for that asset. They stay yours and cannot move while the loan is open.</p></article>
              <article><span className="lp-eyebrow">02</span><h3>Borrow</h3><p>Take a lender&apos;s offer and receive dollars for up to 70% of the collateral value. The debt and the due date are fixed at that moment.</p></article>
              <article><span className="lp-eyebrow">03</span><h3>Repay</h3><p>Pay the debt and the tokens return to your wallet. If the loan is not repaid, a verified buyer takes the collateral at a discount and the lender is paid.</p></article>
              <article><span className="lp-eyebrow">Agent</span><h3>Ask what your assets can do.</h3><p>See what you hold, ask about it, and act on it from one screen.</p><Link className="lp-more" href="/app">Open app →</Link></article>
            </div>
          </div>
        </section>

        <section className="lp-dark">
          <div className="lp-in">
            <span className="lp-eyebrow">Transparency</span>
            <h2>Every step is on-chain</h2>
            <p className="lp-lead">Market parameters, price changes, offers, loans, repayments and liquidations are transactions anyone can read. A price change is announced on-chain and waits before it applies.</p>
            <ul className="lp-facts">
              <li>Your wallet is your identity.</li>
              <li>The chain is the record.</li>
              <li>The appraisal behind each price is tied to it by its hash.</li>
            </ul>
          </div>
        </section>

        <section>
          <div className="lp-in lp-sides">
            <div>
              <h2>Two sides of one market</h2>
              <p className="lp-lead">Borrow against what you hold, or lend against what someone else holds.</p>
            </div>
            <article className="dark"><span className="lp-eyebrow">Borrowers</span><h3>Keep the asset.</h3><p>People and companies with tokenized real assets who need dollars for a while and would rather keep the asset and its future income.</p><OpenApp look="light" /></article>
            <article><span className="lp-eyebrow">Lenders</span><h3>Earn a fixed rate.</h3><p>Holders of dollar stablecoins who want a fixed rate backed by a real asset. Post an offer, cancel it whenever it is not taken.</p><OpenApp look="line" /></article>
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
