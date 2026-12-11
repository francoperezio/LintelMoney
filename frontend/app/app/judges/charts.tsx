// Pictures for the judges page, in the style of veredicto's rule pictures: lines that draw in, thresholds
// in ok/bad, a caption under each. Every number is the worked example of spec/lending.md; change both together.

const W = 640;
const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Three lenders, three separate pools; the borrower draws from one and repays only that lender. */
export function PoolsViz() {
  const pools = [
    { x: 110, name: "Lender A", terms: "12% · up to 365 days", fill: .66, on: true },
    { x: 320, name: "Lender B", terms: "9% · up to 90 days", fill: .9, on: false },
    { x: 530, name: "Lender C", terms: "15% · up to 180 days", fill: .4, on: false },
  ];
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 214`} role="img" aria-label="Three lenders, each with a pool of their own. The borrower draws from lender A's pool and repays only lender A.">
        {pools.map((p, i) => (
          <g key={p.name} className={p.on ? "lit" : ""} style={{ animationDelay: `${i * 120}ms` }}>
            <rect className="box" x={p.x - 85} y={8} width={170} height={44} rx={8} />
            <text x={p.x} y={27} textAnchor="middle" className="strong">{p.name}</text>
            <text x={p.x} y={43} textAnchor="middle">{p.terms}</text>
            <path className="link" pathLength={1} d={`M${p.x} 52V74`} />
            <rect className="tank" x={p.x - 55} y={74} width={110} height={56} rx={6} />
            <rect className="level" x={p.x - 55} y={74 + 56 * (1 - p.fill)} width={110} height={56 * p.fill} rx={6} />
          </g>
        ))}
        <path className="flow" pathLength={1} d="M110 130V176" />
        <path className="flow back" pathLength={1} d="M150 186C230 186 230 30 196 30" />
        <rect className="box lit-box" x={40} y={176} width={140} height={30} rx={15} />
        <text x={110} y={195} textAnchor="middle" className="strong">Borrower</text>
        <text x={192} y={195} className="mark">repays lender A only</text>
      </svg>
      <figcaption>Each lender sets their own rate and term. A loss in one pool never touches another.</figcaption>
    </figure>
  );
}

/** The example loan against its collateral and the 70% limit. */
export function LoanViz() {
  const x0 = 20, span = 600, s = (v: number) => x0 + (v / 100_000) * span;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 132`} role="img" aria-label="100,000 of collateral. A loan of 66,000 plus 3,905.75 of interest sits under the 70,000 limit.">
        <text x={x0} y={16}>Collateral: 100,000 apartment tokens × 1.00 = <tspan className="strong">100,000</tspan></text>
        <rect className="tank" x={x0} y={30} width={span} height={40} rx={6} />
        <rect className="bar ink" x={x0} y={30} width={s(66_000) - x0} height={40} rx={6} />
        <rect className="bar accent" x={s(66_000)} y={30} width={s(69_905.75) - s(66_000)} height={40} style={{ animationDelay: "300ms" }} />
        <g className="limit"><path pathLength={1} d={`M${s(70_000)} 22V80`} /><text x={s(70_000) + 6} y={92}>70% limit · 70,000</text></g>
        <text x={x0} y={92}>Borrowed <tspan className="strong">66,000</tspan> for 180 days</text>
        <text x={x0} y={110}>+ interest at 12% a year, fixed up front: <tspan className="accent">3,905.75</tspan></text>
        <text x={s(100_000)} y={110} textAnchor="end">30,000 of cushion</text>
      </svg>
      <figcaption>Debt 69,905.75, under the limit. The lender&apos;s pool keeps the other 34,000.</figcaption>
    </figure>
  );
}

