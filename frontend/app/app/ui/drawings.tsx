// Technical drawings (prototype.md §9): pure SVG, plain numbers in, a `width` to fit. Dimension lines with end ticks, dashed guides, 12px mut labels.

import { t } from "../../../lib/i18n";

// Brand kit palette: orange for the loan and the highlight, the status colours for the states.
const C = { ink: "#1A1A1A", mut: "#6B6B6B", porton: "#AA450D", ok: "#2A7147", tinte: "#E6E6E6", bronce: "#8A5A00", warn: "#8A5A00", warnF: "#FFF0DD", bad: "#B42318", badF: "#F9E7E7", line: "#E6E6E6" };
const TONE = { ok: C.ok, warn: C.warn, bad: C.bad } as const;
const n = (x: number, digits = 0) => x.toLocaleString("en", { maximumFractionDigits: digits, minimumFractionDigits: digits });
const pct = (x: number) => `${n(x * 100, x * 100 % 1 ? 1 : 0)}%`;
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

/** Horizontal dimension line from x1 to x2 at y, with end ticks and an optional centered label above. */
function Dim({ x1, x2, y, label, color = C.mut, anchor = "middle" }: { x1: number; x2: number; y: number; label?: string; color?: string; anchor?: "start" | "middle" | "end" }) {
  const tx = anchor === "middle" ? (x1 + x2) / 2 : anchor === "start" ? x1 : x2;
  return (
    <g stroke={color} strokeWidth={1}>
      <line x1={x1} x2={x2} y1={y} y2={y} />
      <line x1={x1} x2={x1} y1={y - 4} y2={y + 4} />
      <line x1={x2} x2={x2} y1={y - 4} y2={y + 4} />
      {label && <text x={tx} y={y - 6} textAnchor={anchor} stroke="none" style={{ fill: color }}>{label}</text>}
    </g>
  );
}

const Guide = ({ x, y1, y2, color = C.mut }: { x: number; y1: number; y2: number; color?: string }) => <line x1={x} x2={x} y1={y1} y2={y2} stroke={color} strokeDasharray="3 3" />;

/** Collateral value as a dimension line over a band: ok up to `warnAt`, warning to `sellAt`, sell beyond; the loan is the dark fill. Ratios are 0–1. */
export function CollateralBand({ width, value, loan, warnAt, sellAt, currency = "USDrf" }: { width: number; value: number; loan: number; warnAt: number; sellAt: number; currency?: string }) {
  const p = 8, w = width - p * 2, ltv = value > 0 ? clamp(loan / value) : 0, X = (r: number) => p + r * w;
  return (
    <svg className="l-draw" width={width} height={124} viewBox={`0 0 ${width} 124`} role="img" aria-label={t("Collateral {currency} {value}; loan {ltv} of it; warning at {warn}, sell at {sell}", { currency, value: n(value, 2), ltv: pct(ltv), warn: pct(warnAt), sell: pct(sellAt) })}>
      <Dim x1={X(0)} x2={X(1)} y={20} label={t("Collateral {currency} {value}", { currency, value: n(value, 2) })} />
      <rect x={X(0)} y={36} width={X(warnAt) - X(0)} height={28} fill={C.tinte} rx={4} />
      <rect x={X(warnAt)} y={36} width={X(sellAt) - X(warnAt)} height={28} fill={C.warnF} />
      <rect x={X(sellAt)} y={36} width={X(1) - X(sellAt)} height={28} fill={C.badF} rx={4} />
      <rect x={X(0)} y={42} width={Math.max(0, X(ltv) - X(0))} height={16} fill={C.porton} rx={3} />
      <Guide x={X(warnAt)} y1={30} y2={84} color={C.warn} />
      <Guide x={X(sellAt)} y1={30} y2={104} color={C.bad} />
      <text x={X(warnAt) - 4} y={80} textAnchor="end" style={{ fill: C.warn }}>{t("Warning {pct}", { pct: pct(warnAt) })}</text>
      <text x={X(sellAt) + 4} y={100} textAnchor="start" style={{ fill: C.bad }}>{t("Sell {pct}", { pct: pct(sellAt) })}</text>
      <Dim x1={X(0)} x2={Math.max(X(0) + 1, X(ltv))} y={118} label={ltv > .18 ? t("Loan {pct}", { pct: pct(ltv) }) : undefined} color={C.porton} />
      {ltv <= .18 && <text x={X(ltv) + 6} y={122} style={{ fill: C.porton }}>{t("Loan {pct}", { pct: pct(ltv) })}</text>}
    </svg>
  );
}

