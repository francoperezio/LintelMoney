import { describe, expect, it } from "vitest";

import { chartOf, clean, MAX_DATA, sanitizeAsk, summarize } from "./issuer";
import type { Line, MarketSnapshot } from "./market";

const A = "aa".repeat(28), B = "bb".repeat(28);
const gold = { unit: "g".repeat(10), ticker: "lXAU", decimals: 6 }, silver = { unit: "s".repeat(10), ticker: "lXAG", decimals: 6 };
const line = (owner: string, qty: number, debt: number, state: Line["state"] = "healthy") => ({ ownerKey: owner, collateralQty: BigInt(qty) * 1_000_000n, debt: BigInt(debt) * 1_000_000n, state }) as Line;
const snap = {
  asOf: Date.UTC(2026, 11, 12),
  tokens: { stable: { ticker: "USDrf", decimals: 6, unit: "u" } },
  holders: { current: [A, B, "cc".repeat(28)], pending: null },
  assets: [{ asset: gold, supply: 200_000_000n, held: 0n }, { asset: silver, supply: null, held: 0n }],
  markets: [
    { name: "Gold", collateral: gold, settings: { current: { oracleScale: 1n } }, price: { price: 2_000n, fresh: true }, lines: [line(A, 30, 1000), line(A, 10, 0), line(B, 10, 500, "watch")] },
    { name: "Silver", collateral: silver, settings: { current: { oracleScale: 1n } }, price: null, lines: [line(B, 5, 20, "liquidatable")] },
  ],
} as unknown as MarketSnapshot;

describe("summarize", () => {
  it("adds up each asset from the lines of its markets", () => {
    const s = summarize(snap);
    expect(s).toMatchObject({ asOf: "2026-12-12T00:00:00.000Z", currency: "USDrf", kycHolders: 3, holdersWithLoan: 2 });
    expect(s.assets[0]).toMatchObject({ ticker: "lXAU", name: "Gold", supply: 200, locked: 50, lockedPct: 25, borrowed: 1500, holdersWithLoan: 2, lines: { healthy: 2, watch: 1, liquidatable: 0 }, price: 2000, priceFresh: true });
    expect(s.assets[1]).toMatchObject({ ticker: "lXAG", supply: null, locked: 5, lockedPct: null, borrowed: 20, holdersWithLoan: 1, price: null, priceFresh: false });
  });
  it("passes its own sanitizer unchanged", () => {
    const data = JSON.parse(JSON.stringify(summarize(snap)));
    expect(sanitizeAsk({ question: "How much is locked?", data })).toEqual({ question: "How much is locked?", data });
  });
});

describe("sanitizeAsk", () => {
  it("keeps numbers and short strings only", () => {
    expect(clean({ a: 1, b: "x".repeat(65), c: Infinity, "bad key": 2, d: [1, { e: () => 1, f: "ok" }], g: true })).toEqual({ a: 1, d: [1, { f: "ok" }], g: true });
  });
  it("stops at depth and length", () => {
    expect(clean({ a: { b: { c: { d: { e: 1 } } } } })).toEqual({ a: { b: { c: {} } } });
    expect((clean({ a: Array.from({ length: 50 }, (_, i) => i) }) as { a: number[] }).a).toHaveLength(32);
  });
  it("refuses a missing question, a long one, or oversized data", () => {
    expect(sanitizeAsk({ data: {} })).toEqual({ reason: "Ask a question" });
    expect(sanitizeAsk({ question: "x".repeat(501), data: {} })).toHaveProperty("reason");
    expect(sanitizeAsk({ question: "hi", data: "nope" })).toEqual({ reason: "The data summary is missing" });
    const big = { a: Array.from({ length: 32 }, () => Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`k${i}`, "y".repeat(60)]))) };
    expect(JSON.stringify(clean(big)).length).toBeGreaterThan(MAX_DATA);
    expect(sanitizeAsk({ question: "hi", data: big })).toEqual({ reason: "The data summary is too large" });
  });
});

describe("chartOf", () => {
  it("keeps a drawable chart and drops the rest", () => {
    expect(chartOf({ kind: "bars", title: "Locked", labels: ["lXAU"], values: [50], unit: "%" })).toEqual({ kind: "bars", title: "Locked", labels: ["lXAU"], values: [50], unit: "%" });
    expect(chartOf({ kind: "none", labels: [], values: [] })).toBeNull();
    expect(chartOf({ kind: "line", labels: ["a"], values: ["x"] })).toBeNull();
    expect(chartOf(null)).toBeNull();
  });
});
