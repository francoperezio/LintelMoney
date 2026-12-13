// Tx3 (TxPipe): the transactions of tx3/stocky.tx3, resolved by a TRP server
// into an unsigned transaction the wallet signs like any other. Which builders
// use it and why the rest do not: ../../spec/tx3.md.
import { Party, Protocol } from "tx3-sdk";

import { bundledTii } from "./blueprint.generated.js";

/** A TRP endpoint and its Demeter key. */
export type Trp = { url: string; key?: string };

/** Demeter's free TRP endpoints, with the public keys trix itself defaults to. */
export const PUBLIC_TRP: Record<string, Trp> = {
  preprod: { url: "https://cardano-preprod.trp-m1.demeter.run", key: "trp1mtg35n2n9lv7yauanfa" },
  preview: { url: "https://cardano-preview.trp-m1.demeter.run", key: "trp1ffyf88ugcyg6j6n3yuh" },
};

/** Hex to the byte array the SDK sends as `Bytes`. */
export const bytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));

/**
 * The SDK sends a top-level `Int` as is, and JSON has no bigint: send decimal strings.
 * Pure; tested in tx3.test.ts.
 */
export function wireArgs(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v]));
}

/** Resolves transaction `tx` with `parties` (name to bech32 address) and `args`. Returns the unsigned CBOR hex. */
export async function resolveTx3(trp: Trp, tx: string, parties: Record<string, string>, args: Record<string, unknown>): Promise<string> {
  if (!bundledTii) throw new Error("No Tx3 protocol bundled: run `just -f off-chain/Justfile tx3`, then rebuild off-chain");
  const builder = Protocol.fromString(bundledTii).client().trpEndpoint(trp.url);
  if (trp.key) builder.withHeader("dmtr-api-key", trp.key);
  for (const [name, address] of Object.entries(parties)) builder.withParty(name, Party.address(address));
  const resolved = await builder.build().tx(tx).args(wireArgs(args)).resolve();
  return resolved.txHex;
}