/** Price axis: today's price against the warning and sell prices, with the drop to each as dimension lines. */
export function PriceAxis({ width, today, warn, sell, step, label, tone = "ok", currency = "USD" }: { width: number; today: number; warn: number; sell: number; step?: number; label: string; tone?: keyof typeof TONE; currency?: string }) {
  const p = 12, lo = Math.min(sell, warn, today) * 0.85, hi = Math.max(sell, warn, today) * 1.1, X = (v: number) => p + ((v - lo) / (hi - lo || 1)) * (width - p * 2);
  const raw = step ?? (hi - lo) / 5, mag = 10 ** Math.floor(Math.log10(raw || 1)), s = step ?? Math.ceil(raw / mag) * mag;
  const ticks: number[] = []; for (let v = Math.ceil(lo / s) * s; v <= hi; v += s) ticks.push(v);
  const drop = (v: number) => (v >= today ? t("already passed") : `−${pct(1 - v / today)}`);
  return (
    <svg className="l-draw" width={width} height={150} viewBox={`0 0 ${width} 150`} role="img" aria-label={t("{label}: today {currency} {today}, warning at {warn} ({warnDrop}), sell at {sell} ({sellDrop})", { label, currency, today: n(today, 2), warn: n(warn, 2), warnDrop: drop(warn), sell: n(sell, 2), sellDrop: drop(sell) })}>
      <text x={p} y={14}>{label}</text>
      <line x1={p} x2={width - p} y1={70} y2={70} stroke={C.ink} />
      {ticks.map((v) => <g key={v}><line x1={X(v)} x2={X(v)} y1={66} y2={74} stroke={C.mut} /><text x={X(v)} y={90} textAnchor="middle">{n(v)}</text></g>)}
      <Dim x1={X(warn)} x2={X(today)} y={36} label={t("Warning at {price}, {drop}", { price: n(warn, 2), drop: drop(warn) })} color={C.bronce} anchor={X(today) > width * .6 ? "end" : "start"} />
      <Dim x1={X(sell)} x2={X(today)} y={122} color={C.bad} />
      <text x={X(sell)} y={140} textAnchor={X(sell) < width * .4 ? "start" : "end"} style={{ fill: C.bad }}>{t("Sell at {price}, {drop}", { price: n(sell, 2), drop: drop(sell) })}</text>
      <Guide x={X(today)} y1={36} y2={122} />
      <circle cx={X(sell)} cy={70} r={5} fill={C.bad} />
      <circle cx={X(warn)} cy={70} r={5} fill={C.bronce} />
      <circle cx={X(today)} cy={70} r={7} fill={TONE[tone]} stroke="#fff" strokeWidth={2} />
      <text x={X(today)} y={56} textAnchor="middle" style={{ fill: TONE[tone], fontWeight: 700 }}>{t("Today {price}", { price: n(today, 2) })}</text>
    </svg>
  );
}

/** Part-of-whole bar: the total as a dimension line, the part filled dark with its own dimension line, the rest labeled. */
export function PartBar({ width, total, part, totalLabel, partLabel, restLabel }: { width: number; total: number; part: number; totalLabel: string; partLabel: string; restLabel: string }) {
  const p = 8, w = width - p * 2, r = total > 0 ? clamp(part / total) : 0, x = p + r * w;
  return (
    <svg className="l-draw" width={width} height={96} viewBox={`0 0 ${width} 96`} role="img" aria-label={`${totalLabel}; ${partLabel}; ${restLabel}`}>
      <Dim x1={p} x2={width - p} y={18} label={totalLabel} />
      <rect x={p} y={32} width={w} height={24} rx={4} fill={C.tinte} />
      {r > 0 && <rect x={p} y={32} width={x - p} height={24} rx={4} fill={C.porton} />}
      {r > 0 ? <Dim x1={p} x2={Math.max(p + 1, x)} y={78} label={partLabel} color={C.porton} anchor={r < .35 ? "start" : "middle"} /> : <text x={p} y={74} style={{ fill: C.porton }}>{partLabel}</text>}
      <text x={width - p} y={92} textAnchor="end">{restLabel}</text>
    </svg>
  );
}

