"use client";

import { useEffect, useState, type ReactNode } from "react";

import type { MarketSnapshot } from "../../../lib/market";
import { useApp } from "../shell";
import { Icon } from "../icons";
import { Empty, Notice } from "../ui";

/** Renders the issuer screens from a live snapshot; with no market or a read error, only that. Read-only views need no wallet. */
export function IssuerGate({ children }: { children: (s: MarketSnapshot) => ReactNode }) {
  const { market } = useApp();
  if (market.status === "none") return <Empty title="No market on preprod yet">The deployment file has no market, so there is nothing to read.</Empty>;
  if (market.status === "error") return <Notice tone="bad" title="The market could not be read">{market.reason}</Notice>;
  return <><span hidden className="i-page" />{children(market.snapshot)}</>; // i-page: issuer.css sets the column gap from it
}

/** A callback ref and its element's content width, for the drawings. */
export function useWidth(): [(el: HTMLDivElement | null) => void, number] {
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, width];
}

export const SUGGESTIONS = [
  "What share of each token is locked in loans?",
  "How much USDrf is borrowed against each asset?",
  "How many lines are near liquidation?",
];

/** The question pill with its round submit button; `base` paints the input white, for the grey page background. */
export function AskForm({ onAsk, disabled, placeholder = "Ask a question", base }: { onAsk: (question: string) => void; disabled?: boolean; placeholder?: string; base?: boolean }) {
  const [text, setText] = useState("");
  return (
    <form className={`i-askf${base ? " base" : ""}`} onSubmit={(e) => { e.preventDefault(); const q = text.trim(); if (!q || disabled) return; setText(""); onAsk(q); }}>
      <input aria-label="Your question" value={text} maxLength={500} autoComplete="off" placeholder={placeholder} onChange={(e) => setText(e.target.value)} />
      <button type="submit" aria-label="Ask" disabled={disabled}><Icon name="chevron" size={20} /></button>
    </form>
  );
}

/** The suggested questions as stacked buttons. */
export function Suggestions({ onAsk, disabled }: { onAsk: (question: string) => void; disabled?: boolean }) {
  return <div className="i-sugs" role="group" aria-label="Suggested questions">{SUGGESTIONS.map((q) => <button key={q} type="button" className="i-sug" disabled={disabled} onClick={() => onAsk(q)}>{q}</button>)}</div>;
}
