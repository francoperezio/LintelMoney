// Setup transactions: the CIP-113 core, the issuer (KYC settings, token
// registry node, minting), the mock price feed and the market (settings,
// credential, reference script, the seeded pool).
// Each returns the parts of one transaction; Stocky.build signs nothing.
// Core deployment adapted from ContractsLibrary offchain/meshjs/e2e/src/cip113/deploy.ts
// (commit 34747a1) and spike/core.ts, which ran it on preprod on 2026-12-10.
import {
  applyParts,
  authorizationParts,
  proposalTiming,
  proposeRedeemer,
  settingsDatumToData,
  type SettingsDatum,
  type CoreConfig,
  issuanceLogicRedeemer,
  issuanceMintRedeemer,
  launchParts,
  registerWithdrawalScript,
  registryInsertRedeemer,
  registryNodeToData,
} from "@contracts-library/meshjs";
import { type Data, guard, mint, output, type PartsInput, type PlutusScript, referenceInput, spend, type UTxO, validity, withdrawal } from "@meshsdk/core";

import { issuanceCborHexToData, multisigSignature, multisigToData, protocolParamsToData } from "./cip113/data.js";
import { issuanceMintCompiledCode } from "./cip113/blueprint.js";
import { issuanceTemplate } from "./cip113/template.js";
import {
  action,
  type Deployment,
  FEED_NAME,
  hex,
  type IssuedAsset,
  type IssuerKyc,
  kycToData,
  lovelaceOf,
  marketSettingsToData,
  type MarketSettings,
  type OutRef,
  POOL_NAME,
  poolDatumToData,
  type Price,
  priceToData,
  refOf,
  type Stocky,
  unitData,
  walletKey,
  type Credential,
} from "./lending.js";
import { RAY } from "./quote.js";

const EMPTY_VKEY = { kind: "key" as const, hash: "" };
const SENTINEL = "ff".repeat(30);
const ADA2 = { lovelace: 2_000_000n };
type Ctx = { referenceInput: (u: UTxO) => number; output: (l: string) => number };
const cmp = (a: OutRef, b: OutRef) => (a.txHash === b.txHash ? a.outputIndex - b.outputIndex : a.txHash < b.txHash ? -1 : 1);

/** Pure-ada UTxOs of the wallet, smallest first, none of `taken` (seeds already promised): seeds for one-shot policies. */
export async function seeds(wallet: { getUtxos(): Promise<UTxO[]> }, n: number, taken: OutRef[] = []): Promise<OutRef[]> {
  const us = (await wallet.getUtxos()).filter((u) => u.output.amount.length === 1 && notSeed(taken)(refOf(u))).sort((a, b) => Number(lovelaceOf(a) - lovelaceOf(b)));
  if (us.length < n + 1) throw new Error(`Need ${n + 1} pure-ada UTxOs (${n} seeds and fuel), the wallet has ${us.length}`);
  return us.slice(0, n).map(refOf);
}
const notSeed = (reserved: OutRef[]) => (u: OutRef) => !reserved.some((r) => cmp(r, u) === 0);
async function seedSpend(s: Stocky, ref: OutRef) {
  return spend.pubKey({ utxo: await s.fetchRef(ref) });
}

/** A new core config from four seeds. */
export const coreConfig = (r: OutRef[]): CoreConfig => ({
  networkId: 0, maxInlineDatumBytes: 1024, alwaysFailNonce: "ab".repeat(32),
  protocolParamsRef: r[0]!, registryRef: r[1]!, cborHexRef: r[2]!, upgradeConfigRef: r[3]!,
});

