import { describe, expect, it } from "vitest";

import { suggestions, type SessionState } from "./actions";
import { formatUnits, marketHoldings, parseUnits, toHoldings } from "./assets";

const POLICY = "ab".repeat(28);
const base: SessionState = { view: "user", installed: true, connected: true, networkId: 0, market: true, pool: true, holder: false, issuer: false, assets: [{ unit: `${POLICY}74584155`, ticker: "tXAU" }], hasStable: false, hasCollateral: false, hasShares: false, ticker: "tXAU", free: "0", line: null, cards: [] };
const ada = { unit: "lovelace", quantity: "1250500000" };
const token = { unit: POLICY + "74584155", quantity: "100000" };
const ids = (state: SessionState) => suggestions(state).map((s) => s.id);

describe("suggestions", () => {
  const enabled = (state: SessionState) => suggestions(state).filter((s) => !(s.kind === "card" && s.disabled)).map((s) => s.id);
  const reason = (state: SessionState, id: string) => { const s = suggestions(state).find((x) => x.id === id); return s?.kind === "card" ? s.disabled : undefined; };
  it("offers only the wallet while there is no market", () => {
    expect(ids({ ...base, market: false, connected: false, installed: false })).toEqual(["install"]);
    expect(ids({ ...base, market: false })).toEqual([]);
  });
  it("only warns on the wrong network", () => {
    expect(ids({ ...base, networkId: 1, hasStable: true })).toEqual(["network"]);
  });
  it("offers only the wallet, and no task, while none is connected", () => {
    expect(ids({ ...base, connected: false })).toEqual(["connect"]);
    expect(ids({ ...base, view: "admin", connected: false, installed: false })).toEqual(["install"]);
  });
  it("user with no line and no allowance: every task, the ones it cannot do yet disabled with a reason", () => {
    expect(enabled(base)).toEqual(["plan"]);
    expect(ids(base)).toEqual(["plan", "pay"]);
    expect(reason(base, "pay")).toMatch(/No allowance for this wallet yet: send your address/);
    expect(reason({ ...base, pool: false }, "plan")).toMatch(/not created/);
    expect(ids(base)).not.toContain("faucet");
  });
  it("user with tXAU and enabled: one task opens a line, the plan first", () => {
    expect(suggestions({ ...base, hasCollateral: true, holder: true })[0]).toMatchObject({ label: "Open a line", ref: { card: "plan" } });
  });
  it("user with a line: the line's tasks, each with its note or why it is off", () => {
    const line = { id: "a7a7a7a7", state: "healthy" as const, debt: true, owed: "225.74", limit: "1,000", cards: 3, takeOut: "0.28" };
    const state = { ...base, hasCollateral: true, free: "11", line };
    expect(ids(state)).toEqual(["repay", "cards", "collateral", "take", "limit", "close"]);
    expect(enabled(state)).toEqual(["repay", "cards", "collateral", "take", "limit"]);
    expect(suggestions(state)[0]).toMatchObject({ label: "Repay", note: "225.74 owed", primary: true, ref: { card: "repay", id: "a7a7a7a7" } });
    expect(suggestions(state)[3]).toMatchObject({ note: "up to 0.28 and keep the limit", ref: { card: "collateral", fill: { take: "0.28" } } });
    expect(suggestions(state)[1]).toMatchObject({ label: "Give an allowance", note: "3 of 8 used" });
    expect(reason(state, "close")).toBe("Repay everything first");
    const both = { ...state, cards: [{ id: "c1c1c1c1", ix: 0, frozen: false, available: true }] };
    expect(ids(both)).toEqual(["repay", "cards", "collateral", "take", "limit", "close", "pay:c1c1c1c1:0"]);
    const paid = { ...base, line: { ...line, debt: false, cards: 8, takeOut: "0" } };
    expect(enabled(paid)).toEqual(["limit", "close"]);
    expect(reason(paid, "repay")).toBe("Nothing owed");
    expect(reason(paid, "cards")).toBe("8 allowances at most");
    expect(reason(paid, "collateral")).toBe("No tXAU in your wallet");
    expect(suggestions(paid)[0]).toMatchObject({ primary: false });
  });
  it("user holding allowances: one pay task per allowance; frozen or empty ones stay visible with the reason", () => {
    const held = { ...base, cards: [{ id: "a7a7a7a7", ix: 0, frozen: false, available: true }, { id: "a7a7a7a7", ix: 2, frozen: true, available: false }, { id: "c1c1c1c1", ix: 1, frozen: false, available: false }] };
    expect(ids(held)).toEqual(["plan", "pay:a7a7a7a7:0", "pay:a7a7a7a7:2", "pay:c1c1c1c1:1"]);
    expect(enabled(held)).toEqual(["plan", "pay:a7a7a7a7:0"]);
    expect(reason(held, "pay:a7a7a7a7:2")).toBe("The owner froze this allowance");
    expect(reason(held, "pay:c1c1c1c1:1")).toBe("Nothing left to spend right now");
    expect(suggestions(held)[1]).toMatchObject({ label: "Pay with allowance 1 of line a7a7a7…", ref: { card: "pay", id: "a7a7a7a7", ix: 0 } });
  });
  it("provider: faucet always, deposit with USDrf once a pool exists, withdraw with shares", () => {
    expect(ids({ ...base, view: "provider" })).toEqual(["faucet", "deposit", "withdraw"]);
    expect(enabled({ ...base, view: "provider" })).toEqual(["faucet"]);
    expect(enabled({ ...base, view: "provider", hasStable: true, hasShares: true })).toEqual(["faucet", "deposit", "withdraw"]);
    expect(enabled({ ...base, view: "provider", pool: false, hasStable: true })).toEqual(["faucet"]);
    expect(reason({ ...base, view: "provider" }, "withdraw")).toBe("You hold no shares of any market");
  });
  it("admin: its tasks; create only before the pool exists", () => {
    expect(ids({ ...base, view: "admin" })).toEqual(["create", "settings", "price", "risk", "reserve", "lines", "activity"]);
    expect(enabled({ ...base, view: "admin" })).not.toContain("create");
    expect(enabled({ ...base, view: "admin", pool: false })).toEqual(["create", "settings", "price", "risk", "lines", "activity"]);
  });
});

