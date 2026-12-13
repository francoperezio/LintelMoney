"use client";

// Lintel primitives: presentational only, no data fetching. Classes live in app/globals.css under `l-`.

import Link from "next/link";
import { useId, type ReactNode } from "react";

import { t } from "../../../lib/i18n";
import { Icon } from "../icons";
import { CountUp } from "./kit";

export * from "./kit";
export { Actions, SigningSheet, Success, Toast, ToastProvider, TxLink, txUrl, addressUrl, useToast, type Action } from "./feedback";

type Tone = "ok" | "warn" | "bad" | "muted";

/** Screen header: eyebrow over title with an optional avatar; with `back` it becomes the sub-screen header with a round back button (the `back` view transition). */
export function Top({ eyebrow, title, avatar, back, right }: { eyebrow?: ReactNode; title: ReactNode; avatar?: ReactNode; back?: string; right?: ReactNode }) {
  return (
    <header className={`l-top${back ? " sub" : ""}`}>
      {back && <Link className="l-back" href={back} transitionTypes={["back"]} aria-label={t("Back")}><Icon name="back" /></Link>}
      <div>
        {eyebrow && <p className="l-label">{eyebrow}</p>}
        <h1 className="l-h1">{title}</h1>
      </div>
      {right}
      {avatar}
    </header>
  );
}

/** The protagonist card (white, radius 28): label, children (usually an Amount) and a row of round actions, the primary in the brand color. */
export function Hero({ label, children, actions }: { label?: ReactNode; children?: ReactNode; actions?: { label: string; icon: string; href?: string; onClick?: () => void; primary?: boolean }[] }) {
  return (
    <section className="l-hero">
      {label && <p className="l-label">{label}</p>}
      {children}
      {actions && (
        <div className="l-hero-acts">
          {actions.map((a) => {
            const body = <><span className="c"><Icon name={a.icon} size={22} /></span>{a.label}</>;
            const cls = `l-tile${a.primary ? " primary" : ""}`;
            return a.href ? <Link key={a.label} className={cls} href={a.href} transitionTypes={["forward"]}>{body}</Link> : <button key={a.label} type="button" className={cls} onClick={a.onClick}>{body}</button>;
          })}
        </div>
      )}
    </section>
  );
}

/** White card (radius 24, padding 20) with an optional title. */
export function Sheet({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`l-sheet${className ? ` ${className}` : ""}`}>
      {title && <h2 className="l-h2">{title}</h2>}
      {children}
    </section>
  );
}

/** Label/value list as a <dl>; null rows are skipped. */
export function ListRows({ rows }: { rows: ([ReactNode, ReactNode] | null | false)[] }) {
  return <dl className="l-rows">{rows.filter(Boolean).map((r, i) => { const [k, v] = r as [ReactNode, ReactNode]; return <div key={i}><dt>{k}</dt><dd>{v}</dd></div>; })}</dl>;
}

/** One list row: leading chip, name over sub, value on the right, optional chevron; a link with `href`, a button with `onClick`, plain otherwise. */
export function Row({ chip, name, sub, value, positive, chevron, href, onClick }: { chip?: ReactNode; name: ReactNode; sub?: ReactNode; value?: ReactNode; positive?: boolean; chevron?: boolean; href?: string; onClick?: () => void }) {
  const body = <>
    {chip ?? <span hidden />}
    <span><b>{name}</b>{sub && <small>{sub}</small>}</span>
    {value !== undefined && <span className={`l-row-v${positive ? " pos" : ""}`}>{value}</span>}
    {chevron && <Icon name="chevron" />}
  </>;
  if (href) return <Link className="l-row" href={href} transitionTypes={["forward"]}>{body}</Link>;
  if (onClick) return <button type="button" className="l-row" onClick={onClick}>{body}</button>;
  return <div className="l-row" style={{ cursor: "default" }}>{body}</div>;
}

