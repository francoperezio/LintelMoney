import { describe, expect, it } from "vitest";

import { suggestions, type SessionState } from "./actions";
import { formatUnits, parseUnits, toHoldings } from "./assets";

const POLICY = "ab".repeat(28);
const base: SessionState = { view: "user", installed: true, connected: true, networkId: 0, market: true, pool: true, holder: false, hasStable: false, hasCollateral: false, hasShares: false, loans: [] };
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
    expect(ids({ ...base, connected: false })).toEqual(["connect", "verify", "borrow", "repay", "add", "take", "assets"]);
  });
  it("user: every task, the ones it cannot do yet disabled with a reason", () => {
    expect(enabled(base)).toEqual(["verify", "assets"]);
    expect(reason(base, "borrow")).toBe("Get verified first");
    expect(reason({ ...base, pool: false, holder: true, hasCollateral: true }, "borrow")).toMatch(/not created/);
    expect(ids(base)).not.toContain("faucet");
  });
  it("user with tXAU and enabled: borrow", () => {
    expect(enabled({ ...base, hasCollateral: true, holder: true })).toEqual(["verify", "borrow", "assets"]);
  });
  it("user with loans: repay and add to each; take collateral only from a loan under the limit", () => {
    const state = { ...base, loans: [{ id: "a7a7a7a7", state: "healthy" as const }, { id: "b3b3b3b3", state: "liquidatable" as const }] };
    expect(enabled(state)).toEqual(["verify", "repay:a7a7a7a7", "repay:b3b3b3b3", "add:a7a7a7a7", "add:b3b3b3b3", "take:a7a7a7a7", "assets"]);
    expect(reason({ ...base, loans: [{ id: "b3b3b3b3", state: "watch" }] }, "take")).toBe("No loan is under the borrow limit");
  });
  it("provider: faucet always, deposit with USDrf, withdraw with shares, the market once it exists", () => {
    expect(enabled({ ...base, view: "provider" })).toEqual(["faucet", "market"]);
    expect(enabled({ ...base, view: "provider", hasStable: true, hasShares: true })).toEqual(["faucet", "deposit", "withdraw", "market"]);
    expect(enabled({ ...base, view: "provider", pool: false, hasStable: true })).toEqual(["faucet"]);
  });
  it("issuer and admin: their tasks; create only before the pool exists", () => {
    expect(ids({ ...base, view: "issuer" })).toEqual(["holders", "mint"]);
    expect(ids({ ...base, view: "admin", connected: false })).toEqual(["connect", "create", "settings", "price", "risk", "reserve", "loans", "activity"]);
    expect(enabled({ ...base, view: "admin" })).not.toContain("create");
    expect(enabled({ ...base, view: "admin", pool: false })).toEqual(["create", "settings", "price", "risk", "loans", "activity"]);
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