/** The price falls: margin call, 72 hours of grace, liquidation; and where the lender starts to lose. */
export function DropViz() {
  const T = 24, B = 196, L = 56, R = 600, top = 1.05, bottom = .5;
  const y = (p: number) => T + ((top - p) / (top - bottom)) * (B - T);
  const cover = 69_905.75 / 90_000; // the sale (90% of the price) still pays the whole debt above this
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 226`} role="img" aria-label="The price falls from 1.00 to 0.90. The loan is called, the borrower has 72 hours, then it is liquidated and everyone is paid. If the price falls to 0.60 instead, the lender loses 12,000.">
        <rect className="zone bad" x={L} y={y(cover)} width={R - L} height={B - y(cover)} />
        <rect className="zone grace" x={260} y={T} width={170} height={B - T} />
        <text x={345} y={T + 14} textAnchor="middle" className="strong">72 h to cure</text>
        <g className="threshold ok"><path pathLength={1} d={`M${L} ${y(cover)}H${R}`} /><text x={R} y={y(cover) - 6} textAnchor="end">0.78 · a sale still pays the whole debt</text></g>
        <text x={R} y={B - 8} textAnchor="end" className="bad-text">below: the lender takes the shortfall</text>
        {[1, .9, .6].map((p) => <text key={p} x={L - 10} y={y(p) + 4} textAnchor="end">{p.toFixed(2)}</text>)}
        <path className="price" pathLength={1} d={`M${L} ${y(1)}H200L250 ${y(.9)}H430`} />
        <path className="price alt" pathLength={1} d={`M250 ${y(.9)}L320 ${y(.74)}L430 ${y(.6)}`} />
        <circle className="dot" cx={250} cy={y(.9)} r={4} /><text x={242} y={y(.9) + 16} textAnchor="end">margin call</text>
        <circle className="dot ok" cx={430} cy={y(.9)} r={5} /><text x={440} y={y(.9) + 4} className="ok-text">liquidated at 0.90: all paid</text>
        <circle className="dot bad" cx={430} cy={y(.6)} r={5} /><text x={440} y={y(.6) + 4} className="bad-text">at 0.60: lender loses 12,000</text>
      </svg>
      <figcaption>The buyer pays 10% under the issuer&apos;s price. At the 70% limit that covers a fall of up to 22.2%.</figcaption>
    </figure>
  );
}

type Part = { v: number; k: "principal" | "interest" | "fee" | "borrower" | "loss" };
const OUTCOMES: { label: string; total: string; parts: Part[] }[] = [
  { label: "Repaid in full", total: "collateral returns", parts: [{ v: 66_000, k: "principal" }, { v: 3_515.18, k: "interest" }, { v: 390.58, k: "fee" }] },
  { label: "Liquidated at 0.90", total: "sale 81,000", parts: [{ v: 66_000, k: "principal" }, { v: 3_515.18, k: "interest" }, { v: 390.58, k: "fee" }, { v: 11_094.25, k: "borrower" }] },
  { label: "Liquidated at 0.60", total: "sale 54,000", parts: [{ v: 54_000, k: "principal" }, { v: 12_000, k: "loss" }] },
];
const KEY: [Part["k"], string][] = [["principal", "lender: principal"], ["interest", "lender: interest"], ["fee", "protocol: 10% of interest"], ["borrower", "borrower: what is left"], ["loss", "lender's loss"]];

/** Who receives each dollar in the three endings of the example loan. */
export function MoneyViz() {
  const x0 = 140, span = 400, s = (v: number) => (v / 81_000) * span;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 196`} role="img" aria-label="Repaid: lender 69,515.18, protocol 390.58. Liquidated at 0.90: lender 69,515.18, protocol 390.58, borrower 11,094.25. Liquidated at 0.60: lender 54,000 and a loss of 12,000.">
        {OUTCOMES.map((o, r) => {
          let at = x0;
          const yy = 8 + r * 44;
          return (
            <g key={o.label}>
              <text x={0} y={yy + 18}>{o.label}</text>
              {o.parts.map((p, i) => { const x = at; at += s(p.v); return <rect key={i} className={`bar ${p.k}`} x={x} y={yy} width={s(p.v)} height={26} style={{ animationDelay: `${r * 200 + i * 120}ms` }}><title>{`${p.k}: ${n(p.v)}`}</title></rect>; })}
              <text x={at + 8} y={yy + 18}>{o.total}</text>
            </g>
          );
        })}
        {KEY.map(([k, label], i) => (
          <g key={k} transform={`translate(${(i % 3) * 210} ${150 + Math.floor(i / 3) * 22})`}>
            <rect className={`bar ${k}`} width={12} height={12} y={-10} /><text x={18} y={0}>{label}</text>
          </g>
        ))}
      </svg>
      <figcaption>The sale pays the lender first, principal then interest. The protocol never lends, so it never loses.</figcaption>
    </figure>
  );
}

/** The issuer's appraisal is good for 35 days; after that only payments and liquidations go on. */
export function PriceAgeViz() {
  const x0 = 20, span = 600, d = (days: number) => x0 + (days / 50) * span;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 86`} role="img" aria-label="The appraisal is valid for 35 days. After that new loans and margin calls stop; payments and liquidations continue.">
        <rect className="bar ok" x={x0} y={18} width={d(35) - x0} height={14} rx={3} />
        <rect className="bar stale" x={d(35)} y={18} width={d(50) - d(35)} height={14} rx={3} style={{ animationDelay: "250ms" }} />
        <text x={x0} y={12}>issuer publishes the appraisal</text>
        <text x={d(35)} y={12}>day 35</text>
        <text x={x0} y={52} className="strong">Everything works</text>
        <text x={d(35)} y={52} className="strong">Stale</text>
        <text x={d(35)} y={70}>no new loans or calls</text>
        <text x={x0} y={70}>a new appraisal restarts the clock</text>
      </svg>
    </figure>
  );
}