/** The five core transactions, in order. The core stake credentials go first. */
export function coreSteps(s: Stocky, operator: string): [string, () => Promise<PartsInput>][] {
  const { core, addr } = s.w;
  const cfg = s.w.dep.core;
  return [
    ["core-stakes", async () => [core.programmableLogicGlobal, core.transfer, core.thirdParty, core.unfracking, core.issuanceLogic, core.upgradeMultisig]
      .map((sc) => registerWithdrawalScript(sc)) as never],
    ["core-registry", async () => [
      await seedSpend(s, cfg.registryRef),
      mint.plutus({ script: core.registry, redeemer: { data: unitData }, assets: { "": 1n } }),
      output({ address: addr(core.registryNodeCs), value: { ...ADA2, [core.registryNodeCs]: 1n },
        datum: { type: "inline", data: registryNodeToData({ key: "", next: SENTINEL, mintingLogic: EMPTY_VKEY, transferLogic: EMPTY_VKEY, thirdPartyLogic: EMPTY_VKEY, unfrackingLogic: EMPTY_VKEY, globalStateCs: "" }) } }),
    ]],
    ["core-cbor-hex", async () => {
      const tpl = issuanceTemplate(issuanceMintCompiledCode, "00".repeat(28), core.paramsPolicy);
      return [
        await seedSpend(s, cfg.cborHexRef),
        mint.plutus({ script: core.issuanceCborHexMint, redeemer: { data: unitData }, assets: { [hex("IssuanceCborHex")]: 1n } }),
        output({ address: addr(core.alwaysFailHash), value: { lovelace: 15_000_000n, [core.cborHexCs + hex("IssuanceCborHex")]: 1n },
          datum: { type: "inline", data: issuanceCborHexToData(tpl.prefix, tpl.postfix) } }),
      ];
    }],
    ["core-upgrade-config", async () => [
      await seedSpend(s, cfg.upgradeConfigRef),
      mint.plutus({ script: core.upgradeMultisig, redeemer: { data: unitData }, assets: { [hex("UpgradeMultisig")]: 1n } }),
      output({ address: addr(core.upgradeMultisigHash), value: { ...ADA2, [core.upgradeMultisigHash + hex("UpgradeMultisig")]: 1n },
        datum: { type: "inline", data: multisigToData(multisigSignature(operator)) } }),
    ]],
    ["core-protocol-params", async () => [
      await seedSpend(s, cfg.protocolParamsRef),
      referenceInput({ utxo: await s.utxoWith(addr(core.upgradeMultisigHash), core.upgradeMultisigHash + hex("UpgradeMultisig")) }),
      mint.plutus({ script: core.protocolParams, redeemer: { data: unitData }, assets: { [hex("ProtocolParams")]: 1n } }),
      withdrawal.plutus({ script: core.upgradeMultisig, redeemer: { data: unitData }, amount: 0n }),
      guard.pubKey({ keyHash: operator }),
      output({ address: addr(core.paramsPolicy), value: { ...ADA2, [core.paramsPolicy + hex("ProtocolParams")]: 1n },
        datum: { type: "inline", data: protocolParamsToData({
          programmableLogicGlobalCred: { kind: "script", hash: core.programmableLogicGlobalHash }, issuanceLogicCred: { kind: "script", hash: core.issuanceLogicHash },
          transferCred: { kind: "script", hash: core.transferHash }, thirdPartyCred: { kind: "script", hash: core.thirdPartyHash },
          upgradeCred: { kind: "script", hash: core.upgradeMultisigHash }, pendingUpgradeCred: null }) } }),
    ]],
  ];
}
export const coreReserved = (cfg: CoreConfig) => notSeed([cfg.protocolParamsRef, cfg.registryRef, cfg.cborHexRef, cfg.upgradeConfigRef]);

/**
 * ContractsLibrary `proposeParts`, except the output tops up its lovelace: a
 * pending value makes the datum larger than the launch's minimum covered.
 */
function propose(p: { script: PlutusScript; settingsUtxo: UTxO; datum: SettingsDatum; newValue: Data; validFrom: number; key: string; applyDelay: number; minLovelace?: bigint }) {
  const t = proposalTiming({ validFrom: p.validFrom, applyDelay: p.applyDelay, ttlMs: 240_000 });
  const value = Object.fromEntries(p.settingsUtxo.output.amount.map((a) => [a.unit, BigInt(a.quantity)]));
  const floor = p.minLovelace ?? 5_000_000n;
  if ((value.lovelace ?? 0n) < floor) value.lovelace = floor;
  return [
    ...authorizationParts({ kind: "key", hash: p.key }, undefined),
    spend.plutus({ utxo: p.settingsUtxo, script: p.script, redeemer: { data: ((tx: Ctx) => proposeRedeemer(tx.output("settings"))) as never } }),
    output({ label: "settings", address: p.settingsUtxo.output.address, value, datum: { type: "inline", data: settingsDatumToData({ current: p.datum.current, next: p.newValue, nextApply: t.nextApply }) } }),
    validity({ from: p.validFrom, until: t.untilMs }),
  ];
}

