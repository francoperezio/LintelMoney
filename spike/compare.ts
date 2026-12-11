// Koios (no key) vs Demeter (Blockfrost-compatible, key in the hostname): same reads, timed.
import { BlockfrostProvider, mConStr0, mint } from "@meshsdk/core";
import { build, dep, hex, loadWallet, provider as koios, script } from "./lib";

const KEY = (process.env.DEMETER_API_KEY ?? "").trim();
const demeter = new BlockfrostProvider(`https://${KEY}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`);
const clean = (e: unknown) => String((e as Error)?.message ?? JSON.stringify(e)).replaceAll(KEY, "***").slice(0, 160);
const me = await loadWallet();
const built = await build(me, [mint.plutus({ script: script("probe", [hex("stocky-spike-d1")]), redeemer: { data: mConStr0([]) }, assets: { [hex("probe")]: 1n } })]);
const known = dep.txs["token-1-mint"].hash;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ops: Record<string, (p: any) => Promise<unknown>> = {
  walletUtxos: async (p) => (await p.fetchAddressUTxOs(me.address)).length,
  plbUtxos: async (p) => (await p.fetchAddressUTxOs(dep.ownerPlb)).map((u: any) => u.output.amount.length).join(","),
  protocolParams: async (p) => { const x = await p.fetchProtocolParameters(); return `${x.maxTxExMem}/${x.maxTxExSteps}/${x.maxTxSize}`; },
  costModels: async (p) => (await p.fetchCostModels()).map((m: number[]) => m.length).join(","),
  evaluateTx: async (p) => JSON.stringify((await p.evaluateTx(built.tx)).map((r: any) => r.budget)),
  txInfo: async (p) => (await p.fetchTxInfo(known)).slot,
  txUtxos: async (p) => (await p.fetchUTxOs(known)).length,
  tipSlot: async (p) => (await p.fetchLatestBlock()).slot,
};
for (const [name, op] of Object.entries(ops)) {
  const row: string[] = [name.padEnd(15)];
  for (const [who, p] of [["koios", koios], ["demeter", demeter]] as const) {
    const t = Date.now();
    try { row.push(`${who}: ${String(await op(p)).slice(0, 60)} (${Date.now() - t} ms)`); }
    catch (e) { row.push(`${who}: FAIL ${clean(e)} (${Date.now() - t} ms)`); }
  }
  console.log(row.join(" | "));
}
process.exit(0);
