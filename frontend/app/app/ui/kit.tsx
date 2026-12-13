"use client";

// Second set of Lintel primitives (prototype's secondary screens): presentational only. Classes are `l-*` in app/globals.css.

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { t } from "../../../lib/i18n";
import { Icon } from "../icons";

/**
 * `value`, eased toward over `ms`: from zero on mount, from where it was on a change. An unchanged value never replays
 * (the market refresh), and under reduced motion or on the server it is the value at once.
 */
export function useCountUp(value: number, ms = 600): number {
  const [shown, setShown] = useState(value);
  const at = useRef(0);
  useLayoutEffect(() => {
    if (!Number.isFinite(value) || at.current === value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { at.current = value; setShown(value); return; }
    const from = at.current, t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      at.current = p === 1 ? value : from + (value - from) * (1 - (1 - p) ** 3);
      setShown(at.current);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    tick(t0);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

/** A formatted amount ("1,250.50", "$ 3.2K") whose number counts up with `useCountUp`, keeping its decimals and whatever surrounds it. */
export function CountUp({ text }: { text: string }) {
  const m = /^(\D*?)(-?\d[\d,]*(?:\.(\d+))?)(.*)$/.exec(text);
  const target = m ? Number(m[2].replace(/,/g, "")) : NaN;
  const n = useCountUp(target);
  if (!m || n === target) return <>{text}</>;
  const d = m[3]?.length ?? 0;
  return <>{m[1]}{n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}{m[4]}</>;
}

/** Small white card: a round icon (or any node, e.g. an AssetChip) over a label and a bold value. A link with `href`. Pair two inside `<div className="l-two">`. */
export function Mini({ icon, label, value, href }: { icon: ReactNode | string; label: ReactNode; value: ReactNode; href?: string }) {
  const body = <>{typeof icon === "string" ? <span className="l-ficha"><Icon name={icon} size={18} /></span> : icon}<span><small>{label}</small><b>{value}</b></span></>;
  return href ? <Link className="l-mini" href={href}>{body}</Link> : <section className="l-mini">{body}</section>;
}

/** Step bar (n of `of` segments lit) over the screen's question. */
export function StepTitle({ step, of = 4, children }: { step: number; of?: number; children: ReactNode }) {
  return (
    <div className="l-step">
      <div className="l-step-bar" role="img" aria-label={t("Step {n} of {of}", { n: step, of })}>{Array.from({ length: of }, (_, i) => <i key={i} className={i < step ? "on" : undefined} />)}</div>
      <h2 className="l-q">{children}</h2>
    </div>
  );
}

/** Thin progress bar; `value` is 0–1. */
export function Progress({ value, label }: { value: number; label: string }) {
  return <div className="l-prog" role="img" aria-label={label}><b style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>;
}

/**
 * Collateral gauge: a half arc with the calm, watch and sell zones, the loan drawn over it and a knob at the ratio.
 * All ratios are 0–1 (loan / collateral value). `next` draws the ratio after the action in a lighter tone (before → after).
 * `children` sits centered under the arc (the big percentage).
 */
export function Gauge({ ratio: to, warnAt, sellAt, next: toNext, children }: { ratio: number; warnAt: number; sellAt: number; next?: number; children?: ReactNode }) {
  // The arc sweeps to the ratio and the knob rides it; the label reads the real values.
  const ratio = useCountUp(to), after = useCountUp(toNext ?? to), next = toNext === undefined ? undefined : after;
  const R = 92, cx = 110, cy = 104;
  const clamp = (p: number) => Math.min(Math.max(p, 0), 1);
  const pt = (p: number) => { const a = Math.PI * (1 - clamp(p)); return [cx + R * Math.cos(a), cy - R * Math.sin(a)] as const; };
  const arc = (a: number, b: number, cls: string) => { const [x0, y0] = pt(a), [x1, y1] = pt(b); return <path className={cls} d={`M${x0} ${y0} A${R} ${R} 0 0 1 ${x1} ${y1}`} />; };
  const [kx, ky] = pt(next ?? ratio);
  const pct = (p: number) => `${Math.round(p * 100)} %`;
  return (
    <div className="l-gauge">
      <svg viewBox="0 0 220 120" role="img" aria-label={t(next !== undefined ? "Loan at {ratio} of the collateral, {next} after; watch at {warn}, sell at {sell}" : "Loan at {ratio} of the collateral; watch at {warn}, sell at {sell}", { ratio: pct(to), next: pct(toNext ?? 0), warn: pct(warnAt), sell: pct(sellAt) })}>
        {arc(0, warnAt, "z1")}{arc(warnAt, sellAt, "z2")}{arc(sellAt, 1, "z3")}{arc(warnAt + .015, sellAt - .015, "t2")}{arc(sellAt + .015, 1, "t3")}
        {ratio > 0 && arc(0, ratio, "zr")}
        {next !== undefined && next > ratio && arc(ratio, next, "zn")}
        <circle className="knob" cx={kx} cy={ky} r="9" />
      </svg>
      {children && <p className="l-gauge-n">{children}</p>}
    </div>
  );
}

/** Legend under a Gauge. */
export function GaugeLegend({ warnAt, sellAt }: { warnAt: number; sellAt: number }) {
  return <div className="l-legend"><span><i style={{ background: "var(--ink2)" }} />{t("Healthy")}</span><span><i style={{ background: "var(--alerta)" }} />{t("Warning {n} %", { n: Math.round(warnAt * 100) })}</span><span><i style={{ background: "var(--peligro)" }} />{t("Liquidation {n} %", { n: Math.round(sellAt * 100) })}</span></div>;
}

/** One bar split by part (flex by `value`) with its legend: who adds how much. */
export function Split({ parts, label }: { parts: { label: string; value: number; color: string }[]; label: string }) {
  return (
    <>
      <div className="l-split" role="img" aria-label={label}>{parts.map((p) => <i key={p.label} style={{ flex: Math.max(p.value, 0.0001), background: p.color }} />)}</div>
      <div className="l-legend start">{parts.map((p) => <span key={p.label}><i style={{ background: p.color }} />{p.label}</span>)}</div>
    </>
  );
}

/** The token's own color (same as its logo), for Split and dots. */
export const assetColor = (ticker: string) => { const t = ticker.toUpperCase(); return t.includes("XAU") ? "#E2A520" : t.includes("XAG") ? "#98A3B1" : t.includes("BRK") ? "#1E3F7C" : "#AEAEB2"; };

/** Tappable bars (the term picker): each option's height is `height` 0–1, the pressed one is dark. */
export function BarPicker<T extends string | number>({ options, value, onPick, label }: { options: { value: T; label: ReactNode; height: number }[]; value: T; onPick: (v: T) => void; label: string }) {
  return (
    <div className="l-bars" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onPick(o.value)}><span className="b" style={{ height: `${Math.round(Math.max(0.08, o.height) * 100)}%` }} /><span>{o.label}</span></button>)}
    </div>
  );
}

/** Applies one keypad key to the amount text ("del", "." or a digit): at most `ints` whole digits and `decimals` decimals. */
export function keypadApply(text: string, key: string, decimals = 2, ints = 7): string {
  if (key === "del") return text.slice(0, -1);
  if (key === ".") return decimals === 0 || text.includes(".") ? text : `${text || "0"}.`;
  const [e, d] = text.split(".");
  if (d !== undefined) return d.length < decimals ? text + key : text;
  return e.length < ints ? (text === "0" ? "" : text) + key : text;
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"];

/** The app's own numeric keypad; `value` is the raw text ("1250.5"). Physical digits, dot, comma and Backspace work while it has focus. */
export function Keypad({ value, onChange, decimals = 2, label = t("Keypad") }: { value: string; onChange: (text: string) => void; decimals?: number; label?: string }) {
  const press = (k: string) => onChange(keypadApply(value, k, decimals));
  return (
    <div className="l-kp" role="group" aria-label={label}
      onKeyDown={(e) => { const k = /^[0-9]$/.test(e.key) ? e.key : e.key === "." || e.key === "," ? "." : e.key === "Backspace" ? "del" : null; if (k) { e.preventDefault(); press(k); } }}>
      {KEYS.map((k) => <button key={k} type="button" aria-label={k === "del" ? t("Delete") : k === "." ? t("Decimal point") : k} onClick={() => press(k)}>{k === "del" ? <Icon name="backspace" size={26} /> : k}</button>)}
    </div>
  );
}

/** The big amount being typed (60px) with a blinking cursor, its currency above and a hint or error below. */
export function BigAmount({ text, currency, hint, error }: { text: string; currency: ReactNode; hint?: ReactNode; error?: boolean }) {
  const [e, d] = text.split(".");
  return (
    <div className="l-big" aria-live="polite">
      <span className="cur">{typeof currency === "string" && /USD/i.test(currency) && <span className="l-achip usd" aria-hidden="true" />}{currency}</span>
      <p className={`n${error ? " err" : ""}${text ? "" : " empty"}`}>{e ? Number(e).toLocaleString("en") : "0"}{d !== undefined ? `.${d}` : ""}<i aria-hidden="true" /></p>
      <p className={`l-hint${error ? " l-err" : ""}`}>{hint}</p>
    </div>
  );
}

/** A switch row's knob; put it inside a `role="switch"` button with `aria-checked`. */
export const Knob = () => <span className="l-sw" aria-hidden="true" />;

/** Usage bar (pool used, share of a cap); `value` is 0–1. */
export function Usage({ value, label }: { value: number; label: string }) {
  return <div className="l-use" role="img" aria-label={label}><b style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>;
}

/** Stacked health bar (calm, watch, sell) with the three counts under it. `mini` draws only the bar, 120px wide, for tables. */
export function HealthBar({ ok, warn, bad, mini }: { ok: number; warn: number; bad: number; mini?: boolean }) {
  const bar = (
    <div className={`l-apil${mini ? " mini" : ""}`} role="img" aria-label={t("{ok} healthy, {warn} on warning, {bad} to liquidate", { ok, warn, bad })}>
      {ok + warn + bad === 0 ? <i style={{ flex: 1, background: "var(--tinte)" }} /> : <>
        {ok > 0 && <i style={{ flex: ok, background: "var(--pos)" }} />}{warn > 0 && <i style={{ flex: warn, background: "var(--alerta)" }} />}{bad > 0 && <i style={{ flex: bad, background: "var(--peligro)" }} />}
      </>}
    </div>
  );
  if (mini) return bar;
  return <>{bar}<div className="l-ley"><div><b><CountUp text={String(ok)} /></b><i style={{ background: "var(--pos)" }} />{t("healthy")}</div><div><b><CountUp text={String(warn)} /></b><i style={{ background: "var(--alerta)" }} />{t("on warning")}</div><div><b><CountUp text={String(bad)} /></b><i style={{ background: "var(--peligro)" }} />{t("to liquidate")}</div></div></>;
}