/** Area/line series with 3 gridlines, start and end axis labels, and the last value labeled. */
export function Series({ width, values, axes, unit }: { width: number; values: number[]; axes: [string, string]; unit: string }) {
  const h = 160, top = 20, bot = 130, p = 8, lo = Math.min(...values, 0), hi = Math.max(...values, 1);
  const X = (i: number) => p + (values.length > 1 ? i / (values.length - 1) : 0.5) * (width - p * 2 - 40), Y = (v: number) => bot - ((v - lo) / (hi - lo || 1)) * (bot - top);
  const pts = values.map((v, i) => `${X(i)},${Y(v)}`).join(" "), last = values.at(-1) ?? 0;
  return (
    <svg className="l-draw" width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={t("Series from {from} to {to}: {values} {unit}", { from: axes[0], to: axes[1], values: values.map((v) => n(v, 2)).join(", "), unit })}>
      {[0, .5, 1].map((g) => <line key={g} x1={p} x2={width - p} y1={top + g * (bot - top)} y2={top + g * (bot - top)} stroke={C.line} strokeDasharray={g === 1 ? undefined : "3 3"} />)}
      {values.length > 0 && <polygon points={`${X(0)},${bot} ${pts} ${X(values.length - 1)},${bot}`} fill={C.tinte} />}
      <polyline points={pts} fill="none" stroke={C.porton} strokeWidth={2} />
      {values.length > 0 && <><circle cx={X(values.length - 1)} cy={Y(last)} r={4} fill={C.porton} /><text x={X(values.length - 1) + 8} y={Y(last) + 4} style={{ fill: C.porton, fontWeight: 700 }}>{n(last, 1)}{unit}</text></>}
      <text x={p} y={150}>{axes[0]}</text>
      <text x={width - p} y={150} textAnchor="end">{axes[1]}</text>
    </svg>
  );
}

/** Histogram: the first `highlight` bars dark with a dimension line under them carrying `title`. */
export function Bars({ width, values, labels, title, highlight = 0 }: { width: number; values: number[]; labels: string[]; title: string; highlight?: number }) {
  const h = 180, top = 20, bot = 120, p = 8, k = Math.max(values.length, 1), gap = 8, bw = (width - p * 2 - gap * (k - 1)) / k, hi = Math.max(...values, 1);
  const X = (i: number) => p + i * (bw + gap);
  return (
    <svg className="l-draw" width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={`${title}: ${values.map((v, i) => `${labels[i] ?? i} ${n(v, 2)}`).join(", ")}`}>
      {values.map((v, i) => {
        const y = bot - (v / hi) * (bot - top);
        return <g key={i}>
          <rect x={X(i)} y={y} width={bw} height={bot - y} rx={4} fill={i < highlight ? C.porton : C.tinte} />
          <text x={X(i) + bw / 2} y={y - 4} textAnchor="middle">{n(v)}</text>
          <text x={X(i) + bw / 2} y={bot + 16} textAnchor="middle">{labels[i]}</text>
        </g>;
      })}
      <line x1={p} x2={width - p} y1={bot} y2={bot} stroke={C.ink} />
      {highlight > 0 ? <Dim x1={X(0)} x2={X(highlight - 1) + bw} y={166} label={title} color={C.porton} anchor="start" /> : <text x={p} y={166}>{title}</text>}
    </svg>
  );
}

/** Stacked health bar of lines (healthy / warning / to sell) with a 3-number legend. */
export function HealthStack({ width, ok, warn, bad }: { width: number; ok: number; warn: number; bad: number }) {
  const total = ok + warn + bad, p = 0, w = width, seg = (x: number) => (total ? (x / total) * w : 0);
  const parts: [number, string, string][] = [[ok, C.ok, "healthy"], [warn, C.warn, "warning"], [bad, C.bad, "to sell"]];
  let x = p;
  return (
    <svg className="l-draw" width={width} height={56} viewBox={`0 0 ${width} 56`} role="img" aria-label={t("{ok} healthy, {warn} warning, {bad} to sell", { ok, warn, bad })}>
      {total === 0 && <rect x={0} y={4} width={w} height={16} rx={4} fill={C.line} />}
      {parts.map(([v, color], i) => { const r = <rect key={i} x={x} y={4} width={Math.max(0, seg(v) - (v ? 2 : 0))} height={16} rx={3} fill={color} />; x += seg(v); return r; })}
      {parts.map(([v, color, label], i) => (
        <g key={label}><circle cx={6 + i * (w / 3)} cy={42} r={4} fill={color} /><text x={14 + i * (w / 3)} y={46}><tspan style={{ fill: C.ink, fontWeight: 700 }}>{v}</tspan> {t(label)}</text></g>
      ))}
    </svg>
  );
}

/** Mini health bar for table cells: no legend. */
export function HealthStackMini({ width = 96, ok, warn, bad }: { width?: number; ok: number; warn: number; bad: number }) {
  const total = ok + warn + bad, seg = (v: number) => (total ? (v / total) * width : 0);
  return (
    <svg className="l-draw" width={width} height={8} viewBox={`0 0 ${width} 8`} role="img" aria-label={t("{ok} healthy, {warn} warning, {bad} to sell", { ok, warn, bad })}>
      <rect width={width} height={8} rx={4} fill={C.line} />
      <rect width={seg(ok)} height={8} fill={C.ok} />
      <rect x={seg(ok)} width={seg(warn)} height={8} fill={C.warn} />
      <rect x={seg(ok) + seg(warn)} width={seg(bad)} height={8} fill={C.bad} />
    </svg>
  );
}
