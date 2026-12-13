// Pictures for the judges page, in the style of veredicto's rule pictures: lines that draw in, thresholds
// in ok/bad, a caption under each. The numbers are Rosa's line in spec/card.md ("Demo values"), computed
// with the protocol's own formulas (off-chain/src/quote.ts), not typed in.

import {
  accrue, cardAvailable, DAY_MS, liquidatable, plan, RAY, seize,
  type Card, type MarketSettings,
} from "../../../lib/quote";

const W = 640;
const USD = 1_000_000n;
/** The demo settings of the market: 8% a year, 10% of interest to the reserve, 70% / 80%, 5% discount. */
const S: MarketSettings = {
  rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationBonusBps: 500n, liquidationFeeBps: 100n,
  oraclePolicy: "", oracleName: "", oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n, graceMs: 604_800_000n,
};
const PRICE = 2_000n * USD; // 2,000 USDrf per lXAU
const LINE = 1_000n * USD;
const PERIOD = 30n * DAY_MS;
const ROSA = plan(LINE, PRICE, S);

const usd = (v: bigint) => Number(v) / 1e6;
const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const pct = (p: bigint) => `${n(Math.round((1 - usd(p) / usd(PRICE)) * 1000) / 10)}%`;

/** The UTxOs of one market and who touches them on a payment. */
export function ArchViz() {
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 250`} role="img" aria-label="Providers deposit into the pool UTxO at the market script. The line UTxO, also at the market script, holds the allowances in its datum. The vault UTxO at the CIP-113 address holds the collateral, owned by the market. A payment spends the pool and the line and reads the settings and the oracle feed; it never touches the vault.">
        <g className="lit">
          <rect className="box" x={20} y={14} width={180} height={52} rx={8} />
          <text x={110} y={36} textAnchor="middle" className="strong">Pool UTxO</text>
          <text x={110} y={54} textAnchor="middle">market script · USDrf, index</text>
        </g>
        <g className="lit" style={{ animationDelay: "120ms" }}>
          <rect className="box" x={230} y={14} width={180} height={52} rx={8} />
          <text x={320} y={36} textAnchor="middle" className="strong">Line UTxO</text>
          <text x={320} y={54} textAnchor="middle">market script · datum: debt, allowances</text>
        </g>
        <g style={{ animationDelay: "240ms" }}>
          <rect className="box" x={440} y={14} width={180} height={52} rx={8} />
          <text x={530} y={36} textAnchor="middle" className="strong">Vault UTxO</text>
          <text x={530} y={54} textAnchor="middle">CIP-113 address · lXAU</text>
        </g>
        <path pathLength={1} d="M410 40H440" />
        <text x={425} y={84} textAnchor="middle">same line id</text>

        <rect className="box" x={20} y={106} width={180} height={34} rx={8} />
        <text x={110} y={128} textAnchor="middle">Settings · ContractsLibrary</text>
        <rect className="box" x={440} y={106} width={180} height={34} rx={8} />
        <text x={530} y={128} textAnchor="middle">Oracle feed · price, age</text>

        <rect className="box lit-box" x={230} y={176} width={180} height={34} rx={17} />
        <text x={320} y={198} textAnchor="middle" className="strong">Spend · signed by an allowance holder</text>
        <path className="flow" pathLength={1} d="M290 176C290 120 110 120 110 66" />
        <path className="flow" pathLength={1} d="M320 176V66" />
        <path className="flow back" pathLength={1} d="M230 193H200V140" />
        <path className="flow back" pathLength={1} d="M410 193H440V140" />
        <text x={320} y={232} textAnchor="middle" className="mark">reads settings and price · never touches the vault</text>
      </svg>
      <figcaption>A payment spends two plain UTxOs. The four actions that move collateral (open, add, withdraw, liquidate) are the only ones that pay for the CIP-113 transfer.</figcaption>
    </figure>
  );
}

/** Rosa's plan: what she locks, the line, and the two thresholds on the collateral's value. */
export function PlanViz() {
  const value = usd(ROSA.qty * PRICE / S.oracleScale);
  const x0 = 20, span = 600, s = (v: number) => x0 + (v / value) * span;
  const stopAt = value * Number(S.maxLtvBps) / 1e4, liqAt = value * Number(S.liquidationThresholdBps) / 1e4;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 132`} role="img" aria-label={`Rosa locks ${n(usd(ROSA.qty))} lXAU worth ${n(value)}. Her line of 1,000 sits under ${n(stopAt)}, where spending stops, and ${n(liqAt)}, where liquidation starts.`}>
        <text x={x0} y={16}>Locked: {n(usd(ROSA.qty))} lXAU × 2,000 = <tspan className="strong">{n(value)}</tspan></text>
        <rect className="tank" x={x0} y={30} width={span} height={40} rx={6} />
        <rect className="bar ink" x={x0} y={30} width={s(usd(LINE)) - x0} height={40} rx={6} />
        <g className="limit warn"><path pathLength={1} d={`M${s(stopAt)} 22V80`} /><text x={s(stopAt) - 6} y={92} textAnchor="end">70% · spending stops</text></g>
        <g className="limit bad"><path pathLength={1} d={`M${s(liqAt)} 22V80`} /><text x={s(liqAt) + 6} y={92}>80% · liquidation</text></g>
        <text x={x0} y={114}>Line <tspan className="strong">1,000</tspan> at full use · <tspan className="strong">{n(usd(ROSA.costYear))}</tspan> a year at 8% · debt only on what is spent</text>
      </svg>
      <figcaption>The app answers the plan with <code>plan()</code>: the 50% target is the owner&apos;s safety margin; the chain enforces only 70% and 80%.</figcaption>
    </figure>
  );
}

