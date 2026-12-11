// Questions 2 and 3: the mark inside the collateral UTxO, and the budget of a loan-shaped tx.
// Resumable by label through deployment.json. Every tx is evaluated locally (Scalus, inside build)
// and again by Koios /ogmios before it is sent.
import { addressToData, baseSpendRedeemer, credentialToData, nftNameFromRef, transferAct, withdrawalIndexOf } from "@contracts-library/meshjs";
import { guard, mConStr0, mConStr1, mint, output, referenceInput, resolveDataHash, serializeData, spend, type PartsInput, type UTxO } from "@meshsdk/core";
import { build, dep, hex, loadWallet, lovelaceOf, provider, report, save, send, sleep, utxosOf } from "./lib";
import { addr, refs, TOKEN_NAME, unit, utxoWith, w0, world } from "./world";

const me = await loadWallet();
const w = world(me);
const { core } = w;
const TOKEN = w.policy + TOKEN_NAME;
const QTY = "1000000";
const pp = await provider.fetchProtocolParameters();
const LIMIT = { mem: Number(pp.maxTxExMem), steps: Number(pp.maxTxExSteps), size: pp.maxTxSize };
type Ctx = { referenceInput: (u: UTxO) => number; output: (l: string) => number };
const key = (u: UTxO) => `${u.input.txHash}#${u.input.outputIndex}`;
const sortRefs = (us: UTxO[]) => [...us].sort((a, b) => (a.input.txHash === b.input.txHash ? a.input.outputIndex - b.input.outputIndex : a.input.txHash < b.input.txHash ? -1 : 1));
const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;

// The withdrawals of every transfer here: PLG, core transfer, module transfer, market.
const wdrlIdx = withdrawalIndexOf([core.programmableLogicGlobalHash, core.transferHash, w.modTransfer.hash, w.market.hash].map((hash) => ({ hash, isScript: true })), { hash: core.programmableLogicGlobalHash, isScript: true });
const TokenExists = (i: number) => mConStr0([i]);
const TokenDoesNotExist = (i: number) => mConStr1([i]);
const plbSpend = (utxo: UTxO, params: UTxO, datum: "inline" | "none") =>
  spend.plutus({ utxo, script: core.programmableLogicBase, datum, label: "PLB spend", redeemer: { data: ((tx: Ctx) => baseSpendRedeemer(tx.referenceInput(params), wdrlIdx)) as never } });

// A LoanDatum as in the ticket, padded to the size asked for (~250 bytes).
const loanDatum = (id: string) => mConStr0([id, addressToData(me.address), credentialToData({ kind: "key", hash: me.keyHash }), 66_000_000_000, 3_905_753_425, 1_797_000_000_000, 100_000_000_000, 1000, 3_500_000, mConStr0([1_797_259_200_000]), "00".repeat(40)]);

async function run(label: string, parts: PartsInput, expectFirst?: UTxO) {
  const built = await build(me, parts);
  if (expectFirst && `${built.inputs[0].txHash ?? built.inputs[0].input?.txHash}#${built.inputs[0].outputIndex ?? built.inputs[0].input?.outputIndex}` !== key(expectFirst)) throw new Error(`${label}: first input is not the one the mark was named after`);
  const r = report(built);
  for (const x of r.rows) console.log(`   ${x.tag.padEnd(6)} #${x.index} ${String(x.label).padEnd(22)} mem ${String(x.mem).padStart(8)} (${pct(x.mem, LIMIT.mem)})  cpu ${String(x.steps).padStart(11)} (${pct(x.steps, LIMIT.steps)})`);
  console.log(`   TOTAL mem ${r.mem} of ${LIMIT.mem} (${pct(r.mem, LIMIT.mem)})  cpu ${r.steps} of ${LIMIT.steps} (${pct(r.steps, LIMIT.steps)})  size ${r.size} of ${LIMIT.size} (${pct(r.size, LIMIT.size)})  fee ${r.fee}`);
  const remote = await provider.evaluateTx(built.tx);
  const rm = remote.reduce((s, x) => s + Number(x.budget.mem), 0), rs = remote.reduce((s, x) => s + Number(x.budget.steps), 0);
  console.log(`   Koios /ogmios: mem ${rm} cpu ${rs} ${rm === r.mem && rs === r.steps ? "(same as local)" : "(DIFFERENT from local)"}`);
  const hash = await send(me, label, built);
  dep.txs[label].rows = r.rows; dep.txs[label].limits = LIMIT; save();
  await sleep(8000);
  return hash;
}

