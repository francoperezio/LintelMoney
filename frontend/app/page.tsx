import Link from "next/link";

import "./landing.css";

const REPO = "https://github.com/francoperezio/stocky";

/** The lintel: one bronze bar over two posts. Same drawing as `Symbol` in app/app/shell.tsx (`.l-symbol`). */
function Mark() {
  return <span className="l-symbol" aria-hidden="true"><i /><i /><i /></span>;
}

function OpenApp({ look = "" }: { look?: string }) {
  return (
    <Link href="/app" className={`lp-cta ${look}`}>
      Open app <span aria-hidden="true">→</span>
    </Link>
  );
}

/** Rosa's demo line as the wallet shows it: the same numbers as the judges page. */
const ALLOWANCES: [string, number, number][] = [
  ["Mother", 35, 500],
  ["Brother", 190, 200],
  ["Rosa · trip", 0, 300],
];

function Phone() {
  return (
    <div className="lp-phone" role="img" aria-label="Rosa's line in the app: 775 USDrf available, with three allowances. Mother spent 35 of 500, Brother 190 of 200, and Rosa's trip 0 of 300.">
      <div className="lp-ph-hero">
        <span>Available on your line</span>
        <b>775 <small>USDrf</small></b>
        <span>1 lXAU locked · gold at 2,000</span>
      </div>
      <div className="lp-ph-sheet">
        <span className="lp-ph-h">Allowances this month</span>
        {ALLOWANCES.map(([name, spent, limit]) => (
          <div key={name} className="lp-ph-row">
            <div><b>{name}</b><span>{spent} of {limit}</span></div>
            <i><i style={{ width: `${(spent / limit) * 100}%` }} /></i>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-in">
          <Link href="/" className="lp-brand"><Mark /> Lintel</Link>
          <OpenApp look="sm" />
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-in lp-hero-in">
            <div className="lp-hero-copy">
              <span className="lp-eyebrow">On Cardano</span>
              <h1>Spend in dollars without selling your savings.</h1>
              <p className="lp-lead">
                Lock part of your savings, held as tokenized gold, and get a dollar line. Split it into allowances with a monthly
                limit each. Your savings stay yours.
              </p>
              <div className="lp-row">
                <OpenApp look="big" />
                <a className="lp-ghost" href="#how">See how</a>
              </div>
            </div>
            <Phone />
          </div>
        </section>

        <section aria-labelledby="lp-example">
          <div className="lp-in">
            <h2 id="lp-example" className="lp-sr">An example line</h2>
            <dl className="lp-stats">
              <div><dt>Rosa locks <small>1 gold token at 2,000</small></dt><dd>2,000</dd></div>
              <div><dt>Her line <small>dollars, three allowances</small></dt><dd>1,000</dd></div>
              <div><dt>Her mother spends <small>at the pharmacy</small></dt><dd>35</dd></div>
              <div><dt>Gold can fall <small>before anything is sold</small></dt><dd>37.5%</dd></div>
            </dl>
          </div>
        </section>

        <section id="how" className="lp-how" aria-labelledby="lp-how">
          <div className="lp-in">
            <div className="lp-head">
              <span className="lp-eyebrow">How it works</span>
              <h2 id="lp-how">Lock, give allowances, repay.</h2>
              <p className="lp-lead">Your savings stay invested. You only owe what is spent.</p>
            </div>
            <ol className="lp-steps">
              <li><span className="lp-num">1</span><h3>Lock</h3><p>Say how much you want to spend. The app tells you how much gold to lock, and at what price spending would stop.</p></li>
              <li><span className="lp-num">2</span><h3>Give allowances</h3><p>One allowance for your mother, one for your brother, one for your trip. Each with its own monthly limit, which you change or freeze any time.</p></li>
              <li><span className="lp-num">3</span><h3>Repay</h3><p>Every month you see what each allowance spent and repay from your salary. The line stays open and the gold stays yours.</p></li>
            </ol>
            <div className="lp-spend">
              <div>
                <h3>Spend from an allowance</h3>
                <p>Open the app, see what you can spend and pay. Nothing to install but the wallet.</p>
              </div>
              <Link className="lp-cta" href="/app/user">Open my allowance <span aria-hidden="true">→</span></Link>
              <Link className="lp-cta line" href="/app/demo">Try it without a wallet <span aria-hidden="true">→</span></Link>
            </div>
          </div>
        </section>

        <section className="lp-dark" aria-labelledby="lp-chain">
          <div className="lp-in">
            <span className="lp-eyebrow">Transparency</span>
            <h2 id="lp-chain">Every step is on-chain</h2>
            <p className="lp-lead">Rates, risk settings, prices, deposits, payments, repayments and liquidations are transactions anyone can read. A rate or risk change is announced on-chain and waits before it applies.</p>
            <ul className="lp-facts">
              <li>Your wallet is your identity.</li>
              <li>The chain is the record.</li>
              <li>The price comes from an oracle feed, read with its age.</li>
            </ul>
          </div>
        </section>

        <section aria-labelledby="lp-sides">
          <div className="lp-in">
            <div className="lp-head">
              <span className="lp-eyebrow">Who uses it</span>
              <h2 id="lp-sides">Two sides of one market</h2>
              <p className="lp-lead">Spend in dollars backed by your savings, or provide the dollars the allowances spend.</p>
            </div>
            <div className="lp-sides">
              <article className="green">
                <span className="lp-eyebrow">Borrowers</span>
                <h3>Keep your savings.</h3>
                <p>Latin Americans working in Australia who send money home every month. They keep their savings invested and skip the cost of every transfer.</p>
                <OpenApp look="light" />
              </article>
              <article>
                <span className="lp-eyebrow">Lenders</span>
                <h3>Earn the interest.</h3>
                <p>Holders of dollar stablecoins who deposit into a market&apos;s pool and earn the interest the lines pay. Withdraw whenever the pool has cash.</p>
                <Link href="/app/provider" className="lp-cta line">Lend dollars <span aria-hidden="true">→</span></Link>
              </article>
            </div>
            <div className="lp-also">
              <article>
                <span className="lp-eyebrow">Issuer</span>
                <h3>Tokenizes the asset.</h3>
                <p>Mints the gold token, keeps its KYC list on-chain and sees how its token is used across markets.</p>
              </article>
              <article>
                <span className="lp-eyebrow">Lintel</span>
                <h3>Runs the markets.</h3>
                <p>Opens one market per asset and sets its rate and risk rules, each change announced before it applies.</p>
              </article>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-in">
          <span className="lp-brand sm"><Mark /> Lintel</span>
          <span>Cardano preprod · built with cardano-init and ContractsLibrary</span>
          <Link href="/app/judges">For judges</Link>
          <Link href="/app/demo">Try without a wallet</Link>
          <a href={REPO}>GitHub</a>
        </div>
      </footer>
    </div>
  );
}
