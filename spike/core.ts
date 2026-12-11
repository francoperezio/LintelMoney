// Deploy the CIP-113 core on preprod (adapted from ContractsLibrary e2e/src/cip113/deploy.ts,
// commit 34747a1), register the test module and the market, register and mint the token.
// Resumable: every step is skipped when deployment.json already has its tx.
import { issuanceLogicRedeemer, issuanceMintRedeemer, registryInsertRedeemer, registryNodeToData } from "@contracts-library/meshjs";
import { certificate, guard, mConStr0, mint, output, referenceInput, spend, type PartsInput, type UTxO } from "@meshsdk/core";
import { issuanceMintCompiledCode } from "./cip113/blueprint";
import { issuanceCborHexToData, multisigSignature, multisigToData, protocolParamsToData } from "./cip113/data";
import { issuanceTemplate } from "./cip113/template";
import { build, dep, hex, loadWallet, lovelaceOf, report, save, send, utxosOf } from "./lib";
import { addr, refs, reward, TOKEN_NAME, unit, utxoWith, w0, world } from "./world";

const me = await loadWallet();
const key = (u: UTxO) => `${u.input.txHash}#${u.input.outputIndex}`;
const ADA2 = [{ unit: "lovelace", quantity: "2000000" }];
const EMPTY_VKEY = { kind: "key" as const, hash: "" };
const SENTINEL = "ff".repeat(30);

if (!dep.config) {
  // Four one-shot refs: the four smallest pure-ada UTxOs of the wallet.
  const us = (await utxosOf(me.address)).filter((u) => u.output.amount.length === 1).sort((a, b) => Number(lovelaceOf([a]) - lovelaceOf([b])));
  const [p, r, c, g] = us.map((u) => ({ txHash: u.input.txHash, outputIndex: u.input.outputIndex }));
  dep.config = { networkId: 0, maxInlineDatumBytes: 1024, alwaysFailNonce: "ab".repeat(32), protocolParamsRef: p, registryRef: r, cborHexRef: c, upgradeConfigRef: g };
  save();
}
const w = world(me);
const { core, config } = w;
const reserved = new Set([config!.protocolParamsRef, config!.registryRef, config!.cborHexRef, config!.upgradeConfigRef].map((o) => `${o.txHash}#${o.outputIndex}`));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const canSelect = (u: any) => !reserved.has(`${u.txHash ?? u.input?.txHash}#${u.outputIndex ?? u.input?.outputIndex}`);
const oneShot = async (o: { txHash: string; outputIndex: number }) => {
  const u = (await utxosOf(me.address)).find((x) => key(x) === `${o.txHash}#${o.outputIndex}`);
  if (!u) throw new Error(`one-shot ${o.txHash}#${o.outputIndex} is gone`);
  return spend.pubKey({ utxo: u });
};
async function step(label: string, parts: () => Promise<PartsInput> | PartsInput, deposit = 0n) {
  if (dep.txs[label]) return console.log(`· ${label} already done`);
  const built = await build(me, await parts(), canSelect);
  console.log(label, JSON.stringify(report(built)));
  await send(me, label, built, deposit);
}

Object.assign(dep, {
  core: Object.fromEntries(Object.entries(core).filter(([, v]) => typeof v === "string")), plb: w.plb,
  module: { issuance: w.modIssuance.hash, transfer: w.modTransfer.hash, thirdParty: w.modThirdParty.hash },
  market: w.market.hash, tokenPolicy: w.policy, tokenName: TOKEN_NAME, ownerPlb: w.ownerPlb, loanAddr: w.loanAddr, poolAddr: w.poolAddr,
});
save();

// 1. Every withdraw-zero credential, in one tx, with the legacy certificate (no script consent).
const stakes = [core.programmableLogicGlobalHash, core.transferHash, core.thirdPartyHash, core.unfrackingHash, core.issuanceLogicHash, core.upgradeMultisigHash, w.modIssuance.hash, w.modTransfer.hash, w.modThirdParty.hash, w.market.hash];
await step("core-0-register-stakes", () => stakes.map((h) => certificate.legacyStakeRegistration({ stake: reward(h) })), 2_000_000n * BigInt(stakes.length));

// 2. Registry origin node.
await step("core-1-registry-origin", async () => [
  await oneShot(config!.registryRef),
  mint.plutus({ script: core.registry, redeemer: { data: unit }, assets: { "": 1n } }),
  output({ address: addr(core.registryNodeCs), value: [...ADA2, { unit: core.registryNodeCs, quantity: "1" }],
    datum: { type: "inline", data: registryNodeToData({ key: "", next: SENTINEL, mintingLogic: EMPTY_VKEY, transferLogic: EMPTY_VKEY, thirdPartyLogic: EMPTY_VKEY, unfrackingLogic: EMPTY_VKEY, globalStateCs: "" }) } }),
]);