const CARDS: { name: string; card: Card }[] = [
  { name: "Mother", card: { limit: 500n * USD, spent: 35n * USD, periodStart: 0n, frozen: false } },
  { name: "Brother", card: { limit: 200n * USD, spent: 190n * USD, periodStart: 0n, frozen: false } },
  { name: "Rosa (Bali)", card: { limit: 300n * USD, spent: 0n, periodStart: 0n, frozen: false } },
];

/** What each allowance has spent this period and what it can still spend, from `cardAvailable`. */
export function CardsViz() {
  const debt = CARDS.reduce((a, c) => a + c.card.spent, 0n);
  const line = { debt, creditLimit: LINE, collateralQty: ROSA.qty };
  const x0 = 110, s = (v: bigint) => (usd(v) / 500) * 400;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 150`} role="img" aria-label={CARDS.map((c) => `${c.name}: spent ${n(usd(c.card.spent))} of ${n(usd(c.card.limit))}, ${n(usd(cardAvailable(c.card, PERIOD, 1n, line, PRICE, S, 100_000n * USD)))} left`).join(". ")}>
        {CARDS.map((c, r) => {
          const left = cardAvailable(c.card, PERIOD, 1n, line, PRICE, S, 100_000n * USD);
          const y = 8 + r * 40;
          return (
            <g key={c.name}>
              <text x={0} y={y + 17} className="strong">{c.name}</text>
              <rect className="tank" x={x0} y={y} width={s(c.card.limit)} height={24} rx={4} />
              <rect className="bar ink" x={x0} y={y} width={s(c.card.spent)} height={24} rx={4} style={{ animationDelay: `${r * 150}ms` }} />
              <text x={x0 + s(c.card.limit) + 8} y={y + 17}>{n(usd(c.card.spent))} of {n(usd(c.card.limit))} · <tspan className="strong">{n(usd(left))} left</tspan></text>
            </g>
          );
        })}
        <text x={0} y={140}>Line debt <tspan className="strong">{n(usd(debt))}</tspan> of 1,000. The brother&apos;s next 20 fails on-chain: 210 is over his 200.</text>
      </svg>
      <figcaption>Available is the least of the allowance&apos;s limit left, the line&apos;s credit left, the 70% limit left and the pool&apos;s cash. Each allowance resets 30 days after its period started.</figcaption>
    </figure>
  );
}

/** Gold falls with the line fully used: spending stops first, liquidation later, and Rosa keeps the rest. */
export function DropViz() {
  const T = 24, B = 196, L = 64, R = 600, top = 2_100, bottom = 1_100;
  const y = (p: number) => T + ((top - p) / (top - bottom)) * (B - T);
  const stop = usd(ROSA.stopPrice), liq = usd(ROSA.liquidationPrice);
  const at = 1_240n * USD;
  const { toPool, fee, taken } = seize(ROSA.qty, at, LINE, S);
  const kept = (Number(ROSA.qty - taken) / 1e6).toFixed(3);
  const sold = liquidatable(LINE, ROSA.qty, at, S);
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 226`} role="img" aria-label={`1,000 owed on 1 lXAU. Below ${n(stop)} (a ${pct(ROSA.stopPrice)} fall) spending stops. Below ${n(liq)} (a ${pct(ROSA.liquidationPrice)} fall) the issuer may buy it back. At 1,240 the issuer pays ${n(usd(toPool))} to the pool and a ${n(usd(fee))} fee, and Rosa keeps ${kept} lXAU.`}>
        <rect className="zone grace" x={L} y={y(stop)} width={R - L} height={y(liq) - y(stop)} />
        <rect className="zone bad" x={L} y={y(liq)} width={R - L} height={B - y(liq)} />
        <g className="threshold warn"><path pathLength={1} d={`M${L} ${y(stop)}H${R}`} /><text x={R} y={y(stop) - 6} textAnchor="end">{n(stop)} · −{pct(ROSA.stopPrice)} · spending stops, Rosa is told</text></g>
        <g className="threshold bad"><path pathLength={1} d={`M${L} ${y(liq)}H${R}`} /><text x={R} y={y(liq) - 6} textAnchor="end">{n(liq)} · −{pct(ROSA.liquidationPrice)} · liquidation</text></g>
        {[2_000, 1_600, 1_200].map((p) => <text key={p} x={L - 10} y={y(p) + 4} textAnchor="end">{n(p)}</text>)}
        <path className="price" pathLength={1} d={`M${L} ${y(2_000)}H200L280 ${y(1_700)}L360 ${y(1_400)}`} />
        <path className="price alt" pathLength={1} d={`M360 ${y(1_400)}L430 ${y(1_240)}`} />
        <circle className="dot" cx={360} cy={y(1_400)} r={5} /><text x={370} y={y(1_400) + 16}>at 1,400: nothing sold</text>
        {sold && <><circle className="dot bad" cx={430} cy={y(1_240)} r={5} /><text x={440} y={y(1_240) + 16} className="bad-text">at 1,240: pool {n(usd(toPool))}, Rosa keeps {kept} lXAU</text></>}
      </svg>
      <figcaption>Between the two lines Rosa can repay or add collateral. Past the second, any enabled holder buys the vault at 5% under the feed price; the debt goes to the pool and the rest to Rosa.</figcaption>
    </figure>
  );
}

