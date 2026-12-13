import { describe, expect, it } from "vitest";
import { bundledTii } from "./blueprint.generated.js";
import { bytes, wireArgs } from "./tx3.js";

describe("tx3", () => {
  it("sends bigints as decimal strings and leaves the rest", () => {
    const b = bytes("ab01");
    expect(wireArgs({ a: 10n ** 20n, b, r: "aa#1" })).toEqual({ a: "100000000000000000000", b, r: "aa#1" });
    expect([...bytes("00ff10")]).toEqual([0, 255, 16]);
  });
  it("bundles the two transactions of stocky.tx3", () => {
    expect(bundledTii).not.toBeNull();
    expect(Object.keys(JSON.parse(bundledTii!).transactions).sort()).toEqual(["deposit", "withdraw"]);
  });
});