// 3. IssuanceCborHex template, locked at the always-fail address.
const tpl = issuanceTemplate(issuanceMintCompiledCode, "00".repeat(28), core.paramsPolicy);
await step("core-2-cbor-hex", async () => [
  await oneShot(config!.cborHexRef),
  mint.plutus({ script: core.issuanceCborHexMint, redeemer: { data: unit }, assets: { [hex("IssuanceCborHex")]: 1n } }),
  output({ address: addr(core.alwaysFailHash), value: [{ unit: "lovelace", quantity: "15000000" }, { unit: core.cborHexCs + hex("IssuanceCborHex"), quantity: "1" }],
    datum: { type: "inline", data: issuanceCborHexToData(tpl.prefix, tpl.postfix) } }),
]);

// 4. Upgrade-multisig config: a single Signature(wallet) leaf.
await step("core-3-upgrade-config", async () => [
  await oneShot(config!.upgradeConfigRef),
  mint.plutus({ script: core.upgradeMultisig, redeemer: { data: unit }, assets: { [hex("UpgradeMultisig")]: 1n } }),
  output({ address: addr(core.upgradeMultisigHash), value: [...ADA2, { unit: core.upgradeMultisigHash + hex("UpgradeMultisig"), quantity: "1" }],
    datum: { type: "inline", data: multisigToData(multisigSignature(me.keyHash)) } }),
]);

// 5. Protocol params, authorised by the upgrade authority's withdraw-zero.
await step("core-4-protocol-params", async () => [
  await oneShot(config!.protocolParamsRef),
  referenceInput({ utxo: await utxoWith(addr(core.upgradeMultisigHash), core.upgradeMultisigHash + hex("UpgradeMultisig")) }),
  mint.plutus({ script: core.protocolParams, redeemer: { data: unit }, assets: { [hex("ProtocolParams")]: 1n } }),
  w0(core.upgradeMultisig, unit),
  guard.pubKey({ keyHash: me.keyHash }),
  output({ address: addr(core.paramsPolicy), value: [...ADA2, { unit: core.paramsPolicy + hex("ProtocolParams"), quantity: "1" }],
    datum: { type: "inline", data: protocolParamsToData({
      programmableLogicGlobalCred: { kind: "script", hash: core.programmableLogicGlobalHash }, issuanceLogicCred: { kind: "script", hash: core.issuanceLogicHash },
      transferCred: { kind: "script", hash: core.transferHash }, thirdPartyCred: { kind: "script", hash: core.thirdPartyHash },
      upgradeCred: { kind: "script", hash: core.upgradeMultisigHash }, pendingUpgradeCred: null }) } }),
]);

// 6. Register the token: registry insert, no mint.
await step("token-0-register", async () => {
  const { origin } = await refs(w);
  const cbor = await utxoWith(addr(core.alwaysFailHash), core.cborHexCs + hex("IssuanceCborHex"));
  const minting = { kind: "script" as const, hash: w.modIssuance.hash };
  const originNode = { key: "", next: w.policy, mintingLogic: EMPTY_VKEY, transferLogic: EMPTY_VKEY, thirdPartyLogic: EMPTY_VKEY, unfrackingLogic: EMPTY_VKEY, globalStateCs: "" };
  const tokenNode = { key: w.policy, next: SENTINEL, mintingLogic: minting, transferLogic: { kind: "script" as const, hash: w.modTransfer.hash },
    thirdPartyLogic: { kind: "script" as const, hash: w.modThirdParty.hash }, unfrackingLogic: EMPTY_VKEY, globalStateCs: "" };
  return [
    guard.pubKey({ keyHash: me.keyHash }),
    spend.plutus({ utxo: origin, script: core.registry, redeemer: { data: unit } }),
    mint.plutus({ script: core.registry, redeemer: { data: registryInsertRedeemer(w.policy, minting) }, assets: { [w.policy]: 1n } }),
    w0(w.modIssuance, unit),
    ...[originNode, tokenNode].map((n) => output({ address: addr(core.registryNodeCs), value: [...ADA2, { unit: core.registryNodeCs + n.key, quantity: "1" }], datum: { type: "inline", data: registryNodeToData(n) } })),
    referenceInput({ utxo: cbor }),
  ];
});

// 7. Mint 1,000,000 units to the owner's PLB address.
await step("token-1-mint", async () => {
  const { params, node } = await refs(w);
  return [
    guard.pubKey({ keyHash: me.keyHash }),
    mint.plutus({ script: w.issuanceMint, redeemer: { data: ((tx: { referenceInput: (u: UTxO) => number }) => issuanceMintRedeemer(tx.referenceInput(params))) as never }, assets: { [TOKEN_NAME]: 1_000_000n } }),
    w0(w.modIssuance, unit),
    w0(core.issuanceLogic, ((tx: { referenceInput: (u: UTxO) => number }) => issuanceLogicRedeemer([{ policy: w.policy, index: tx.referenceInput(node!), proof: "ref" }])) as never),
    output({ address: w.ownerPlb, value: [...ADA2, { unit: w.policy + TOKEN_NAME, quantity: "1000000" }] }),
    referenceInput({ utxo: params }), referenceInput({ utxo: node! }),
  ];
});
console.log("done. token", w.policy, "owner PLB", w.ownerPlb);
process.exit(0);
