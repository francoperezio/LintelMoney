// Pictures for the judges page: lines that draw in, thresholds in ok/bad, a caption under each. Every picture is
// drawn twice: 260 wide for the phone frame (labels stay at 12px, nothing scrolls sideways) and 640 wide from 900px. The numbers are Rosa's line in spec/card.md ("Demo values"), computed
// with the protocol's own formulas (off-chain/src/quote.ts), not typed in.

import type { ReactNode } from "react";

import {
  accrue, DAY_MS, liquidatable, plan, RAY, seize,
  type MarketSettings,
} from "../../../lib/quote";

const W = 640, N = 260;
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

/** The figure: the phone drawing (`lj-vm`), the desktop one (`lj-vd`) and the caption. judges.css shows one of the two. */
function Viz({ label, narrow, wide, children }: { label: string; narrow: [number, ReactNode]; wide: [number, ReactNode]; children?: ReactNode }) {
  return (
    <figure className="viz">
      <svg className="lj-vm" viewBox={`0 0 ${N} ${narrow[0]}`} role="img" aria-label={label}>{narrow[1]}</svg>
      <svg className="lj-vd" viewBox={`0 0 ${W} ${wide[0]}`} role="img" aria-label={label}>{wide[1]}</svg>
      {children && <figcaption>{children}</figcaption>}
    </figure>
  );
}

/** The UTxOs of one market and who touches them on a payment. */
export function ArchViz() {
  return (
    <Viz
      label="Providers deposit into the pool UTxO at the market script. The line UTxO, also at the market script, holds the debt and the due date in its datum. The vault UTxO at the CIP-113 address holds the collateral, owned by the market. A payment spends the pool and the line and reads the settings and the oracle feed; it never touches the vault."
      narrow={[312, <>
        <g className="lit">
          <rect className="box" x={1} y={4} width={123} height={48} rx={8} />
          <text x={62} y={24} textAnchor="middle" className="strong">Pool UTxO</text>
          <text x={62} y={42} textAnchor="middle">USDrf, index</text>
        </g>
        <g className="lit" style={{ animationDelay: "120ms" }}>
          <rect className="box" x={136} y={4} width={123} height={48} rx={8} />
          <text x={198} y={24} textAnchor="middle" className="strong">Line UTxO</text>
          <text x={198} y={42} textAnchor="middle">debt, due date</text>
        </g>
        <rect className="box lit-box" x={40} y={96} width={180} height={32} rx={16} />
        <text x={130} y={117} textAnchor="middle" className="strong">Spend · the owner signs</text>
        <path className="flow" pathLength={1} d="M100 96C100 74 62 74 62 52" />
        <path className="flow" pathLength={1} d="M160 96C160 74 198 74 198 52" />
        <path className="flow back" pathLength={1} d="M100 128C100 150 62 150 62 172" />
        <path className="flow back" pathLength={1} d="M160 128C160 150 198 150 198 172" />
        <text x={130} y={156} textAnchor="middle">reads</text>
        <rect className="box" x={1} y={172} width={123} height={32} rx={8} />
        <text x={62} y={193} textAnchor="middle">Settings</text>
        <rect className="box" x={136} y={172} width={123} height={32} rx={8} />
        <text x={198} y={193} textAnchor="middle">Oracle feed</text>
        <g style={{ animationDelay: "240ms" }}>
          <rect className="box" x={1} y={232} width={258} height={48} rx={8} />
          <text x={130} y={252} textAnchor="middle" className="strong">Vault UTxO</text>
          <text x={130} y={270} textAnchor="middle">CIP-113 address · lXAU · same line id</text>
        </g>
        <text x={130} y={302} textAnchor="middle" className="mark">a payment never touches the vault</text>
      </>]}
      wide={[250, <>
        <g className="lit">
          <rect className="box" x={20} y={14} width={180} height={52} rx={8} />
          <text x={110} y={36} textAnchor="middle" className="strong">Pool UTxO</text>
          <text x={110} y={54} textAnchor="middle">market script · USDrf, index</text>
        </g>
        <g className="lit" style={{ animationDelay: "120ms" }}>
          <rect className="box" x={230} y={14} width={180} height={52} rx={8} />
          <text x={320} y={36} textAnchor="middle" className="strong">Line UTxO</text>
          <text x={320} y={54} textAnchor="middle">market script · debt, due date</text>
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
        <text x={320} y={198} textAnchor="middle" className="strong">Spend · the owner signs</text>
        <path className="flow" pathLength={1} d="M290 176C290 120 110 120 110 66" />
        <path className="flow" pathLength={1} d="M320 176V66" />
        <path className="flow back" pathLength={1} d="M230 193H200V140" />
        <path className="flow back" pathLength={1} d="M410 193H440V140" />
        <text x={320} y={232} textAnchor="middle" className="mark">reads settings and price · never touches the vault</text>
      </>]}
    >
      A payment spends two plain UTxOs. The four actions that move collateral (open, add, withdraw, liquidate) are the only ones that pay for the CIP-113 transfer.
    </Viz>
  );
}