/** Segmented control; `value` is the pressed option. */
export function Segmented<T extends string | number>({ options, value, onChange, label }: { options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="l-seg" role="group" aria-label={label}>
      {options.map((o) => <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

/** Radio card: title, sub and an optional right value, with a radio dot; border turns porton when selected. */
export function OptionCard({ selected, onSelect, title, sub, right, disabled }: { selected: boolean; onSelect: () => void; title: ReactNode; sub?: ReactNode; right?: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" className="l-opt" aria-pressed={selected} onClick={onSelect} disabled={disabled} style={disabled ? { opacity: .5 } : undefined}>
      <span className="l-radio" aria-hidden="true" />
      <span><b>{title}</b>{sub && <small>{sub}</small>}</span>
      {right && <b>{right}</b>}
    </button>
  );
}

export type PickItem = { id: string; ticker: string; name: ReactNode; sub?: ReactNode; /** Why it cannot be picked; dims the card. */ disabled?: string };

/** 3-up asset cards; a disabled card stays focusable and calls `onBlocked(reason)` instead of `onPick`. */
export function AssetPicker({ items, selected, onPick, onBlocked, label = t("Asset") }: { items: PickItem[]; selected: string | null; onPick: (id: string) => void; onBlocked?: (reason: string) => void; label?: string }) {
  return (
    <div className="l-picker" role="group" aria-label={label}>
      {items.map((it) => (
        <button key={it.id} type="button" className="l-pick" aria-pressed={it.id === selected} aria-disabled={Boolean(it.disabled)}
          onClick={() => (it.disabled ? onBlocked?.(it.disabled) : onPick(it.id))}>
          <AssetChip ticker={it.ticker} />
          <b>{it.name}</b>
          <small>{it.disabled ?? it.sub}</small>
        </button>
      ))}
    </div>
  );
}

/** Small status pill with a leading dot. */
export function StatusChip({ tone = "ok", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`l-status${tone === "ok" ? "" : ` ${tone}`}`}>{children}</span>;
}

/** Collapsible "Technical details" (or `label`) holding label/value rows or any children. */
export function Tech({ label = t("Technical details"), rows, children }: { label?: string; rows?: [ReactNode, ReactNode][]; children?: ReactNode }) {
  return (
    <details className="l-tech">
      <summary>{label}</summary>
      {rows && <ListRows rows={rows} />}
      {children}
    </details>
  );
}

/** Receipt of one movement: badge, type, big amount, date, rows and a collapsible "Chain data". */
export function Receipt({ type, amount, currency = "USDrf", date, rows, chain }: { type: ReactNode; amount: ReactNode; currency?: string; date: ReactNode; rows: [ReactNode, ReactNode][]; chain: [ReactNode, ReactNode][] }) {
  return (
    <Sheet>
      <div className="l-receipt-h">
        <span className="l-check" aria-hidden="true"><Icon name="check" size={28} /></span>
        <p className="l-label">{type}</p>
        <Amount value={amount} currency={currency} />
        <p className="l-hint">{date}</p>
      </div>
      <ListRows rows={rows} />
      <Tech label={t("Chain data")} rows={chain} />
    </Sheet>
  );
}

/** Empty state: title, text and an optional action. */
export function Empty({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return <Sheet><div className="l-empty"><h2 className="l-h2">{title}</h2>{children && <p className="l-p">{children}</p>}{action}</div></Sheet>;
}

/** Round letter avatar (bronze by default). */
export function Avatar({ letter, color }: { letter: string; color?: string }) {
  return <span className="l-avatar" style={color ? { background: color } : undefined} aria-hidden="true">{letter.slice(0, 2).toUpperCase()}</span>;
}

/** The asset's short mark from its ticker: gold Au, silver Ag, Berkshire BK (blue); others get their first two letters. */
export function assetMark(ticker: string): [string, "au" | "ag" | "sp" | "other"] {
  const t = ticker.toUpperCase();
  if (t.includes("XAU")) return ["Au", "au"];
  if (t.includes("XAG")) return ["Ag", "ag"];
  if (t.includes("BRK")) return ["BK", "sp"];
  return [t.replace(/^[lt]/i, "").slice(0, 2) || t.slice(0, 2), "other"];
}

/** Round asset chip (Au/Ag/BK colored). */
export function AssetChip({ ticker }: { ticker: string }) {
  const [text, kind] = assetMark(ticker);
  const k = useId();
  if (/USD/i.test(ticker)) return <span className="l-achip usd" aria-hidden="true" />;
  const c = kind === "au" ? ["#FFF3C4", "#F5C640", "#D9951A", "#9C620C"] : kind === "ag" ? ["#FFFFFF", "#D3DAE2", "#97A3B1", "#5F6A77"] : null;
  if (!c) return <span className={`l-achip ${kind}`} aria-hidden="true">{kind === "sp" ? "BH" : text}</span>;
  // A 3D ingot: light top, metal front, shaded side and a stamp.
  return (
    <span className={`l-achip bar ${kind}`} aria-hidden="true">
      <svg viewBox="1 7.6 28 15.4">
        <defs>
          <linearGradient id={`${k}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c[1]} /><stop offset="1" stopColor={c[2]} /></linearGradient>
          <linearGradient id={`${k}t`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor={c[1]} /><stop offset=".55" stopColor={c[0]} /></linearGradient>
          <linearGradient id={`${k}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c[2]} /><stop offset="1" stopColor={c[3]} /></linearGradient>
        </defs>
        <path d="M3 14 L8.9 9.2 L27 9.2 L21.2 14 Z" fill={`url(#${k}t)`} stroke={`url(#${k}t)`} strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M3 14 H21.2 V21.4 H3 Z" fill={`url(#${k}f)`} stroke={`url(#${k}f)`} strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M21.2 14 L27 9.2 V16.4 L21.2 21.4 Z" fill={`url(#${k}s)`} stroke={`url(#${k}s)`} strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M3.6 14.1 H20.6 M21.6 13.6 L26.4 9.6" stroke="#fff" strokeWidth=".9" opacity=".75" strokeLinecap="round" />
        <rect x="6.8" y="16.2" width="10.4" height="3.4" rx="1.7" fill={c[3]} opacity=".22" />
      </svg>
    </span>
  );
}

/** The big amount (44px) with a small currency prefix, or after it with `after`; a text value's decimals are dimmed. */
export function Amount({ value, currency = "USDrf", size, after }: { value: ReactNode; currency?: string; size?: number; after?: boolean }) {
  // The decimals of a text value ("1,460.00") are drawn small and dimmed, as in the prototype.
  const m = typeof value === "string" ? /^(.*)(\.\d{1,2})$/.exec(value) : null;
  return <span className="l-amount" style={size ? { fontSize: size, lineHeight: `${size + 6}px` } : undefined}>{!after && <small>{currency}</small>}{m ? <><CountUp text={m[1]!} /><span className="dec">{m[2]}</span></> : typeof value === "string" ? <CountUp text={value} /> : value}{after && <small style={{ color: "var(--mut)", fontSize: 16, marginLeft: 6, letterSpacing: 0 }}>{currency}</small>}</span>;
}

/** Small grey pill (`tone` warn or bad tints it). */
export function Chip({ tone, children, href }: { tone?: "warn" | "bad"; children: ReactNode; href?: string }) {
  const cls = `l-chip${tone ? ` ${tone}` : ""}`;
  return href ? <Link className={cls} href={href}>{children}</Link> : <span className={cls}>{children}</span>;
}

/** The brand mark in a pattern, rotated −18°, tone on tone, fading in from the right: the texture of the featured card. */
export function Pattern() {
  const c = 46, t = 24, h = (c - t) / 2;
  const at = [[h - c / 2, h - c / 2], [h + c / 2, h - c / 2], [h, h], [h - c / 2, h + c / 2], [h + c / 2, h + c / 2]];
  return (
    <svg className="l-pattern" aria-hidden="true">
      <defs><pattern id="l-pt" width={c} height={c} patternUnits="userSpaceOnUse" patternTransform="rotate(-18)">
        {at.map(([x, y], i) => <svg key={i} x={x} y={y} width={t} height={t} viewBox="-590 -500 872.843 720.284" overflow="visible"><g fill="currentColor">{ISO_PATHS.map((d) => <path key={d} d={d} />)}</g></svg>)}
      </pattern></defs>
      <rect width="100%" height="100%" fill="url(#l-pt)" />
    </svg>
  );
}

/** The approved isotype: three arcs. */
export const ISO_PATHS = ["M-491.833 -90A500 500 0 0 1 0 -500L282.843 -500A300 300 0 0 1 0 -300A300 300 0 0 0 -286.182 -90Z", "M-590 210A500 500 0 0 1 -39 -62A500 500 0 0 1 -590 210Z", "M-25 210A450 450 0 0 1 125 -286A300 300 0 0 1 -25 210Z"];

/** Asset logos stacked, overlapping. */
export function AssetStack({ tickers }: { tickers: string[] }) {
  return <span className="l-stack">{tickers.map((t) => <AssetChip key={t} ticker={t} />)}</span>;
}

/** Big decimal input with a currency prefix; `value` is the raw text. */
export function AmountInput({ value, onChange, currency = "USDrf", label, placeholder = "0" }: { value: string; onChange: (text: string) => void; currency?: string; label: string; placeholder?: string }) {
  const id = useId();
  return (
    <div className="l-input">
      <label htmlFor={id} className="l-sr">{label}</label>
      <small aria-hidden="true">{currency}</small>
      <input id={id} inputMode="decimal" autoComplete="off" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))} />
    </div>
  );
}

/** Quick-pick chips; the one equal to `value` is pressed. */
export function Chips<T extends string | number>({ options, value, onPick, label }: { options: { value: T; label: ReactNode }[]; value?: T; onPick: (v: T) => void; label: string }) {
  return (
    <div className="l-chips" role="group" aria-label={label}>
      {options.map((o) => <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onPick(o.value)}>{o.label}</button>)}
    </div>
  );
}

/** Warning box (alerta) or danger box (`tone="bad"`), with an optional bold title and action. */
export function Notice({ tone = "warn", title, children, action }: { tone?: "warn" | "bad"; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`l-notice${tone === "bad" ? " bad" : ""}`} role={tone === "bad" ? "alert" : "note"}>
      {title && <b>{title}</b>}
      {children && <span>{children}</span>}
      {action}
    </div>
  );
}
