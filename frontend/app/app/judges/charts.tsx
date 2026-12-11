// Pictures for the judges page, in the style of veredicto's rule pictures: lines that draw in, thresholds
// in ok/bad, a caption under each. Every number is the demo table of spec/lending.md; change both together.

const W = 640;
const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Many providers, one pool; borrowers draw from it and repay into it. */
export function PoolsViz() {
  const providers = [{ x: 110, name: "Provider A" }, { x: 320, name: "Provider B" }, { x: 530, name: "Provider C" }];
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 214`} role="img" aria-label="Three providers deposit USDrf into one pool and receive shares. A borrower draws from the pool and repays into it.">
        {providers.map((p, i) => (
          <g key={p.name} className="lit" style={{ animationDelay: `${i * 120}ms` }}>
            <rect className="box" x={p.x - 70} y={8} width={140} height={34} rx={8} />
            <text x={p.x} y={30} textAnchor="middle" className="strong">{p.name}</text>
            <path className="flow" pathLength={1} d={`M${p.x} 42C${p.x} 62 320 54 320 74`} />
          </g>
        ))}
        <rect className="tank" x={200} y={74} width={240} height={56} rx={6} />
        <rect className="level" x={200} y={74 + 56 * .4} width={240} height={56 * .6} rx={6} />
        <text x={320} y={106} textAnchor="middle" className="strong">one pool of USDrf · shares</text>
        <path className="flow" pathLength={1} d="M320 130V176" />
        <path className="flow back" pathLength={1} d="M380 186C470 186 470 110 440 104" />
        <rect className="box lit-box" x={250} y={176} width={140} height={30} rx={15} />
        <text x={320} y={195} textAnchor="middle" className="strong">Borrowers</text>
        <text x={470} y={160} className="mark">repay into the pool</text>
      </svg>
      <figcaption>Each deposit buys shares at the pool&apos;s share value; interest raises that value for every provider at once.</figcaption>
    </figure>
  );
}

/** The demo loan against its collateral, the 70% borrow limit and the 80% liquidation line. */
export function LoanViz() {
  const x0 = 20, span = 600, s = (v: number) => x0 + (v / 100_000) * span;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 132`} role="img" aria-label="100,000 of collateral. A loan of 60,000 sits under the 70,000 borrow limit; liquidation starts above 80,000.">
        <text x={x0} y={16}>Collateral: 50 tXAU × 2,000 = <tspan className="strong">100,000</tspan></text>
        <rect className="tank" x={x0} y={30} width={span} height={40} rx={6} />
        <rect className="bar ink" x={x0} y={30} width={s(60_000) - x0} height={40} rx={6} />
        <g className="limit"><path pathLength={1} d={`M${s(70_000)} 22V80`} /><text x={s(70_000) - 6} y={92} textAnchor="end">70% borrow limit</text></g>
        <g className="limit"><path pathLength={1} d={`M${s(80_000)} 22V80`} /><text x={s(80_000) + 6} y={92}>80% liquidation</text></g>
        <text x={x0} y={110}>Borrowed <tspan className="strong">60,000</tspan>, open-ended, at the market rate</text>
      </svg>
      <figcaption>The loan has no due date. The debt grows with the borrow index until it is repaid or liquidated.</figcaption>
    </figure>
  );
}

