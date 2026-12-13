"use client";
// What the Lintel (operator) screens share: price per token, line tones and owner labels.

import { short } from "../../../lib/assets";
import { t as tr } from "../../../lib/i18n";
import { scoped, type LineState, type MarketColumn, type MarketSnapshot } from "../../../lib/market";
import { usd } from "../provider/shared";
import "./admin.css";

export { Flow, usd, WithSnapshot } from "../provider/shared";

export const TONE: Record<LineState, "ok" | "warn" | "bad"> = { healthy: "ok", watch: "warn", liquidatable: "bad" };
export const WORDS: Record<LineState, string> = { healthy: "Healthy", watch: "Spending stopped", liquidatable: "Can be liquidated" };
export const owner = (key: string) => <span className="l-mono" title={key}>{short(key, 6, 4)}</span>;
export const lines = (n: number) => tr(n === 1 ? "{n} line" : "{n} lines", { n });

/** The market's price in USDrf per whole collateral token, or a dash. */
export function priceText(s: MarketSnapshot, m: MarketColumn) {
  if (!m.price) return "—";
  const sc = scoped(s, m);
  return usd((m.price.price * 10n ** BigInt(sc.tokens.collateral.decimals)) / sc.settings.current.oracleScale, s.tokens.stable);
}

export const health = (m: MarketColumn) => ({
  ok: m.lines.filter((l) => l.state === "healthy").length,
  warn: m.lines.filter((l) => l.state === "watch").length,
  bad: m.lines.filter((l) => l.state === "liquidatable").length,
});
