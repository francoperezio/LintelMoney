import { describe, expect, it } from "vitest";

import type { Line, MarketColumn, MarketSnapshot } from "./market";
import { lineFor, selfCards, sendSources } from "./send";

const USD = 1_000_000n;
const ME = "aa".repeat(28), KIN = "cc".repeat(28), OTHER = "dd".repeat(28);
const settings = (rateBpsYear: bigint) => ({
  rateBpsYear, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationDiscountBps: 500n,
  oraclePolicy: "", oracleName: "", oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n,
});
const card = (hash: string, limit: bigint, spentNow: bigint, frozen = false) => ({ holder: { kind: "key" as const, hash }, limit, spent: spentNow, periodStart: 0n, frozen, spentNow, available: frozen ? 0n : limit - spentNow });
const line = (id: string, owner: string, cards: ReturnType<typeof card>[], debt = 0n, creditLimit = 1_000n * USD): Line => ({
  ref: `${id}#0`, out: { txHash: id, outputIndex: 0 }, id, borrower: "", ownerKey: owner, debt, collateralQty: 1n * USD, creditLimit, periodMs: 1n,
  value: 0n, ltvBps: 0n, stopPrice: 0n, liquidationPrice: 0n, freeCollateral: 0n, state: "healthy", liquidation: { sale: 0n, toPool: 0n, surplus: 0n, shortfall: 0n },
  cards, datum: { id, owner: { kind: "key", hash: owner }, borrower: "", debtNorm: 0n, collateralQty: 1n * USD, creditLimit, periodMs: 1n, cards, lovelace: 0n },
});
const col = (ix: number, ticker: string, rate: bigint, lines: Line[], over: Partial<MarketColumn> = {}): MarketColumn => ({
  ix, ticker, name: ticker, collateral: { ticker, decimals: 6, unit: `c${ix}` }, share: { ticker: "s", decimals: 6, unit: `s${ix}` },
  settings: { current: settings(rate), pending: null }, pool: { cash: 10_000n * USD, rateBpsYear: rate } as never,
  price: { price: 2_000n * USD, created: 0, expiry: 1, fresh: true }, lines, shares: 0n, source: null, ...over,
});
const snap = (markets: MarketColumn[], holder = true, held: bigint[] = [1n * USD, 0n, 0n]): MarketSnapshot => ({
  asOf: 0, tokens: { stable: { ticker: "USDrf", decimals: 6, unit: "u" }, collateral: markets[0]!.collateral, share: markets[0]!.share },
  settings: markets[0]!.settings, pool: markets[0]!.pool, price: markets[0]!.price, lines: markets[0]!.lines, markets,
  holders: { current: [], pending: null },
  assets: markets.map((m, i) => ({ asset: { unit: m.collateral.unit } as never, supply: null, held: held[i] ?? 0n })),
  wallet: { address: "addr_test1me", keyHash: ME, roles: { issuer: false, operator: false, holder }, stable: 0n, collateral: 0n, shares: 0n },
});
const keys = (s: MarketSnapshot, amount: bigint) => sendSources(s, amount).map((x) => [x.key, x.disabled ?? "ok"]);