/** Owner -> loan address, minting the mark into the same output. `loan` adds the pool and the two settings. */
async function ida(label: string, loan: boolean) {
  if (dep.txs[label]) return console.log(`· ${label} already done`);
  const { params, node } = await refs(w);
  const collateral = await utxoWith(w.ownerPlb, TOKEN);
  const fuel = (await utxosOf(me.address)).sort((a, b) => Number(lovelaceOf([b]) - lovelaceOf([a])))[0];
  const pool = loan ? await utxoWith(w.poolAddr, "lovelace") : undefined;
  const first = sortRefs([collateral, fuel, ...(pool ? [pool] : [])])[0];
  const id = nftNameFromRef(first.input);
  const datum = loanDatum(id);
  console.log(`${label}: mark ${id.slice(0, 16)}…, loan datum ${serializeData(datum).length / 2} bytes`);
  const action = loan ? ((tx: Ctx) => mConStr1([tx.output("pool"), tx.output("loan")])) : unit;
  await run(label, [
    guard.pubKey({ keyHash: me.keyHash }),
    spend.pubKey({ utxo: fuel }),
    plbSpend(collateral, params, "none"),
    w0(core.programmableLogicGlobal, transferAct(), "PLG"),
    w0(core.transfer, ((tx: Ctx) => mConStr0([[TokenExists(tx.referenceInput(node!))]])) as never, "core transfer"),
    w0(w.modTransfer, unit, "module transfer"),
    w0(w.market, action as never, "market withdraw"),
    mint.plutus({ script: w.market, redeemer: { data: unit }, assets: { [id]: 1n }, label: "market mint" }),
    output({ label: "loan", address: w.loanAddr, value: [{ unit: "lovelace", quantity: "3500000" }, { unit: TOKEN, quantity: QTY }, { unit: w.market.hash + id, quantity: "1" }], datum: { type: "inline", data: datum } }),
    referenceInput({ utxo: params }), referenceInput({ utxo: node! }),
    ...(loan ? [
      spend.plutus({ utxo: pool!, script: w.market, datum: "inline", redeemer: { data: unit }, label: "market spend (pool)" }),
      output({ label: "pool", address: w.poolAddr, value: pool!.output.amount, datum: { type: "inline", data: mConStr0([0, 0]) } }),
      referenceInput({ utxo: await utxoWith(addr(w.probe.hash), w.probe.hash + hex("market")) }),
      referenceInput({ utxo: await utxoWith(addr(w.probe.hash), w.probe.hash + hex("issuer")) }),
    ] : []),
  ], first);
}

/** Loan address -> owner, burning the mark. The mark's policy needs a TokenDoesNotExist proof. */
async function vuelta(label: string) {
  if (dep.txs[label]) return console.log(`· ${label} already done`);
  const { params, node, origin } = await refs(w);
  const loanUtxo = await utxoWith(w.loanAddr, TOKEN);
  const markUnit = loanUtxo.output.amount.find((a) => a.unit.startsWith(w.market.hash))!.unit;
  // Covering node of the mark's policy: origin ("" .. token) or the token node (token .. ff).
  const markFirst = w.market.hash < w.policy;
  const covering = markFirst ? origin : node!;
  console.log(`${label}: mark policy ${w.market.hash.slice(0, 8)}… ${markFirst ? "<" : ">"} token policy ${w.policy.slice(0, 8)}…, covering node = ${markFirst ? "origin" : "token node"}`);
  const proofs = (tx: Ctx) => {
    const dne = TokenDoesNotExist(tx.referenceInput(covering)), ex = TokenExists(tx.referenceInput(node!));
    return mConStr0([markFirst ? [dne, ex] : [ex, dne]]);
  };
  await run(label, [
    plbSpend(loanUtxo, params, "inline"),
    w0(core.programmableLogicGlobal, transferAct(), "PLG"),
    w0(core.transfer, proofs as never, "core transfer"),
    w0(w.modTransfer, unit, "module transfer"),
    w0(w.market, unit, "market withdraw"),
    mint.plutus({ script: w.market, redeemer: { data: unit }, assets: { [markUnit.slice(56)]: -1n }, label: "market mint (burn)" }),
    output({ address: w.ownerPlb, value: [{ unit: "lovelace", quantity: "2000000" }, { unit: TOKEN, quantity: QTY }] }),
    referenceInput({ utxo: params }), referenceInput({ utxo: node! }), ...(markFirst ? [referenceInput({ utxo: origin })] : []),
  ]);
}

/** Pool UTxO at the market address and two Settings-shaped reference UTxOs (20 holders). */
async function setup(label: string) {
  if (dep.txs[label]) return console.log(`· ${label} already done`);
  const holders = [...Array.from({ length: 19 }, (_, i) => credentialToData({ kind: "key", hash: resolveDataHash(i).slice(0, 56) })), credentialToData({ kind: "script", hash: w.market.hash })];
  const settings = (current: ReturnType<typeof mConStr0>) => mConStr0([current, mConStr1([]), mConStr1([])]);
  const marketSettings = settings(mConStr0([7000, 1200, 1000, 1000, 259_200_000, 31_536_000_000, [me.keyHash]]));
  const attestation = settings(mConStr0([holders, 1, 1, "ab".repeat(32), 1_800_000_000_000]));
  console.log(`${label}: MarketSettings datum ${serializeData(marketSettings).length / 2} bytes, IssuerAttestation datum ${serializeData(attestation).length / 2} bytes`);
  await run(label, [
    mint.plutus({ script: w.probe, redeemer: { data: unit }, assets: { [hex("market")]: 1n, [hex("issuer")]: 1n } }),
    output({ address: addr(w.probe.hash), value: [{ unit: "lovelace", quantity: "2000000" }, { unit: w.probe.hash + hex("market"), quantity: "1" }], datum: { type: "inline", data: marketSettings } }),
    output({ address: addr(w.probe.hash), value: [{ unit: "lovelace", quantity: "6000000" }, { unit: w.probe.hash + hex("issuer"), quantity: "1" }], datum: { type: "inline", data: attestation } }),
    output({ address: w.poolAddr, value: [{ unit: "lovelace", quantity: "5000000" }], datum: { type: "inline", data: mConStr0([0, 0]) } }),
  ]);
}

const only = process.argv[2];
const steps: [string, () => Promise<unknown>][] = [
  ["d2-ida", () => ida("d2-ida", false)], ["d2-vuelta", () => vuelta("d2-vuelta")],
  ["d3-setup", () => setup("d3-setup")], ["d3-ida", () => ida("d3-ida", true)], ["d3-vuelta", () => vuelta("d3-vuelta")],
];
for (const [name, fn] of steps) if (!only || only === name) await fn();
process.exit(0);
