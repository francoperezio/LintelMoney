"use client";

// Lintel primitives: presentational only, no data fetching. Classes live in app/globals.css under `l-`.

import Link from "next/link";
import { useId, type ReactNode } from "react";

import { Icon } from "../icons";

export { Actions, SigningSheet, Success, Toast, ToastProvider, TxLink, txUrl, useToast, type Action } from "./feedback";

type Tone = "ok" | "warn" | "bad" | "muted";

/** Screen header: eyebrow over title with an optional avatar; with `back` it becomes the sub-screen header with a round back button. */
export function Top({ eyebrow, title, avatar, back, right }: { eyebrow?: ReactNode; title: ReactNode; avatar?: ReactNode; back?: string; right?: ReactNode }) {
  return (
    <header className={`l-top${back ? " sub" : ""}`}>
      {back && <Link className="l-back" href={back} aria-label="Back"><Icon name="back" /></Link>}
      <div>
        {eyebrow && <p className="l-label">{eyebrow}</p>}
        <h1 className="l-h1">{title}</h1>
      </div>
      {right}
      {avatar}
    </header>
  );
}

/** Dark green hero card: label, children (usually an Amount) and an optional 4-up row of action tiles. */
export function Hero({ label, children, actions }: { label?: ReactNode; children?: ReactNode; actions?: { label: string; icon: string; href?: string; onClick?: () => void; primary?: boolean }[] }) {
  return (
    <section className="l-hero">
      {label && <p className="l-label">{label}</p>}
      {children}
      {actions && (
        <div className="l-hero-acts">
          {actions.map((a) => {
            const body = <><Icon name={a.icon} />{a.label}</>;
            const cls = `l-tile${a.primary ? " primary" : ""}`;
            return a.href ? <Link key={a.label} className={cls} href={a.href}>{body}</Link> : <button key={a.label} type="button" className={cls} onClick={a.onClick}>{body}</button>;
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
  if (href) return <Link className="l-row" href={href}>{body}</Link>;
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
export function AssetPicker({ items, selected, onPick, onBlocked, label = "Asset" }: { items: PickItem[]; selected: string | null; onPick: (id: string) => void; onBlocked?: (reason: string) => void; label?: string }) {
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
export function Tech({ label = "Technical details", rows, children }: { label?: string; rows?: [ReactNode, ReactNode][]; children?: ReactNode }) {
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
      <Tech label="Chain data" rows={chain} />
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

/** The asset's short mark from its ticker: gold Au, silver Ag, S&P SP (blue); others get their first two letters. */
export function assetMark(ticker: string): [string, "au" | "ag" | "sp" | "other"] {
  const t = ticker.toUpperCase();
  if (t.includes("XAU")) return ["Au", "au"];
  if (t.includes("XAG")) return ["Ag", "ag"];
  if (t.includes("SPY") || t.includes("SP")) return ["SP", "sp"];
  return [t.replace(/^[lt]/i, "").slice(0, 2) || t.slice(0, 2), "other"];
}

/** Round asset chip (Au/Ag/SP colored). */
export function AssetChip({ ticker }: { ticker: string }) {
  const [text, kind] = assetMark(ticker);
  return <span className={`l-achip ${kind}`} aria-hidden="true">{text}</span>;
}

/** The big amount (40px, 800) with a small currency prefix. */
export function Amount({ value, currency = "USDrf", size }: { value: ReactNode; currency?: string; size?: number }) {
  return <span className="l-amount" style={size ? { fontSize: size, lineHeight: `${size + 4}px` } : undefined}><small>{currency}</small>{value}</span>;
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
