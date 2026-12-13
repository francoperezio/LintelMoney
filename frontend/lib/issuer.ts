// The issuer's view of its tokens in Lintel, and what the "Ask your data" route may read. Pure: snapshot in, numbers out.
import type { LineState, MarketSnapshot } from "./market";

/** One asset of the issuer as the Panel draws it. Amounts are whole units (numbers, for drawing and for the model). */
export type AssetStat = {
  ticker: string; name: string;
  /** Minted so far, or null when the provider cannot say. */
  supply: number | null;
  /** In line vaults, across the markets that take it as collateral. */
  locked: number;
  /** `locked` over `supply` (0–100), or null without a supply. */
  lockedPct: number | null;
  /** USDrf owed by the lines backed by it. */
  borrowed: number;
  /** Line owners with debt on it. */
  holdersWithLoan: number;
  lines: Record<LineState, number>;
  /** USDrf per whole token from the market's feed, or null. */
  price: number | null;
  priceFresh: boolean;
};

const whole = (q: bigint, decimals: number) => Number(q) / 10 ** decimals;

/** Per asset of the issuer: supply, locked, borrowed against it and the holders with a loan. */
export function assetStats(s: MarketSnapshot): AssetStat[] {
  const stable = s.tokens.stable.decimals;
  return s.assets.map(({ asset, supply }) => {
    const markets = s.markets.filter((m) => m.collateral.unit === asset.unit);
    const lines = markets.flatMap((m) => m.lines);
    const lockedQty = lines.reduce((t, l) => t + l.collateralQty, 0n);
    const debt = lines.reduce((t, l) => t + l.debt, 0n);
    const m = markets[0];
    const price = m?.price ? Number(m.price.price) * 10 ** asset.decimals / Number(m.settings.current.oracleScale) / 10 ** stable : null;
    return {
      ticker: asset.ticker, name: m?.name ?? asset.ticker,
      supply: supply === null ? null : whole(supply, asset.decimals),
      locked: whole(lockedQty, asset.decimals),
      lockedPct: supply ? Number((lockedQty * 10_000n) / supply) / 100 : null,
      borrowed: whole(debt, stable),
      holdersWithLoan: new Set(lines.filter((l) => l.debt > 0n).map((l) => l.ownerKey)).size,
      lines: { healthy: lines.filter((l) => l.state === "healthy").length, watch: lines.filter((l) => l.state === "watch").length, liquidatable: lines.filter((l) => l.state === "liquidatable").length },
      price, priceFresh: Boolean(m?.price?.fresh),
    };
  });
}

/** Owners with debt on any asset of the issuer (one owner with two lines counts once). */
export const holdersWithLoan = (s: MarketSnapshot) =>
  new Set(s.markets.filter((m) => s.assets.some((a) => a.asset.unit === m.collateral.unit)).flatMap((m) => m.lines.filter((l) => l.debt > 0n).map((l) => l.ownerKey))).size;

/** The compact summary the client sends to /api/ask: current figures only, no history exists. */
export function summarize(s: MarketSnapshot) {
  return {
    asOf: new Date(s.asOf).toISOString(),
    currency: s.tokens.stable.ticker,
    network: "Cardano Preprod",
    kycHolders: s.holders.current.length,
    holdersWithLoan: holdersWithLoan(s),
    assets: assetStats(s),
  };
}

// The request sanitizer: the client builds `data`, so the route keeps only numbers, short strings and plain shapes.
export const MAX_QUESTION = 500;
export const MAX_DATA = 8_000;
const MAX_STRING = 64, MAX_ITEMS = 32, MAX_DEPTH = 4;

/** Keeps finite numbers, booleans, null, strings up to 64 characters, and objects/arrays of them with plain keys; drops the rest. */
export function clean(value: unknown, depth = 0): unknown {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean" || value === null) return value;
  if (typeof value === "string") return value.length <= MAX_STRING ? value.replace(/[^\x20-\x7e]/g, "") : undefined;
  if (depth >= MAX_DEPTH || typeof value !== "object") return undefined;
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => clean(v, depth + 1)).filter((v) => v !== undefined);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value).slice(0, MAX_ITEMS)) {
    if (!/^[A-Za-z][A-Za-z0-9]{0,31}$/.test(k)) continue;
    const c = clean(v, depth + 1);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

export type AskInput = { question: string; data: unknown; /** Set when the answer should be in Spanish or Portuguese; English otherwise. */ lang?: "es" | "pt" };
/** The question and the cleaned data, or why the request is refused. */
export function sanitizeAsk(body: unknown): AskInput | { reason: string } {
  const b = (body ?? {}) as { question?: unknown; data?: unknown; lang?: unknown };
  if (typeof b.question !== "string" || !b.question.trim()) return { reason: "Ask a question" };
  const question = b.question.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (question.length > MAX_QUESTION) return { reason: `Keep the question under ${MAX_QUESTION} characters` };
  const data = clean(b.data);
  if (!data || typeof data !== "object" || Array.isArray(data)) return { reason: "The data summary is missing" };
  if (JSON.stringify(data).length > MAX_DATA) return { reason: "The data summary is too large" };
  return b.lang === "es" || b.lang === "pt" ? { question, data, lang: b.lang } : { question, data };
}

export type Chart = { kind: "line" | "bars"; title: string; labels: string[]; values: number[]; unit: string };
/** The model's chart, trimmed to what Series and Bars can draw; null when it has none or it does not hold together. */
export function chartOf(c: { kind?: unknown; title?: unknown; labels?: unknown; values?: unknown; unit?: unknown } | null | undefined): Chart | null {
  if (!c || (c.kind !== "line" && c.kind !== "bars") || !Array.isArray(c.values) || !Array.isArray(c.labels)) return null;
  const values = c.values.slice(0, 24).map(Number);
  if (!values.length || values.some((v) => !Number.isFinite(v))) return null;
  const labels = values.map((_, i) => String((c.labels as unknown[])[i] ?? "").slice(0, 16));
  return { kind: c.kind, title: String(c.title ?? "").slice(0, 80), labels, values, unit: String(c.unit ?? "").slice(0, 12) };
}