// -------------------------------------------------------------------- issuer

export async function launchIssuerParts(s: Stocky, kyc: IssuerKyc): Promise<PartsInput> {
  const { settings, key } = s.issuer;
  return launchParts({
    script: settings.script, seedUtxo: await s.fetchRef(s.w.dep.issuer!.settings.seed), applyAuth: { kind: "key", hash: key }, networkId: s.w.networkId,
    datum: { current: kycToData(kyc), next: null, nextApply: null }, minUtxoLovelace: 5_000_000n,
  }) as never;
}
export async function proposeKycParts(s: Stocky, next: IssuerKyc, now = Date.now()): Promise<PartsInput> {
  const cur = await s.readIssuer();
  const { settings, key } = s.issuer;
  // A holder is 34 bytes of datum (about 0.15 ada), and a pending list sits next to the current one.
  const minLovelace = 5_000_000n + 150_000n * BigInt(cur.current.holders.length + next.holders.length);
  return propose({ minLovelace, script: settings.script, settingsUtxo: cur.utxo, datum: { current: kycToData(cur.current), next: null, nextApply: null },
    newValue: kycToData(next), validFrom: s.bounds(now).lower, key, applyDelay: s.w.dep.issuer!.settings.applyDelay }) as never;
}
export async function applyKycParts(s: Stocky, now = Date.now()): Promise<PartsInput> {
  const cur = await s.readIssuer();
  if (!cur.next || cur.nextApply === null) throw new Error("No pending issuer change");
  const { settings, key } = s.issuer;
  return applyParts({
    script: settings.script, settingsUtxo: cur.utxo, validFrom: Math.max(cur.nextApply, s.bounds(now).lower),
    datum: { current: kycToData(cur.current), next: kycToData(cur.next), nextApply: cur.nextApply }, applyAuth: { kind: "key", hash: key },
  }) as never;
}

// -------------------------------------------------------------------- oracle