describe("issuer", () => {
  const ag = { unit: `${"cd".repeat(28)}744147`, ticker: "tAG" };
  const issuer = { ...base, view: "issuer" as const, assets: [...base.assets, ag] };
  it("lists the issuer's tasks, then mint and transfer per asset", () => {
    expect(ids({ ...issuer, issuer: true })).toEqual(["asset", "holders", `mint:${POLICY}74584155`, `transfer:${POLICY}74584155`, `mint:${ag.unit}`, `transfer:${ag.unit}`]);
    expect(suggestions({ ...issuer, issuer: true })[4]).toMatchObject({ label: "Mint tAG", ref: { card: "mint", id: ag.unit } });
    expect(suggestions({ ...issuer, issuer: true }).every((s) => s.kind === "card" && !s.disabled)).toBe(true);
  });
  it("shows another wallet every task, disabled until it connects the issuer key", () => {
    const shown = suggestions(issuer);
    expect(shown).toHaveLength(6);
    expect(shown.every((s) => s.kind === "card" && s.disabled === "Connect the issuer wallet")).toBe(true);
  });
});

describe("holdings", () => {
  it("puts ada first and formats quantities", () => {
    const [first, second] = toHoldings([token, ada]);
    expect([first.name, first.display]).toEqual(["ADA", "1,250.5"]);
    expect([second.display, second.policyId]).toEqual(["100,000", POLICY]);
  });
  it("shows only ada and the tokens the market knows", () => {
    const other = { unit: POLICY + "4c544c", quantity: "5" };
    const shown = marketHoldings(toHoldings([token, other, ada]), [token.unit]);
    expect(shown.map((h) => h.unit)).toEqual(["lovelace", token.unit]);
  });
  it("formats and parses amounts", () => {
    expect(formatUnits(1n, 6)).toBe("0.000001");
    expect(formatUnits(2_000_000n, 6)).toBe("2");
    expect(parseUnits("20,000.5", 6)).toBe(20_000_500_000n);
    expect(parseUnits("1.1234567", 6)).toBeNull();
    expect(parseUnits("abc", 6)).toBeNull();
  });
});
