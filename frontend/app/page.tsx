import Link from "next/link";

import "./landing.css";

const REPO = "https://github.com/francoperezio/stocky";

function OpenApp({ big = false }: { big?: boolean }) {
  return (
    <Link href="/app" className={big ? "lp-cta big" : "lp-cta"}>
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
        <section className="lp-hero lp-dark">
          <div className="lp-in">
            <div>
              <span className="lp-eyebrow">Real-world asset lending · Cardano</span>
              <h1>Borrow dollars against your tokenized real estate. Keep the asset.</h1>
              <p className="lp-lead">
                Lock a tokenized real-world asset as collateral and receive a dollar stablecoin on Cardano. Repay and it is
                yours again. No sale, no buyer to find.
              </p>
              <div className="lp-row">
                <OpenApp big />
                <a className="lp-ghost" href="#how">See how</a>
              </div>
            </div>
            <dl className="lp-card" aria-label="Example loan">
              <div><dt>Collateral locked</dt><dd>100,000 <small>in apartment tokens</small></dd></div>
              <div><dt>You receive</dt><dd>70,000 <small>dollars, 70% of the value</small></dd></div>
              <div><dt>You repay</dt><dd>73,500 <small>at the end of the term</small></dd></div>
              <div><dt>You get back</dt><dd>Every token</dd></div>
            </dl>
          </div>
        </section>

        <section id="how">
          <div className="lp-in">
            <span className="lp-eyebrow">How it works</span>
            <h2>Lock, borrow, repay.</h2>
            <ol className="lp-steps">
              <li><strong>Lock</strong><p>Connect Lace and lock your tokens in the market for that asset. They stay yours and cannot move while the loan is open.</p></li>
              <li><strong>Borrow</strong><p>Take a lender&apos;s offer and receive dollars for up to 70% of the collateral value. The debt and the due date are fixed at that moment.</p></li>
              <li><strong>Repay</strong><p>Pay the debt and the tokens return to your wallet. If the loan is not repaid, a verified buyer takes the collateral at a discount and the lender is paid.</p></li>
            </ol>
          </div>
        </section>

        <section className="lp-flush">
          <div className="lp-in">
            <span className="lp-eyebrow">Who it is for</span>
            <h2>Two sides of one market</h2>
            <div className="lp-sides">
              <article><h3>Borrowers</h3><p>People and companies with tokenized real assets who need dollars for a while and would rather keep the asset and its future income.</p></article>
              <article><h3>Lenders</h3><p>Holders of dollar stablecoins who want a fixed rate backed by a real asset. Post an offer, cancel it whenever it is not taken.</p></article>
            </div>
          </div>
        </section>

        <section className="lp-dark">
          <div className="lp-in lp-split">
            <div>
              <span className="lp-eyebrow">Transparency</span>
              <h2>Every step is on-chain</h2>
              <p className="lp-lead">Market parameters, price changes, offers, loans, repayments and liquidations are transactions anyone can read. A price change is announced on-chain and waits before it applies.</p>
            </div>
            <ul className="lp-facts">
              <li>Your wallet is your identity.</li>
              <li>The chain is the record.</li>
              <li>The appraisal behind each price is tied to it by its hash.</li>
            </ul>
          </div>
        </section>

        <section className="lp-last">
          <div className="lp-in">
            <h2>Ask what your assets can do.</h2>
            <OpenApp big />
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