/** The borrow index: 8% for a year, then the operator moves the rate to 12%. */
export function RateViz() {
  const L = 56, R = 600, T = 16, B = 120, x = (yr: number) => L + (yr / 2) * (R - L), y = (i: number) => B - ((i - 1) / .25) * (B - T);
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 150`} role="img" aria-label="The index grows from 1.00 to 1.08 in a year at 8%, then to 1.2096 in the second year at 12%. A loan of 60,000 owes 64,800 after one year and 72,576 after two.">
        {[1, 1.08, 1.2096].map((i) => <text key={i} x={L - 8} y={y(i) + 4} textAnchor="end">{i.toFixed(i === 1.2096 ? 4 : 2)}</text>)}
        <path className="price" pathLength={1} d={`M${x(0)} ${y(1)}L${x(1)} ${y(1.08)}L${x(2)} ${y(1.2096)}`} />
        <circle className="dot" cx={x(1)} cy={y(1.08)} r={4} /><text x={x(1) + 8} y={y(1.08) + 16}>rate 8% → 12%</text>
        <text x={x(0)} y={B + 22}>day 0</text><text x={x(1)} y={B + 22} textAnchor="middle">1 year · debt 64,800</text><text x={x(2)} y={B + 22} textAnchor="end">2 years · 72,576</text>
      </svg>
      <figcaption>A rate change applies to every open loan from that moment; what accrued before stays.</figcaption>
    </figure>
  );
}

/** The price falls: past the line anyone may liquidate; below the cover point the reserve, then providers, take the shortfall. */
export function DropViz() {
  const T = 24, B = 196, L = 64, R = 600, top = 2_100, bottom = 1_100;
  const y = (p: number) => T + ((top - p) / (top - bottom)) * (B - T);
  const line = 1_620, cover = 64_800 / (50 * .95);
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 226`} role="img" aria-label="Debt 64,800 against 50 tXAU. Below 1,620 the loan can be liquidated. A sale still pays the whole debt down to 1,364. At 1,200 the pool is short 7,800.">
        <rect className="zone bad" x={L} y={y(cover)} width={R - L} height={B - y(cover)} />
        <g className="threshold"><path pathLength={1} d={`M${L} ${y(line)}H${R}`} /><text x={R} y={y(line) - 6} textAnchor="end">1,620 · liquidation line</text></g>
        <g className="threshold ok"><path pathLength={1} d={`M${L} ${y(cover)}H${R}`} /><text x={R} y={y(cover) - 6} textAnchor="end">1,364 · a sale still pays the whole debt</text></g>
        {[2_000, 1_600, 1_200].map((p) => <text key={p} x={L - 10} y={y(p) + 4} textAnchor="end">{n(p)}</text>)}
        <path className="price" pathLength={1} d={`M${L} ${y(2_000)}H220L300 ${y(1_600)}H430`} />
        <path className="price alt" pathLength={1} d={`M300 ${y(1_600)}L360 ${y(1_400)}L430 ${y(1_200)}`} />
        <circle className="dot ok" cx={430} cy={y(1_600)} r={5} /><text x={440} y={y(1_600) + 4} className="ok-text">at 1,600: all paid</text>
        <circle className="dot bad" cx={430} cy={y(1_200)} r={5} /><text x={440} y={y(1_200) + 4} className="bad-text">at 1,200: short 7,800</text>
      </svg>
      <figcaption>Any approved buyer pays 5% under the feed price for the whole collateral. No call, no grace period.</figcaption>
    </figure>
  );
}

type Part = { v: number; k: "principal" | "interest" | "fee" | "borrower" | "loss" };
const OUTCOMES: { label: string; total: string; parts: Part[] }[] = [
  { label: "Repaid", total: "collateral returns", parts: [{ v: 60_000, k: "principal" }, { v: 4_320, k: "interest" }, { v: 480, k: "fee" }] },
  { label: "Liquidated at 1,600", total: "sale 76,000", parts: [{ v: 60_000, k: "principal" }, { v: 4_320, k: "interest" }, { v: 480, k: "fee" }, { v: 11_200, k: "borrower" }] },
  { label: "Liquidated at 1,200", total: "sale 57,000", parts: [{ v: 57_000, k: "principal" }, { v: 7_320, k: "loss" }] },
];
const KEY: [Part["k"], string][] = [["principal", "pool: principal"], ["interest", "providers: interest"], ["fee", "reserve: 10% of interest"], ["borrower", "borrower: what is left"], ["loss", "providers' loss after the reserve"]];

/** Who receives each dollar of the demo loan a year later, in three endings. */
export function MoneyViz() {
  const x0 = 140, span = 400, s = (v: number) => (v / 76_000) * span;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 196`} role="img" aria-label="Repaid: 64,800 to the pool, 480 of it the reserve. Liquidated at 1,600: 64,800 to the pool and 11,200 to the borrower. Liquidated at 1,200: 57,000 to the pool; the reserve absorbs 480 of the 7,800 shortfall and providers 7,320.">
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
      <figcaption>The fee builds a reserve in the pool; a shortfall hits the reserve first, then the share value.</figcaption>
    </figure>
  );
}

/** The feed price is good for an hour; after that only repayments, deposits and withdrawals go on. */
export function PriceAgeViz() {
  const x0 = 20, span = 600, d = (min: number) => x0 + (min / 90) * span;
  return (
    <figure className="viz">
      <svg viewBox={`0 0 ${W} 86`} role="img" aria-label="A price is accepted for one hour. After that new loans, collateral withdrawals and liquidations stop; repayments, deposits and withdrawals continue.">
        <rect className="bar ok" x={x0} y={18} width={d(60) - x0} height={14} rx={3} />
        <rect className="bar stale" x={d(60)} y={18} width={d(90) - d(60)} height={14} rx={3} style={{ animationDelay: "250ms" }} />
        <text x={x0} y={12}>the feed publishes a price</text>
        <text x={d(60)} y={12}>1 hour</text>
        <text x={x0} y={52} className="strong">Everything works</text>
        <text x={d(60)} y={52} className="strong">Stale</text>
        <text x={d(60)} y={70}>no borrows or liquidations</text>
        <text x={x0} y={70}>a new price restarts the clock</text>
      </svg>
    </figure>
  );
}