/** Rosa's plan: what she locks, the line, and the two thresholds on the collateral's value. */
export function PlanViz() {
  const value = usd(ROSA.qty * PRICE / S.oracleScale);
  const stopAt = value * Number(S.maxLtvBps) / 1e4, liqAt = value * Number(S.liquidationThresholdBps) / 1e4;
  const locked = <>Locked: {n(usd(ROSA.qty))} lXAU × 2,000 = <tspan className="strong">{n(value)}</tspan></>;
  const m = (v: number) => (v / value) * N, s = (v: number) => 20 + (v / value) * 600;
  return (
    <Viz
      label={`Rosa locks ${n(usd(ROSA.qty))} lXAU worth ${n(value)}. Her line of 1,000 sits under ${n(stopAt)}, where spending stops, and ${n(liqAt)}, where liquidation starts.`}
      narrow={[156, <>
        <text x={0} y={14}>{locked}</text>
        <rect className="tank" x={1} y={26} width={N - 2} height={36} rx={6} />
        <rect className="bar ink" x={1} y={26} width={m(usd(LINE))} height={36} rx={6} />
        <g className="limit warn"><path pathLength={1} d={`M${m(stopAt)} 20V70`} /><text x={m(stopAt) + 4} y={84} textAnchor="end">70% · spending stops</text></g>
        <g className="limit bad"><path pathLength={1} d={`M${m(liqAt)} 20V88`} /><text x={m(liqAt) + 4} y={102} textAnchor="end">80% · liquidation</text></g>
        <text x={0} y={126}>Line <tspan className="strong">1,000</tspan> at full use</text>
        <text x={0} y={144}><tspan className="strong">{n(usd(ROSA.costYear))}</tspan> a year at 8%, only on what is spent</text>
      </>]}
      wide={[132, <>
        <text x={20} y={16}>{locked}</text>
        <rect className="tank" x={20} y={30} width={600} height={40} rx={6} />
        <rect className="bar ink" x={20} y={30} width={s(usd(LINE)) - 20} height={40} rx={6} />
        <g className="limit warn"><path pathLength={1} d={`M${s(stopAt)} 22V80`} /><text x={s(stopAt) - 6} y={92} textAnchor="end">70% · spending stops</text></g>
        <g className="limit bad"><path pathLength={1} d={`M${s(liqAt)} 22V80`} /><text x={s(liqAt) + 6} y={92}>80% · liquidation</text></g>
        <text x={20} y={114}>Line <tspan className="strong">1,000</tspan> at full use · <tspan className="strong">{n(usd(ROSA.costYear))}</tspan> a year at 8% · debt only on what is spent</text>
      </>]}
    >
      The app answers the plan with <code>plan()</code>: the 50% target is the owner&apos;s safety margin; the chain enforces only 70% and 80%.
    </Viz>
  );
}

