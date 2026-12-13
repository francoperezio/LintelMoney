// Pictures for the judges page: lines that draw in, thresholds in ok/bad, a caption under each. Every picture is
// drawn twice: 260 wide for the phone frame (labels stay at 12px, nothing scrolls sideways) and 640 wide from 900px. The numbers are Rosa's line in spec/card.md ("Demo values"), computed
// with the protocol's own formulas (off-chain/src/quote.ts), not typed in.

import type { ReactNode } from "react";

import { t } from "../../../lib/i18n";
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
      label={t("Providers deposit into the pool UTxO at the market script. The line UTxO, also at the market script, holds the debt and the due date in its datum. The vault UTxO at the CIP-113 address holds the collateral, owned by the market. A payment spends the pool and the line and reads the settings and the oracle feed; it never touches the vault.")}
      narrow={[312, <>
        <g className="lit">
          <rect className="box" x={1} y={4} width={123} height={48} rx={8} />
          <text x={62} y={24} textAnchor="middle" className="strong">{t("Pool UTxO")}</text>
          <text x={62} y={42} textAnchor="middle">{t("USDrf, index")}</text>
        </g>
        <g className="lit" style={{ animationDelay: "120ms" }}>
          <rect className="box" x={136} y={4} width={123} height={48} rx={8} />
          <text x={198} y={24} textAnchor="middle" className="strong">{t("Line UTxO")}</text>
          <text x={198} y={42} textAnchor="middle">{t("debt, due date")}</text>
        </g>
        <rect className="box lit-box" x={40} y={96} width={180} height={32} rx={16} />
        <text x={130} y={117} textAnchor="middle" className="strong">{t("Spend · the owner signs")}</text>
        <path className="flow" pathLength={1} d="M100 96C100 74 62 74 62 52" />
        <path className="flow" pathLength={1} d="M160 96C160 74 198 74 198 52" />
        <path className="flow back" pathLength={1} d="M100 128C100 150 62 150 62 172" />
        <path className="flow back" pathLength={1} d="M160 128C160 150 198 150 198 172" />
        <text x={130} y={156} textAnchor="middle">{t("reads")}</text>
        <rect className="box" x={1} y={172} width={123} height={32} rx={8} />
        <text x={62} y={193} textAnchor="middle">Settings</text>
        <rect className="box" x={136} y={172} width={123} height={32} rx={8} />
        <text x={198} y={193} textAnchor="middle">{t("Oracle feed")}</text>
        <g style={{ animationDelay: "240ms" }}>
          <rect className="box" x={1} y={232} width={258} height={48} rx={8} />
          <text x={130} y={252} textAnchor="middle" className="strong">{t("Vault UTxO")}</text>
          <text x={130} y={270} textAnchor="middle">{t("CIP-113 address · lXAU · same line id")}</text>
        </g>
        <text x={130} y={302} textAnchor="middle" className="mark">{t("a payment never touches the vault")}</text>
      </>]}
      wide={[250, <>
        <g className="lit">
          <rect className="box" x={20} y={14} width={180} height={52} rx={8} />
          <text x={110} y={36} textAnchor="middle" className="strong">{t("Pool UTxO")}</text>
          <text x={110} y={54} textAnchor="middle">{t("market script · USDrf, index")}</text>
        </g>
        <g className="lit" style={{ animationDelay: "120ms" }}>
          <rect className="box" x={230} y={14} width={180} height={52} rx={8} />
          <text x={320} y={36} textAnchor="middle" className="strong">{t("Line UTxO")}</text>
          <text x={320} y={54} textAnchor="middle">{t("market script · debt, due date")}</text>
        </g>
        <g style={{ animationDelay: "240ms" }}>
          <rect className="box" x={440} y={14} width={180} height={52} rx={8} />
          <text x={530} y={36} textAnchor="middle" className="strong">{t("Vault UTxO")}</text>
          <text x={530} y={54} textAnchor="middle">{t("CIP-113 address · lXAU")}</text>
        </g>
        <path pathLength={1} d="M410 40H440" />
        <text x={425} y={84} textAnchor="middle">{t("same line id")}</text>

        <rect className="box" x={20} y={106} width={180} height={34} rx={8} />
        <text x={110} y={128} textAnchor="middle">Settings · ContractsLibrary</text>
        <rect className="box" x={440} y={106} width={180} height={34} rx={8} />
        <text x={530} y={128} textAnchor="middle">{t("Oracle feed · price, age")}</text>

        <rect className="box lit-box" x={230} y={176} width={180} height={34} rx={17} />
        <text x={320} y={198} textAnchor="middle" className="strong">{t("Spend · the owner signs")}</text>
        <path className="flow" pathLength={1} d="M290 176C290 120 110 120 110 66" />
        <path className="flow" pathLength={1} d="M320 176V66" />
        <path className="flow back" pathLength={1} d="M230 193H200V140" />
        <path className="flow back" pathLength={1} d="M410 193H440V140" />
        <text x={320} y={232} textAnchor="middle" className="mark">{t("reads settings and price · never touches the vault")}</text>
      </>]}
    >
      {t("A payment spends two plain UTxOs. The four actions that move collateral (open, add, withdraw, liquidate) are the only ones that pay for the CIP-113 transfer.")}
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
      label={t("1,000 owed on 1 lXAU. Below {stop} (a {stopPct} fall) spending stops. Below {liq} (a {liqPct} fall) the issuer may buy it back. At 1,240 the issuer pays {toPool} to the pool and a {fee} fee, and Rosa keeps {kept} lXAU.", { stop: n(stop), stopPct: pct(ROSA.stopPrice), liq: n(liq), liqPct: pct(ROSA.liquidationPrice), toPool: n(usd(toPool)), fee: n(usd(fee)), kept })}
      narrow={[sold ? 290 : 254, <>
        <rect className="zone grace" x={mL} y={my(stop)} width={N - mL} height={my(liq) - my(stop)} />
        <rect className="zone bad" x={mL} y={my(liq)} width={N - mL} height={mB - my(liq)} />
        <g className="threshold warn"><path pathLength={1} d={`M${mL} ${my(stop)}H${N}`} /><text x={N} y={my(stop) - 6} textAnchor="end">−{pct(ROSA.stopPrice)} · {t("spending stops")}</text></g>
        <g className="threshold bad"><path pathLength={1} d={`M${mL} ${my(liq)}H${N}`} /><text x={N} y={my(liq) - 6} textAnchor="end">−{pct(ROSA.liquidationPrice)} · {t("liquidation")}</text></g>
        {[2_000, stop, liq].map((p) => <text key={p} x={mL - 8} y={my(p) + 4} textAnchor="end">{n(p)}</text>)}
        <path className="price" pathLength={1} d={`M${mL} ${my(2_000)}H68L84 ${my(1_700)}L102 ${my(1_400)}`} />
        <path className="price alt" pathLength={1} d={`M102 ${my(1_400)}L116 ${my(1_240)}`} />
        <circle className="dot" cx={102} cy={my(1_400)} r={4} />
        <circle className="dot" cx={5} cy={mB + 20} r={4} /><text x={16} y={mB + 24}>{t("At 1,400: nothing sold")}</text>
        {sold && <>
          <circle className="dot bad" cx={116} cy={my(1_240)} r={4} />
          <circle className="dot bad" cx={5} cy={mB + 40} r={4} />
          <text x={16} y={mB + 44} className="bad-text">{t("At 1,240: the pool gets {x},", { x: n(usd(toPool)) })}</text>
          <text x={16} y={mB + 62} className="bad-text">{t("Rosa keeps {kept} lXAU", { kept })}</text>
        </>}
      </>]}
      wide={[226, <>
        <rect className="zone grace" x={L} y={y(stop)} width={R - L} height={y(liq) - y(stop)} />
        <rect className="zone bad" x={L} y={y(liq)} width={R - L} height={B - y(liq)} />
        <g className="threshold warn"><path pathLength={1} d={`M${L} ${y(stop)}H${R}`} /><text x={R} y={y(stop) - 6} textAnchor="end">{n(stop)} · −{pct(ROSA.stopPrice)} · {t("spending stops, Rosa is told")}</text></g>
        <g className="threshold bad"><path pathLength={1} d={`M${L} ${y(liq)}H${R}`} /><text x={R} y={y(liq) - 6} textAnchor="end">{n(liq)} · −{pct(ROSA.liquidationPrice)} · {t("liquidation")}</text></g>
        {[2_000, 1_600, 1_200].map((p) => <text key={p} x={L - 10} y={y(p) + 4} textAnchor="end">{n(p)}</text>)}
        <path className="price" pathLength={1} d={`M${L} ${y(2_000)}H140L200 ${y(1_700)}L260 ${y(1_400)}`} />
        <path className="price alt" pathLength={1} d={`M260 ${y(1_400)}L300 ${y(1_240)}`} />
        <circle className="dot" cx={260} cy={y(1_400)} r={5} /><text x={L + 8} y={y(1_400) + 18}>{t("at 1,400: nothing sold")}</text>
        {sold && <><circle className="dot bad" cx={300} cy={y(1_240)} r={5} /><text x={312} y={y(1_240) + 18} className="bad-text">{t("at 1,240: pool {x}, Rosa keeps {kept} lXAU", { x: n(usd(toPool)), kept })}</text></>}
      </>]}
    >
      {t("Between the two lines Rosa can repay or add collateral. Past the second, only the issuer may buy the gold back: it pays the debt to the pool plus Lintel's 1% fee, takes gold worth the debt plus its 5% discount and the fee, and the rest stays with Rosa.")}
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
      label={t("Spending 1,000 from the line for 30 days costs {interest} of interest: {providers} to providers and {reserve} to the reserve.", { interest: n(interest), providers: n(toProviders), reserve: n(reserve) })}
      narrow={[104, <>
        <text x={0} y={14}>{t("1,000 on the line, 30 days:")} <tspan className="strong">{n(interest)}</tspan></text>
        {bars(0, 26, N, 24)}
        <rect className="bar interest" x={0} y={64} width={10} height={10} rx={2} /><text x={16} y={74}>{t("{x} to providers", { x: n(toProviders) })}</text>
        <rect className="bar fee" x={0} y={84} width={10} height={10} rx={2} /><text x={16} y={94}>{t("{x} to Lintel's reserve", { x: n(reserve) })}</text>
      </>]}
      wide={[80, <>
        <text x={20} y={16}>{t("1,000 on the line, 30 days:")} <tspan className="strong">{n(interest)}</tspan> {t("of interest")}</text>
        {bars(20, 28, 600, 26)}
        <text x={20} y={72}>{t("{x} to providers", { x: n(toProviders) })}</text>
        <text x={620} y={72} textAnchor="end">{t("{x} to Lintel's reserve", { x: n(reserve) })}</text>
      </>]}
    >
      {t("The reserve is Lintel's revenue:")} <code>fee_bps</code> {t("(10%) of every line's interest. It also absorbs bad debt first.")}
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
      label={t("A price is accepted for one hour. After that payments, collateral withdrawals and liquidations stop; repayments, adding collateral and closing continue.")}
      narrow={[112, <>
        {bars(0, N)}
        <text x={0} y={12}>{t("price published")}</text>
        <text x={mh} y={12}>{t("1 hour")}</text>
        <text x={0} y={52} className="strong">{t("Everything works")}</text>
        <text x={mh} y={52} className="strong">{t("Stale")}</text>
        <text x={0} y={72}>{t("A new price restarts the clock.")}</text>
        <text x={0} y={90}>{t("Stale: spends, withdrawals and")}</text>
        <text x={0} y={106}>{t("liquidations wait for a new price.")}</text>
      </>]}
      wide={[86, <>
        {bars(20, 600)}
        <text x={20} y={12}>{t("the feed publishes a price")}</text>
        <text x={h} y={12}>{t("1 hour")}</text>
        <text x={20} y={52} className="strong">{t("Everything works")}</text>
        <text x={h} y={52} className="strong">{t("Stale")}</text>
        <text x={h} y={70}>{t("no spends, withdrawals or liquidations")}</text>
        <text x={20} y={70}>{t("a new price restarts the clock")}</text>
      </>]}
    />
  );
}