/** Interest on 1,000 owed for 30 days, from `accrue`, and who earns it. */
function monthOfInterest() {
  const p = accrue({ totalShares: 0n, borrowedNorm: LINE, index: RAY, lastAccrual: 0n, reserve: 0n, rateBpsYear: S.rateBpsYear, feeBps: S.feeBps }, PERIOD);
  const interest = (LINE * p.index) / RAY - LINE;
  return { interest: usd(interest), reserve: usd(p.reserve) };
}

/** Sending 1,000 home vs spending 1,000 from the line and Rosa repaying a month later. */
export function MoneyViz() {
  const { interest, reserve } = monthOfInterest();
  const remit = 60; // ~6% of 1,000, the World Bank's average; to confirm
  const x0 = 170, s = (v: number) => (v / remit) * 360;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 120`} role="img" aria-label={`Sending 1,000 home costs about 60 at the World Bank average of about 6%, to confirm. Spending 1,000 from the line for 30 days costs ${n(interest)} of interest: ${n(interest - reserve)} to providers and ${n(reserve)} to the reserve.`}>
        <text x={0} y={22}>Remittance of 1,000</text>
        <rect className="bar loss" x={x0} y={6} width={s(remit)} height={26} />
        <text x={x0 + s(remit) + 8} y={24}>≈ {remit} (≈6%, to confirm)</text>
        <text x={0} y={66}>1,000 on the line, 30 days</text>
        <rect className="bar interest" x={x0} y={50} width={s(interest - reserve)} height={26} style={{ animationDelay: "200ms" }} />
        <rect className="bar fee" x={x0 + s(interest - reserve)} y={50} width={s(reserve)} height={26} style={{ animationDelay: "320ms" }} />
        <text x={x0 + s(interest) + 8} y={68}><tspan className="strong">{n(interest)}</tspan> interest · {n(interest - reserve)} providers · {n(reserve)} reserve</text>
        <text x={0} y={108}>Not counted yet: the payment partner&apos;s spread and the AUD on-ramp.</text>
      </svg>
      <figcaption>The reserve is our revenue today: <code>fee_bps</code> (10%) of every line&apos;s interest. It also absorbs bad debt first.</figcaption>
    </figure>
  );
}

/** The feed price is good for an hour; after that only repayments, deposits and withdrawals go on. */
export function PriceAgeViz() {
  const x0 = 20, span = 600, d = (min: number) => x0 + (min / 90) * span;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 86`} role="img" aria-label="A price is accepted for one hour. After that payments, collateral withdrawals and liquidations stop; repayments, allowance changes, adding collateral and closing continue.">
        <rect className="bar ok" x={x0} y={18} width={d(60) - x0} height={14} rx={3} />
        <rect className="bar stale" x={d(60)} y={18} width={d(90) - d(60)} height={14} rx={3} style={{ animationDelay: "250ms" }} />
        <text x={x0} y={12}>the feed publishes a price</text>
        <text x={d(60)} y={12}>1 hour</text>
        <text x={x0} y={52} className="strong">Everything works</text>
        <text x={d(60)} y={52} className="strong">Stale</text>
        <text x={d(60)} y={70}>no spends, withdrawals or liquidations</text>
        <text x={x0} y={70}>a new price restarts the clock</text>
      </svg>
    </figure>
  );
}