/** Gold falls with the line fully used: spending stops first, liquidation later, and Rosa keeps the rest. */
export function DropViz() {
  const top = 2_100, bottom = 1_100;
  const stop = usd(ROSA.stopPrice), liq = usd(ROSA.liquidationPrice);
  const at = 1_240n * USD;
  const { toPool, fee, taken } = seize(ROSA.qty, at, LINE, S);
  const kept = (Number(ROSA.qty - taken) / 1e6).toFixed(3);
  const sold = liquidatable(LINE, ROSA.qty, at, S);
  // Phone: the two thresholds are the axis ticks, and the two events sit under the plot as a legend.
  const mT = 14, mB = 214, mL = 58, my = (p: number) => mT + ((top - p) / (top - bottom)) * (mB - mT);
  const T = 24, B = 196, L = 64, R = 600, y = (p: number) => T + ((top - p) / (top - bottom)) * (B - T);
  return (
    <Viz
      label={`1,000 owed on 1 lXAU. Below ${n(stop)} (a ${pct(ROSA.stopPrice)} fall) spending stops. Below ${n(liq)} (a ${pct(ROSA.liquidationPrice)} fall) the issuer may buy it back. At 1,240 the issuer pays ${n(usd(toPool))} to the pool and a ${n(usd(fee))} fee, and Rosa keeps ${kept} lXAU.`}
      narrow={[sold ? 290 : 254, <>
        <rect className="zone grace" x={mL} y={my(stop)} width={N - mL} height={my(liq) - my(stop)} />
        <rect className="zone bad" x={mL} y={my(liq)} width={N - mL} height={mB - my(liq)} />
        <g className="threshold warn"><path pathLength={1} d={`M${mL} ${my(stop)}H${N}`} /><text x={N} y={my(stop) - 6} textAnchor="end">−{pct(ROSA.stopPrice)} · spending stops</text></g>
        <g className="threshold bad"><path pathLength={1} d={`M${mL} ${my(liq)}H${N}`} /><text x={N} y={my(liq) - 6} textAnchor="end">−{pct(ROSA.liquidationPrice)} · liquidation</text></g>
        {[2_000, stop, liq].map((p) => <text key={p} x={mL - 8} y={my(p) + 4} textAnchor="end">{n(p)}</text>)}
        <path className="price" pathLength={1} d={`M${mL} ${my(2_000)}H68L84 ${my(1_700)}L102 ${my(1_400)}`} />
        <path className="price alt" pathLength={1} d={`M102 ${my(1_400)}L116 ${my(1_240)}`} />
        <circle className="dot" cx={102} cy={my(1_400)} r={4} />
        <circle className="dot" cx={5} cy={mB + 20} r={4} /><text x={16} y={mB + 24}>At 1,400: nothing sold</text>
        {sold && <>
          <circle className="dot bad" cx={116} cy={my(1_240)} r={4} />
          <circle className="dot bad" cx={5} cy={mB + 40} r={4} />
          <text x={16} y={mB + 44} className="bad-text">At 1,240: the pool gets {n(usd(toPool))},</text>
          <text x={16} y={mB + 62} className="bad-text">Rosa keeps {kept} lXAU</text>
        </>}
      </>]}
      wide={[226, <>
        <rect className="zone grace" x={L} y={y(stop)} width={R - L} height={y(liq) - y(stop)} />
        <rect className="zone bad" x={L} y={y(liq)} width={R - L} height={B - y(liq)} />
        <g className="threshold warn"><path pathLength={1} d={`M${L} ${y(stop)}H${R}`} /><text x={R} y={y(stop) - 6} textAnchor="end">{n(stop)} · −{pct(ROSA.stopPrice)} · spending stops, Rosa is told</text></g>
        <g className="threshold bad"><path pathLength={1} d={`M${L} ${y(liq)}H${R}`} /><text x={R} y={y(liq) - 6} textAnchor="end">{n(liq)} · −{pct(ROSA.liquidationPrice)} · liquidation</text></g>
        {[2_000, 1_600, 1_200].map((p) => <text key={p} x={L - 10} y={y(p) + 4} textAnchor="end">{n(p)}</text>)}
        <path className="price" pathLength={1} d={`M${L} ${y(2_000)}H140L200 ${y(1_700)}L260 ${y(1_400)}`} />
        <path className="price alt" pathLength={1} d={`M260 ${y(1_400)}L300 ${y(1_240)}`} />
        <circle className="dot" cx={260} cy={y(1_400)} r={5} /><text x={L + 8} y={y(1_400) + 18}>at 1,400: nothing sold</text>
        {sold && <><circle className="dot bad" cx={300} cy={y(1_240)} r={5} /><text x={312} y={y(1_240) + 18} className="bad-text">at 1,240: pool {n(usd(toPool))}, Rosa keeps {kept} lXAU</text></>}
      </>]}
    >
      Between the two lines Rosa can repay or add collateral. Past the second, only the issuer may buy the gold back: it pays the debt to the pool plus Lintel&apos;s 1% fee, takes gold worth the debt plus its 5% discount and the fee, and the rest stays with Rosa.
    </Viz>
  );
}

