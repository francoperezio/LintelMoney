import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, OfflineFetcher, output, type UTxO } from "@meshsdk/core";

import { type Deployment, NO_COLLATERAL, refKey, scriptCollateral, Stocky } from "./lending.js";

// The collateral of every transaction that runs a script, and the wallet a build sees right after
// another transaction. Built offline: mintUsdrf runs the faucet script, evaluated locally.

const dep = JSON.parse(readFileSync(new URL("../../deployments/preprod.json", import.meta.url), "utf8")) as Deployment;
const address = "addr_test1qrkhm507pgkclkf7huz2vtnnnx63aq9yc8uygmzqxrlj2uwswd8hdxw7lrzygsqqn0rn95rytg2r5t2zrpwf792xlzkshwgvkd";
const FOREIGN = `d0e8da${"11".repeat(25)}544f4b`;
const USDRF = dep.summary!.usdrfUnit as string;
const utxo = (n: number, lovelace: number, tokens: Record<string, string> = {}): UTxO => ({
  input: { txHash: n.toString(16).padStart(64, "a"), outputIndex: 0 },
  output: { address, amount: [{ unit: "lovelace", quantity: String(lovelace) }, ...Object.entries(tokens).map(([unit, quantity]) => ({ unit, quantity }))] },
});
const key = (u: UTxO) => refKey(u.input);
const built = (b: unknown) => b as { txHash: string; inputs: { txHash: string; outputIndex: number }[]; outputs: { txHash: string; outputIndex: number; address: string }[]; collateral?: { inputs: { txHash: string; outputIndex: number }[] } };

/** A Stocky over a wallet that always answers `utxos`, as a late provider does, and a provider that accepts anything. */
function stocky(utxos: UTxO[], aside?: UTxO[], at = address) {
  const fetcher = new OfflineFetcher("preprod");
  fetcher.addProtocolParameters({ ...DEFAULT_PROTOCOL_PARAMETERS, epoch: 0 } as never);
  fetcher.addUTxOs(utxos);
  const provider = Object.assign(fetcher, {
    fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
    submitTx: async () => "00".repeat(32),
  });
  const wallet = { getChangeAddress: async () => at, getUtxos: async () => utxos, signTx: async (tx: string) => tx, ...(aside && { getCollateral: async () => aside }) };
  return new Stocky({ deployment: dep, provider: provider as never, network: "preprod", wallet });
}

describe("scriptCollateral", () => {
  const withTokens = [utxo(1, 1_305_930, { [FOREIGN]: "5" }), utxo(2, 25_000_000, { [USDRF]: "1000" })];
  it("takes the UTxO that holds ADA alone", () => {
    const pure = utxo(3, 5_000_000);
    expect(scriptCollateral([...withTokens, pure])).toBe(pure);
  });
  it("takes the smallest one of 5 ADA or more, so the larger ones pay", () => {
    const five = utxo(4, 5_000_000);
    expect(scriptCollateral([utxo(3, 30_000_000), five, utxo(5, 4_999_999)])).toBe(five);
  });
  it("prefers the one the wallet sets aside", () => {
    const aside = utxo(6, 5_000_000);
    expect(scriptCollateral([utxo(3, 5_000_000)], [aside])).toBe(aside);
  });
  it("finds none in a wallet whose UTxOs all hold tokens or too little", () => {
    expect(scriptCollateral([...withTokens, utxo(5, 4_999_999)])).toBeNull();
  });
});

describe("build", () => {
  it("puts up the ADA-only UTxO as collateral and does not spend it", async () => {
    const pure = utxo(3, 5_000_000);
    const b = built(await stocky([utxo(1, 1_305_930, { [FOREIGN]: "5" }), utxo(2, 25_000_000, { [USDRF]: "1000" }), pure]).mintUsdrf(1_000_000n));
    expect(b.collateral!.inputs.map(refKey)).toEqual([key(pure)]);
    expect(b.inputs.map(refKey)).not.toContain(key(pure));
  });
  it("puts up what the wallet sets aside", async () => {
    const aside = utxo(6, 5_000_000);
    const b = built(await stocky([utxo(2, 25_000_000), utxo(3, 5_000_000)], [aside]).mintUsdrf(1_000_000n));
    expect(b.collateral!.inputs.map(refKey)).toEqual([key(aside)]);
  });
  it("spends the collateral too when nothing else can pay", async () => {
    const only = utxo(3, 30_000_000);
    const b = built(await stocky([only]).mintUsdrf(1_000_000n));
    expect(b.collateral!.inputs.map(refKey)).toEqual([key(only)]);
    expect(b.inputs.map(refKey)).toEqual([key(only)]);
  });
  it("says so when no UTxO holds ADA alone", async () => {
    await expect(stocky([utxo(1, 1_305_930, { [FOREIGN]: "5" }), utxo(2, 25_000_000, { [USDRF]: "1000" })]).mintUsdrf(1_000_000n)).rejects.toThrow(NO_COLLATERAL);
  });
  it("asks no collateral of a transaction without scripts", async () => {
    const s = stocky([utxo(2, 25_000_000, { [USDRF]: "1000" })]);
    expect(built(await s.build("pay", [output({ address, value: { lovelace: 2_000_000n } })] as never)).collateral).toBeUndefined();
  });
  it("after a send, leaves alone what it spent and spends its change, though the wallet still lists the old UTxOs", async () => {
    // Its own address and last in the file: what is sent here stays for the builds that follow in this process.
    const other = "addr_test1qz8l9jlxvpzrs6zv6flwnts7znlnavqncp43mvywmysxxf3cv44f3laglfu695hkdr35n7j5nhsddc6y50y3txuxqx7swznv9g";
    const at = (u: UTxO): UTxO => ({ ...u, output: { ...u.output, address: other } });
    const paying = at(utxo(7, 25_000_000)), pure = at(utxo(8, 5_000_000));
    const s = stocky([paying, pure], undefined, other);
    const first = await s.mintUsdrf(1_000_000n);
    expect(built(first).inputs.map(refKey)).toEqual([key(paying)]);
    await s.send(first);
    const second = built(await s.mintUsdrf(1_000_000n));
    expect(second.inputs.map(refKey)).not.toContain(key(paying));
    expect(second.inputs.every((i) => i.txHash === built(first).txHash)).toBe(true);
    expect(second.collateral!.inputs.map(refKey)).toEqual([key(pure)]);
    // Any address read comes after it too: the wallet's own, as the pool's or a line's would.
    expect((await s.at(other)).map(key).sort()).toEqual([key(pure), ...built(first).outputs.filter((o) => o.address === other).map(refKey)].sort());
  });
});