describe("sendSources", () => {
  it("allowances first, then the wallet's lines, then a lock option per market where the wallet has no line", () => {
    const theirs = line("t1", KIN, [card(OTHER, 100n * USD, 0n), card(ME, 300n * USD, 250n * USD)]);
    const mine = line("m1", ME, [card(KIN, 100n * USD, 0n)]);
    // One line per asset: the wallet owns m1 on lXAG, so lXAG offers that line and no second lock.
    const s = snap([col(0, "lXAU", 800n, [theirs]), col(1, "lXAG", 500n, [mine]), col(2, "lBRKB", 600n, [], { pool: null })]);
    expect(keys(s, 100n * USD)).toEqual([
      ["allowance:t1:1", "50 USDrf left this month"],
      ["line:m1", "ok"],
      ["lock:0", "ok"],
    ]);
    const lock = sendSources(s, 100n * USD).find((x) => x.key === "lock:0");
    // 100 USDrf at a 50% target on gold at 2,000: 0.1 lXAU.
    expect(lock).toMatchObject({ kind: "lock", qty: 100_000n, held: USD, rateBps: 800n });
  });
  it("the owner's line sends in one step only through their own unfrozen allowance with room", () => {
    const own = (cards: ReturnType<typeof card>[]) => sendSources(snap([col(0, "lXAU", 800n, [line("m1", ME, cards)])]), 100n * USD)[0];
    expect(own([])).toMatchObject({ kind: "line", self: null });
    expect(own([card(ME, 50n * USD, 0n)])).toMatchObject({ self: null });
    expect(own([card(ME, 50n * USD, 0n, true)])).toMatchObject({ self: null });
    expect(own([card(KIN, 1n, 0n), card(ME, 200n * USD, 0n)])).toMatchObject({ self: 1 });
    expect(own(Array.from({ length: 8 }, () => card(KIN, 1n, 0n))).disabled).toMatch(/8 allowances in use/);
  });
  it("sources the wallet cannot use now stay listed with the reason", () => {
    const stale = col(0, "lXAU", 800n, [line("m1", ME, [], 950n * USD)], { price: { price: 2_000n * USD, created: 0, expiry: 1, fresh: false } });
    expect(keys(snap([stale], false), 100n * USD)).toEqual([["line:m1", "Price is stale: spending paused"]]);
    expect(keys(snap([col(0, "lXAU", 800n, [])], false), 100n * USD)).toEqual([["lock:0", "The issuer has not enabled your wallet"]]);
    const owes = col(0, "lXAU", 800n, [line("m1", ME, [], 1_350n * USD, 1_400n * USD)]);
    expect(keys(snap([owes]), 100n * USD)[0]).toEqual(["line:m1", "50 USDrf can be drawn now: add collateral in Manage my line"]);
    const frozen = col(0, "lXAU", 800n, [line("t1", KIN, [card(ME, 300n * USD, 0n, true)])]);
    expect(keys(snap([frozen]), 1n)[0]).toEqual(["allowance:t1:0", "Frozen by the owner"]);
  });
  it("past its limit, the owner's line is raised in step 1 as far as the collateral allows", () => {
    // 1 lXAU at 2,000 and a 70% max LTV: the collateral carries 1,400; the limit is 100.
    const s = snap([col(0, "lXAU", 800n, [line("m1", ME, [card(ME, 100n * USD, 0n)], 0n, 100n * USD)])]);
    expect(sendSources(s, 150n * USD)[0]).toMatchObject({ kind: "line", raise: 151n * USD, disabled: undefined });
    expect(sendSources(s, 1_500n * USD)[0]).toMatchObject({ raise: null, disabled: "1,400 USDrf can be drawn now: add collateral in Manage my line" });
  });
  it("a lock is sized to the line, at least the amount", () => {
    const s = snap([col(0, "lXAU", 800n, [])]);
    expect(sendSources(s, 100n * USD, 200n * USD)[0]).toMatchObject({ qty: 200_000n });
  });
});

describe("selfCards", () => {
  it("adds the owner's allowance for the line's limit (at least the amount), or raises and unfreezes the one they have", () => {
    expect(selfCards(line("m1", ME, [card(KIN, 5n, 0n)]), ME, 100n)).toMatchObject({ ix: 1, cards: [{ holder: { hash: KIN } }, { holder: { kind: "key", hash: ME }, limit: 1_000n * USD, spent: 0n, frozen: false }] });
    expect(selfCards(line("m1", ME, [], 0n, 50n), ME, 100n)?.cards[0]?.limit).toBe(100n);
    expect(selfCards(line("m1", ME, [card(ME, 50n, 30n, true)]), ME, 100n)).toMatchObject({ ix: 0, cards: [{ limit: 130n, frozen: false }] });
    expect(selfCards(line("m1", ME, [card(ME, 500n, 30n)]), ME, 100n)?.cards[0]?.limit).toBe(500n);
    expect(selfCards(line("m1", ME, Array.from({ length: 8 }, () => card(KIN, 1n, 0n))), ME, 1n)).toBeNull();
  });
});

describe("lineFor", () => {
  it("rounds the line up to a whole dollar and adds one, so the rounded-up debt still fits", () => {
    expect(lineFor(100n * USD, 0n, 6)).toBe(101n * USD);
    expect(lineFor(100_500_000n, 0n, 6)).toBe(102n * USD);
    expect(lineFor(100n * USD, 500n * USD, 6)).toBe(501n * USD);
  });
});