/** Interest on 1,000 owed for 30 days, from `accrue`, and who earns it. */
function monthOfInterest() {
  const p = accrue({ totalShares: 0n, borrowedNorm: LINE, index: RAY, lastAccrual: 0n, reserve: 0n, rateBpsYear: S.rateBpsYear, feeBps: S.feeBps }, PERIOD);
  const interest = (LINE * p.index) / RAY - LINE;
  return { interest: usd(interest), reserve: usd(p.reserve) };
}

/** 1,000 spent from the line and repaid a month later: the interest, and who earns it. */
export function MoneyViz() {
  const { interest, reserve } = monthOfInterest();
  const toProviders = interest - reserve;
  const bars = (x0: number, yy: number, span: number, h: number) => <>
    <rect className="bar interest" x={x0} y={yy} width={span * toProviders / interest} height={h} />
    <rect className="bar fee" x={x0 + span * toProviders / interest} y={yy} width={span * reserve / interest} height={h} style={{ animationDelay: "200ms" }} />
  </>;
  return (
    <Viz
      label={`Spending 1,000 from the line for 30 days costs ${n(interest)} of interest: ${n(toProviders)} to providers and ${n(reserve)} to the reserve.`}
      narrow={[104, <>
        <text x={0} y={14}>1,000 on the line, 30 days: <tspan className="strong">{n(interest)}</tspan></text>
        {bars(0, 26, N, 24)}
        <rect className="bar interest" x={0} y={64} width={10} height={10} rx={2} /><text x={16} y={74}>{n(toProviders)} to providers</text>
        <rect className="bar fee" x={0} y={84} width={10} height={10} rx={2} /><text x={16} y={94}>{n(reserve)} to Lintel&apos;s reserve</text>
      </>]}
      wide={[80, <>
        <text x={20} y={16}>1,000 on the line, 30 days: <tspan className="strong">{n(interest)}</tspan> of interest</text>
        {bars(20, 28, 600, 26)}
        <text x={20} y={72}>{n(toProviders)} to providers</text>
        <text x={620} y={72} textAnchor="end">{n(reserve)} to Lintel&apos;s reserve</text>
      </>]}
    >
      The reserve is Lintel&apos;s revenue: <code>fee_bps</code> (10%) of every line&apos;s interest. It also absorbs bad debt first.
    </Viz>
  );
}

/** The feed price is good for an hour; after that only repayments, deposits and withdrawals go on. */
export function PriceAgeViz() {
  const bars = (x0: number, span: number) => <>
    <rect className="bar ok" x={x0} y={18} width={span * 2 / 3} height={14} rx={3} />
    <rect className="bar stale" x={x0 + span * 2 / 3} y={18} width={span / 3 - 1} height={14} rx={3} style={{ animationDelay: "250ms" }} />
  </>;
  const mh = N * 2 / 3, h = 20 + 400;
  return (
    <Viz
      label="A price is accepted for one hour. After that payments, collateral withdrawals and liquidations stop; repayments, adding collateral and closing continue."
      narrow={[112, <>
        {bars(0, N)}
        <text x={0} y={12}>price published</text>
        <text x={mh} y={12}>1 hour</text>
        <text x={0} y={52} className="strong">Everything works</text>
        <text x={mh} y={52} className="strong">Stale</text>
        <text x={0} y={72}>A new price restarts the clock.</text>
        <text x={0} y={90}>Stale: spends, withdrawals and</text>
        <text x={0} y={106}>liquidations wait for a new price.</text>
      </>]}
      wide={[86, <>
        {bars(20, 600)}
        <text x={20} y={12}>the feed publishes a price</text>
        <text x={h} y={12}>1 hour</text>
        <text x={20} y={52} className="strong">Everything works</text>
        <text x={h} y={52} className="strong">Stale</text>
        <text x={h} y={70}>no spends, withdrawals or liquidations</text>
        <text x={20} y={70}>a new price restarts the clock</text>
      </>]}
    />
  );
}