/** The mock feed's first price: spends the seed, mints the feed NFT. */
export async function launchOracleParts(s: Stocky, price: Price): Promise<PartsInput> {
  const o = s.w.oracle!;
  return [
    await seedSpend(s, s.w.dep.oracle!.seed),
    mint.plutus({ script: o.script, redeemer: { data: unitData }, assets: { [FEED_NAME]: 1n } }),
    output({ address: o.address, value: { ...ADA2, [o.unit]: 1n }, datum: { type: "inline", data: priceToData(price) } }),
  ] as never;
}
/** Rewrites the feed with a new price. The owner signs. */
export async function publishPriceParts(s: Stocky, price: Price): Promise<PartsInput> {
  const o = s.w.oracle!;
  const feed = await s.utxoWith(o.address, o.unit);
  return [
    guard.pubKey({ keyHash: o.key }),
    spend.plutus({ utxo: feed, script: o.script, datum: "inline", redeemer: { data: unitData } }),
    output({ address: o.address, value: { ...ADA2, [o.unit]: 1n }, datum: { type: "inline", data: priceToData(price) } }),
  ] as never;
}
/** A Charli3-format price from `usd` dollars a unit: valid from `now` for `ttlMs`. */
export function priceFrom(usd: number, scale: bigint, now = Date.now(), ttlMs = 96 * 3_600_000): Price {
  // A feed price is USDrf base units per collateral base unit, times the scale; both have 6 decimals.
  return { price: BigInt(Math.round(usd * Number(scale))), created: now - 60_000, expiry: now + ttlMs };
}
/** The PAX Gold price in USD from CoinGecko, the mock feed's source. */
export async function fetchUsd(id: string, apiKey?: string): Promise<number> {
  const r = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd`, { headers: apiKey ? { "x-cg-demo-api-key": apiKey } : {} });
  if (!r.ok) throw new Error(`CoinGecko ${r.status}`);
  const usd = ((await r.json()) as Record<string, { usd?: number }>)[id]?.usd;
  if (typeof usd !== "number") throw new Error(`CoinGecko has no price for ${id}`);
  return usd;
}

/**
 * Registers the `rwa` stake credentials (runs their `publish`), leaving out `registered` hashes.
 * `rwa_third_party` has no parameters, so a chain that already has a token has it registered.
 * ponytail: callers learn `registered` from the ledger's StakeKeyRegisteredDELEG error (see
 * `alreadyRegistered`); providers' fetchAccountInfo reports unregistered script accounts as active.
 */
export function registerRwaParts(s: Stocky, registered: string[] = [], asset: IssuedAsset = s.issuer.collateral): PartsInput {
  return [asset.issuance, asset.transfer, s.issuer.thirdParty].filter((sc) => !registered.includes(sc.hash)).map((sc) => registerWithdrawalScript(sc)) as never;
}

/** Script hashes a failed submit says are already registered. */
export const alreadyRegistered = (e: unknown) =>
  [...String((e as { message?: string })?.message ?? JSON.stringify(e)).matchAll(/StakeKeyRegisteredDELEG \(ScriptHashObj \(ScriptHash \\*"([0-9a-f]{56})/g)].map((m) => m[1]!);

/**
 * Inserts the asset's registry node (default the collateral) after the node that covers its policy.
 * An asset other than the deployment's collateral also gets its catalog record: `assetParam` as an
 * inline datum at the issuer's catalog address, which is how `Stocky.assets` finds it.
 */
export async function insertNodeParts(s: Stocky, asset: IssuedAsset = s.issuer.collateral): Promise<PartsInput> {
  const { core, addr } = s.w;
  const i = { ...s.issuer, ...asset };
  const nodes = await s.registryNodes();
  if (nodes.some((n) => n.key === i.policy)) throw new Error(`${asset.ticker} is already registered`);
  const cover = nodes.find((n) => n.key < i.policy && (i.policy < n.next || n.next === SENTINEL))!;
  const cbor = await s.utxoWith(addr(core.alwaysFailHash), core.cborHexCs + hex("IssuanceCborHex"));
  const minting = { kind: "script" as const, hash: i.issuance.hash };
  const f = cover.json.fields;
  const credOf = (j: { constructor: number; fields: { bytes: string }[] }) => ({ kind: Number(j.constructor) === 0 ? ("key" as const) : ("script" as const), hash: j.fields[0]!.bytes });
  const coverNode = { key: cover.key, next: i.policy, mintingLogic: credOf(f[2]), transferLogic: credOf(f[3]), thirdPartyLogic: credOf(f[4]), unfrackingLogic: credOf(f[5]), globalStateCs: f[6].bytes };
  const newNode = { key: i.policy, next: cover.next, mintingLogic: minting, transferLogic: { kind: "script" as const, hash: i.transfer.hash },
    thirdPartyLogic: { kind: "script" as const, hash: i.thirdParty.hash }, unfrackingLogic: EMPTY_VKEY, globalStateCs: i.settings.policy };
  return [
    guard.pubKey({ keyHash: i.key }),
    spend.plutus({ utxo: cover.utxo, script: core.registry, datum: "inline", redeemer: { data: unitData } }),
    mint.plutus({ script: core.registry, redeemer: { data: registryInsertRedeemer(i.policy, minting) }, assets: { [i.policy]: 1n } }),
    withdrawal.plutus({ script: i.issuance, redeemer: { data: unitData }, amount: 0n }),
    output({ address: addr(core.registryNodeCs), value: cover.utxo.output.amount.reduce((v, a) => ({ ...v, [a.unit]: a.unit === "lovelace" && BigInt(a.quantity) < 2_500_000n ? 2_500_000n : BigInt(a.quantity) }), {} as Record<string, bigint>), datum: { type: "inline", data: registryNodeToData(coverNode) } }),
    output({ address: addr(core.registryNodeCs), value: { lovelace: 2_500_000n, [core.registryNodeCs + i.policy]: 1n }, datum: { type: "inline", data: registryNodeToData(newNode) } }),
    referenceInput({ utxo: cbor }),
    ...(asset.policy === s.issuer.policy ? [] : [output({ address: s.issuer.catalog, value: {}, datum: { type: "inline", data: asset.param } })]),
  ] as never;
}

/** Mints `qty` of `asset` (default the collateral) to the PLB address of each `owner`, in one transaction. Issuer signs. */
export async function mintCollateralParts(s: Stocky, owner: Credential | Credential[], qty: bigint, asset: IssuedAsset = s.issuer.collateral): Promise<PartsInput> {
  const i = { ...s.issuer, ...asset }, owners = [owner].flat();
  const { params } = await s.coreRefs();
  const node = (await s.registryNodes()).find((n) => n.key === i.policy);
  if (!node) throw new Error(`Register ${asset.ticker} first`);
  return [
    guard.pubKey({ keyHash: i.key }),
    mint.plutus({ script: i.issuanceMint, redeemer: { data: ((tx: Ctx) => issuanceMintRedeemer(tx.referenceInput(params))) as never }, assets: { [i.name]: qty * BigInt(owners.length) } }),
    withdrawal.plutus({ script: i.issuance, redeemer: { data: unitData }, amount: 0n }),
    withdrawal.plutus({ script: s.w.core.issuanceLogic, redeemer: { data: ((tx: Ctx) => issuanceLogicRedeemer([{ policy: i.policy, index: tx.referenceInput(node.utxo), proof: "ref" }])) as never }, amount: 0n }),
    ...owners.map((o) => output({ address: s.w.plbAddress(o), value: { ...ADA2, [i.unit]: qty } })),
    referenceInput({ utxo: params }), referenceInput({ utxo: node.utxo }),
  ] as never;
}

// -------------------------------------------------------------------- market

export async function launchMarketParts(s: Stocky, settings: MarketSettings): Promise<PartsInput> {
  const m = s.market;
  const rec = s.w.dep.market!.settings;
  return [
    ...launchParts({
      script: m.settings.script, seedUtxo: await s.fetchRef(rec.seed), applyAuth: { kind: "key", hash: rec.key }, networkId: s.w.networkId,
      datum: { current: marketSettingsToData(settings), next: null, nextApply: null },
    }),
    registerWithdrawalScript(m.script),
  ] as never;
}
/** Creates the pool: spends the market seed, mints the pool NFT, seeds `cash` USDrf that is never withdrawn. */
export async function createMarketParts(s: Stocky, cash: bigint, now = Date.now()): Promise<PartsInput> {
  const m = s.market;
  const settings = await s.readMarket();
  const { lower, upper } = s.bounds(now);
  const datum = { totalShares: cash, borrowedNorm: 0n, index: RAY, lastAccrual: BigInt(lower), reserve: 0n, rateBpsYear: settings.current.rateBpsYear, feeBps: settings.current.feeBps };
  return [
    await seedSpend(s, m.seed),
    mint.plutus({ script: m.script, redeemer: { data: unitData }, assets: { [POOL_NAME]: 1n } }),
    withdrawal.plutus({ script: m.script, redeemer: { data: ((tx: Ctx) => action.create(tx.output("pool"))) as never }, amount: 0n }),
    output({ label: "pool", address: m.poolAddress, value: { ...ADA2, [m.poolUnit]: 1n, [s.w.usdrf.unit]: cash }, datum: { type: "inline", data: poolDatumToData(datum) } }),
    referenceInput({ utxo: settings.utxo }),
    validity({ from: lower, until: upper }),
  ] as never;
}

/** Publishes the market script as a reference script (the builder fills the minimum ADA), locked at the core's always-fail address. */
export function marketRefScriptParts(s: Stocky): PartsInput {
  return [output({ label: "ref", address: s.w.addr(s.w.core.alwaysFailHash), value: {}, scriptRef: s.market.script })] as never;
}
export async function proposeMarketParts(s: Stocky, next: MarketSettings, now = Date.now()): Promise<PartsInput> {
  const cur = await s.readMarket();
  const rec = s.w.dep.market!.settings;
  return propose({ script: s.market.settings.script, settingsUtxo: cur.utxo, datum: { current: marketSettingsToData(cur.current), next: null, nextApply: null },
    newValue: marketSettingsToData(next), validFrom: s.bounds(now).lower, key: rec.key, applyDelay: rec.applyDelay }) as never;
}
export async function applyMarketParts(s: Stocky, now = Date.now()): Promise<PartsInput> {
  const cur = await s.readMarket();
  if (!cur.next || cur.nextApply === null) throw new Error("No pending market change");
  const rec = s.w.dep.market!.settings;
  return applyParts({
    script: s.market.settings.script, settingsUtxo: cur.utxo, validFrom: Math.max(cur.nextApply, s.bounds(now).lower),
    datum: { current: marketSettingsToData(cur.current), next: marketSettingsToData(cur.next), nextApply: cur.nextApply }, applyAuth: { kind: "key", hash: rec.key },
  }) as never;
}

export { walletKey };
export type { Deployment };
