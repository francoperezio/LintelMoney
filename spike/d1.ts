// Question 1: KoiosProvider (no token) with Mesh 2.0.1 on preprod.
import { mConStr0, mint } from "@meshsdk/core";
import { ada, build, builder, dep, hex, loadWallet, lovelaceOf, provider, report, save, script, send, utxosOf } from "./lib";

const SEND = process.argv.includes("--send");
const me = await loadWallet();

const utxos = await utxosOf(me.address);
console.log("address", me.address);
console.log("balance", ada(lovelaceOf(utxos)), "in", utxos.length, "UTxOs; tokens:", utxos.flatMap((u) => u.output.amount).filter((a) => a.unit !== "lovelace").length);

const pp = await provider.fetchProtocolParameters();
const cm = await provider.fetchCostModels();
console.log("params epoch", pp.epoch, { maxTxSize: pp.maxTxSize, maxTxExMem: pp.maxTxExMem, maxTxExSteps: pp.maxTxExSteps, minFeeA: pp.minFeeA, minFeeB: pp.minFeeB, keyDeposit: pp.keyDeposit, coinsPerUtxoSize: pp.coinsPerUtxoSize, priceMem: pp.priceMem, priceStep: pp.priceStep });
console.log("cost models", cm.map((m) => m.length));

// A script transaction: mint one token under the anyone-can-mint probe policy.
const probe = script("probe", [hex("stocky-spike-d1")]);
const parts = [mint.plutus({ script: probe, redeemer: { data: mConStr0([]) }, assets: { [hex("probe")]: 1n } })];
const built = await build(me, parts);
console.log("local (Scalus) evaluation", JSON.stringify(report(built)));
try {
  console.log("Koios /ogmios evaluation ", JSON.stringify(await provider.evaluateTx(built.tx)));
} catch (e) { console.log("Koios evaluateTx FAILED:", JSON.stringify(e).slice(0, 600)); }
try {
  const viaKoios = await builder(provider).build(parts, { payer: { changeAddress: me.address, utxos } });
  console.log("built with Koios as evaluator", JSON.stringify(report(viaKoios)));
} catch (e) { console.log("build with Koios evaluator FAILED:", String((e as Error).message ?? e).slice(0, 600)); }

if (!SEND) { console.log("dry run: nothing sent (pass --send)"); process.exit(0); }
dep.startBalance ??= lovelaceOf(utxos).toString();
dep.wallet = me.address; dep.probePolicy = probe.hash; save();
const hash = await send(me, "d1-probe-mint", built);
console.log("fetchTxInfo", JSON.stringify(await provider.fetchTxInfo(hash)));
const outs = await provider.fetchUTxOs(hash);
console.log("fetchUTxOs", outs.length, "outputs; datum fields:", JSON.stringify(outs.map((o) => [o.output.plutusData ?? null, o.output.dataHash ?? null])));
await new Promise<void>((res) => provider.onTxConfirmed(hash, () => { console.log("onTxConfirmed fired"); res(); }, 60));
process.exit(0);
