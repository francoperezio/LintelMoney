import { describe, expect, it } from "vitest";
import { labelOf, movement, netOf, type TxUtxos } from "./activity";

const ME = "addr_test1me", POOL = "addr_test1pool", USD = "usd.unit";
const utxos = (inMe: string, outMe: string): TxUtxos => ({
  inputs: [{ address: ME, amount: [{ unit: "lovelace", quantity: "5000000" }, { unit: USD, quantity: inMe }] }, { address: POOL, amount: [{ unit: USD, quantity: "900" }] }],
  outputs: [{ address: ME, amount: [{ unit: USD, quantity: outMe }] }, { address: POOL, amount: [{ unit: USD, quantity: "1000" }] }],
});

describe("activity", () => {
  it("reads the label in both forms", () => {
    expect(labelOf([{ label: "674", json_metadata: { msg: ["stocky", "repay"] } }])).toBe("repay");
    expect(labelOf([{ label: "674", json_metadata: { msg: "stocky deposit" } }])).toBe("deposit");
    expect(labelOf([{ label: "674", json_metadata: { msg: ["hello"] } }])).toBeNull();
    expect(labelOf(null)).toBeNull();
  });
  it("nets the token for the address", () => {
    expect(netOf(utxos("300", "200"), ME, USD)).toBe(-100n);
    expect(netOf(null, ME, USD)).toBe(0n);
  });
  it("names a movement", () => {
    const tx = { tx_hash: "ab", block_time: 1_700_000_000 };
    const pay = movement(tx, [{ label: "674", json_metadata: { msg: ["stocky", "repay"] } }], utxos("300", "200"), ME, USD);
    expect(pay).toEqual({ hash: "ab", time: 1_700_000_000_000, label: "repay", title: "Paid", net: -100n });
    expect(movement(tx, [{ label: "674", json_metadata: { msg: ["stocky", "spend"] } }], utxos("0", "50"), ME, USD).title).toBe("Received from a line");
    expect(movement(tx, null, utxos("0", "50"), ME, USD).title).toBe("Received");
  });
});
