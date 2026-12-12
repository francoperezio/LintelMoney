import { describe, expect, it } from "vitest";

import { suggestions, type SessionState } from "./actions";
import { formatUnits, parseUnits, toHoldings } from "./assets";

const POLICY = "ab".repeat(28);
const base: SessionState = { view: "family", installed: true, connected: true, networkId: 0, market: true, pool: true, holder: false, hasStable: false, hasCollateral: false, hasShares: false, lines: [], cards: [] };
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
  it("puts connect first and still lists every task with no wallet", () => {
    expect(ids({ ...base, connected: false })).toEqual(["connect", "verify", "plan", "open", "line", "cards", "repay", "collateral", "close", "assets"]);
  });
  it("family: every task, the ones it cannot do yet disabled with a reason", () => {
    expect(enabled(base)).toEqual(["verify", "plan", "assets"]);
    expect(reason(base, "open")).toBe("Get verified first");
    expect(reason(base, "repay")).toBe("You have no open line");
    expect(reason({ ...base, pool: false, holder: true, hasCollateral: true }, "open")).toMatch(/not created/);
    expect(reason({ ...base, pool: false }, "plan")).toMatch(/not created/);
    expect(ids(base)).not.toContain("faucet");
  });
  it("family with tXAU and enabled: open a line", () => {
    expect(enabled({ ...base, hasCollateral: true, holder: true })).toEqual(["verify", "plan", "open", "assets"]);
  });
  it("family with lines: each task per line; repay only with debt, close only without", () => {
    const state = { ...base, lines: [{ id: "a7a7a7a7", state: "healthy" as const, debt: true }, { id: "b3b3b3b3", state: "liquidatable" as const, debt: false }] };
    expect(enabled(state)).toEqual([
      "verify", "plan", "line:a7a7a7a7", "line:b3b3b3b3", "cards:a7a7a7a7", "cards:b3b3b3b3", "repay:a7a7a7a7",
      "collateral:a7a7a7a7", "collateral:b3b3b3b3", "close:b3b3b3b3", "assets",
    ]);
    expect(reason({ ...base, lines: [{ id: "b3b3b3b3", state: "healthy", debt: false }] }, "repay")).toBe("Nothing to repay");
    expect(reason({ ...base, lines: [{ id: "b3b3b3b3", state: "healthy", debt: true }] }, "close")).toBe("Repay the whole debt first");
  });
  it("card: one pay task per card held; frozen or empty cards stay visible with the reason", () => {
    const card = { ...base, view: "card" as const };
    expect(ids(card)).toEqual(["pay"]);
    expect(reason(card, "pay")).toMatch(/send your address/);
    const held = { ...card, cards: [{ id: "a7a7a7a7", ix: 0, frozen: false, available: true }, { id: "a7a7a7a7", ix: 2, frozen: true, available: false }, { id: "c1c1c1c1", ix: 1, frozen: false, available: false }] };
    expect(enabled(held)).toEqual(["pay:a7a7a7a7:0"]);
    expect(reason(held, "pay:a7a7a7a7:2")).toBe("The owner froze this card");
    expect(reason(held, "pay:c1c1c1c1:1")).toBe("Nothing left to spend right now");
    expect(suggestions(held)[0]).toMatchObject({ label: "Pay with card 1 of line a7a7a7…", ref: { card: "pay", id: "a7a7a7a7", ix: 0 } });
  });
  it("provider: faucet always, deposit with USDrf, withdraw with shares, the market once it exists", () => {
    expect(enabled({ ...base, view: "provider" })).toEqual(["faucet", "market"]);
    expect(enabled({ ...base, view: "provider", hasStable: true, hasShares: true })).toEqual(["faucet", "deposit", "withdraw", "market"]);
    expect(enabled({ ...base, view: "provider", pool: false, hasStable: true })).toEqual(["faucet"]);
  });
  it("issuer and admin: their tasks; create only before the pool exists", () => {
    expect(ids({ ...base, view: "issuer" })).toEqual(["holders", "mint"]);
    expect(ids({ ...base, view: "admin", connected: false })).toEqual(["connect", "create", "settings", "price", "risk", "reserve", "lines", "activity"]);
    expect(enabled({ ...base, view: "admin" })).not.toContain("create");
    expect(enabled({ ...base, view: "admin", pool: false })).toEqual(["create", "settings", "price", "risk", "lines", "activity"]);
  });
});

describe("holdings", () => {
  it("puts ada first and formats quantities", () => {
    const [first, second] = toHoldings([token, ada]);
    expect([first.name, first.display]).toEqual(["ADA", "1,250.5"]);
    expect([second.display, second.policyId]).toEqual(["100,000", POLICY]);
  });
  it("formats and parses amounts", () => {
    expect(formatUnits(1n, 6)).toBe("0.000001");
    expect(formatUnits(2_000_000n, 6)).toBe("2");
    expect(parseUnits("20,000.5", 6)).toBe(20_000_500_000n);
    expect(parseUnits("1.1234567", 6)).toBeNull();
    expect(parseUnits("abc", 6)).toBeNull();
  });
});
