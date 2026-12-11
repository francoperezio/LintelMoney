// The Stocky lending market: scripts derived from a deployment record, datum
// codecs matching on-chain/lib/stocky/types.ak, chain readers and one builder
// per protocol action. Framework-agnostic: works with a MeshWallet in Node and
// a CIP-30 wallet in the browser. Spec: spec/lending.md.
import {
  addressToData,
  applyScript,
  baseSpendRedeemer,
  type CoreConfig,
  type CoreScripts,
  type Credential,
  credentialToData,
  nftNameFromRef,
  rewardAddressOf,
  scriptAddressOf,
  scriptHashOf,
  SETTINGS_TOKEN_NAME,
  settingsDatumToData,
  settingsScript,
  settingsScriptAddress,
  slotStart,
  transferAct,
  withdrawalIndexOf,
} from "@contracts-library/meshjs";
import {
  type BuiltTx,
  type Data,
  deserializeAddress,
  deserializeDatum,
  guard,
  type IFetcher,
  type ISubmitter,
  mConStr0,
  mConStr1,
  metadata,
  mint,
  type NetworkInput,
  output,
  type PartsInput,
  type PlutusScript,
  referenceInput,
  serializeAddressObj,
  spend,
  TxBuilder,
  type UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";
import { applyCoreScripts } from "./cip113/scripts.js";
import { issuanceMintCompiledCode } from "./cip113/blueprint.js";
import * as q from "./quote.js";

// ----------------------------------------------------------------- blueprint

export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export function findValidator(blueprint: Blueprint, suffix: string): string {
  const v = blueprint.validators.find((x) => x.title === suffix || x.title.endsWith(`.${suffix}`));
  if (!v) throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${blueprint.validators.map((x) => x.title).join(", ")}`);
  return v.compiledCode;
}

export { bundledBlueprint };
export const hasBundledBlueprint = () => bundledBlueprint !== null;

function code(name: string): string {
  if (!bundledBlueprint) throw new Error("No blueprint bundled: run `just build` (on-chain first), then rebuild off-chain.");
  return findValidator(bundledBlueprint, name);
}

// ---------------------------------------------------------------- deployment

export type OutRef = { txHash: string; outputIndex: number };
/** A ContractsLibrary Settings instance: one key proposes and applies. */
export type SettingsRecord = { seed: OutRef; key: string; applyDelay: number };

/** What `deployments/<network>.json` holds. Everything else is derived from it. */
export type Deployment = {
  network: string;
  networkId: 0 | 1;
  /** CIP-113 core one-shots; `operator` is its upgrade multisig key. */
  core: CoreConfig;
  operator: string;
  usdrf: { tag: string; name: string; decimals: number };
  /** `ticker` is the name the app shows; `name` is the asset name on-chain. */
  collateral: { name: string; ticker?: string; decimals: number };
  issuer?: { key: string; settings: SettingsRecord };
  market?: { settings: SettingsRecord; treasury: string; refScript?: OutRef };
  txs: Record<string, string>;
  /** Derived hashes and addresses, written for people and explorers. Never read back. */
  summary?: Record<string, string>;
};

export const hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");
export const unitData = mConStr0([]);
const key = (hash: string): Credential => ({ kind: "key", hash });
const script = (hash: string): Credential => ({ kind: "script", hash });
const withHash = (s: PlutusScript) => Object.assign(s, { hash: scriptHashOf(s) });
export type Script = ReturnType<typeof withHash>;

function settingsOf(r: SettingsRecord, networkId: 0 | 1) {
  const s = withHash(settingsScript({ seedUtxo: r.seed, proposeAuth: key(r.key), applyAuth: key(r.key), applyDelay: r.applyDelay, settingsTokenName: SETTINGS_TOKEN_NAME }));
  return { script: s, policy: s.hash, unit: s.hash + SETTINGS_TOKEN_NAME, address: settingsScriptAddress(s, networkId) };
}
export type SettingsInstance = ReturnType<typeof settingsOf>;

/** Every script, hash and address of a deployment. Pure. */
export function derive(dep: Deployment) {
  const n = dep.networkId;
  const core = applyCoreScripts(dep.core);
  const plb = scriptHashOf(core.programmableLogicBase);
  const usdrfScript = withHash(applyScript(code("test_token.mint"), [hex(dep.usdrf.tag)]));
  const usdrf = { script: usdrfScript, policy: usdrfScript.hash, name: hex(dep.usdrf.name), unit: usdrfScript.hash + hex(dep.usdrf.name) };
  const world = {
    dep, networkId: n, core, plb, usdrf,
    addr: (h: string, stake?: Credential) => scriptAddressOf(h, n, stake && { hash: stake.hash, isScript: stake.kind === "script" }),
    reward: (h: string) => rewardAddressOf(h, n),
    /** Where `owner` holds CIP-113 tokens. */
    plbAddress: (owner: Credential) => scriptAddressOf(plb, n, { hash: owner.hash, isScript: owner.kind === "script" }),
    issuer: undefined as undefined | ReturnType<typeof issuerOf>,
    market: undefined as undefined | ReturnType<typeof marketOf>,
  };
  function issuerOf(rec: NonNullable<Deployment["issuer"]>) {
    const settings = settingsOf(rec.settings, n);
    const issuance = withHash(applyScript(code("rwa_issuance.withdraw"), [rec.key]));
    const issuanceMint = withHash(applyScript(issuanceMintCompiledCode, [mConStr1([issuance.hash]), core.paramsPolicy]));
    const policy = issuanceMint.hash;
    const transfer = withHash(applyScript(code("rwa_transfer.withdraw"), [settings.policy, plb, policy]));
    const thirdParty = withHash(applyScript(code("rwa_third_party.withdraw"), []));
    return { key: rec.key, settings, issuance, issuanceMint, transfer, thirdParty, policy, name: hex(dep.collateral.name), unit: policy + hex(dep.collateral.name) };
  }
  function marketOf(rec: NonNullable<Deployment["market"]>, issuer: ReturnType<typeof issuerOf>) {
    const settings = settingsOf(rec.settings, n);
    const cfg = mConStr0([settings.policy, issuer.settings.policy, plb, [issuer.policy, issuer.name], [usdrf.policy, usdrf.name], addressToData(rec.treasury)]);
    const s = withHash(applyScript(code("market.withdraw"), [cfg]));
    return {
      settings, script: s, hash: s.hash, treasury: rec.treasury, refScript: rec.refScript,
      poolAddress: scriptAddressOf(s.hash, n),
      loanAddress: scriptAddressOf(plb, n, { hash: s.hash, isScript: true }),
    };
  }
  if (dep.issuer) world.issuer = issuerOf(dep.issuer);
  if (dep.market && world.issuer) world.market = marketOf(dep.market, world.issuer);
  return world;
}
export type World = ReturnType<typeof derive>;

/** The hashes and addresses worth showing, for the deployment file. */
export function summarize(w: World): Record<string, string> {
  const s: Record<string, string> = {
    plb: w.plb, usdrfPolicy: w.usdrf.policy, usdrfUnit: w.usdrf.unit,
    registryNodePolicy: w.core.registryNodeCs, protocolParamsPolicy: w.core.paramsPolicy,
    programmableLogicGlobal: w.core.programmableLogicGlobalHash, coreTransfer: w.core.transferHash,
  };
  if (w.issuer) Object.assign(s, {
    issuerSettingsPolicy: w.issuer.settings.policy, issuerSettingsAddress: w.issuer.settings.address,
    collateralPolicy: w.issuer.policy, collateralUnit: w.issuer.unit,
    rwaIssuance: w.issuer.issuance.hash, rwaTransfer: w.issuer.transfer.hash, rwaThirdParty: w.issuer.thirdParty.hash,
  });
  if (w.market) Object.assign(s, {
    marketSettingsPolicy: w.market.settings.policy, marketSettingsAddress: w.market.settings.address,
    market: w.market.hash, poolAddress: w.market.poolAddress, loanAddress: w.market.loanAddress,
  });
  return s;
}

// -------------------------------------------------------------------- types

export type IssuerAttestation = { holders: Credential[]; priceNum: bigint; priceDen: bigint; valuationRef: string; priceValidUntil: number };
export type MarketSettings = { maxLtvBps: bigint; feeBps: bigint; liquidationDiscountBps: bigint; graceMs: bigint; maxTermMs: bigint; liquidators: string[] };
export type PoolDatum = { owner: Credential; repayTo: string; rateBpsYear: bigint; maxTermMs: bigint };
export type LoanDatum = {
  id: string; borrower: string; borrowerOwner: Credential; lender: string;
  principalLeft: bigint; interestLeft: bigint; due: number; collateralQty: bigint;
  feeBps: bigint; lovelace: bigint; callDeadline: number | null;
};
export type Settings<T> = { utxo: UTxO; current: T; next: T | null; nextApply: number | null };

// ------------------------------------------------------------------ encoders

const opt = (v: Data | null) => (v === null ? mConStr1([]) : mConStr0([v]));

export const attestationToData = (a: IssuerAttestation): Data =>
  mConStr0([a.holders.map(credentialToData), a.priceNum, a.priceDen, a.valuationRef, a.priceValidUntil]);
export const marketSettingsToData = (m: MarketSettings): Data =>
  mConStr0([m.maxLtvBps, m.feeBps, m.liquidationDiscountBps, m.graceMs, m.maxTermMs, m.liquidators]);
export const poolDatumToData = (p: PoolDatum): Data =>
  mConStr0([credentialToData(p.owner), addressToData(p.repayTo), p.rateBpsYear, p.maxTermMs]);
export const loanDatumToData = (l: LoanDatum): Data =>
  mConStr0([
    l.id, addressToData(l.borrower), credentialToData(l.borrowerOwner), addressToData(l.lender),
    l.principalLeft, l.interestLeft, l.due, l.collateralQty, l.feeBps, l.lovelace, opt(l.callDeadline),
  ]);

export const action = {
  open: (poolOutIx: number) => mConStr0([poolOutIx]),
  manage: (poolOutIx: number | null) => mConStr1([opt(poolOutIx)]),
  borrow: (amount: bigint, termMs: bigint, poolOutIx: number, loanOutIx: number) => ({ alternative: 2, fields: [amount, termMs, poolOutIx, loanOutIx] }) as Data,
  pay: (amount: bigint, nextOutIx: number, lenderOutIx: number, treasuryOutIx: number) => ({ alternative: 3, fields: [amount, nextOutIx, lenderOutIx, treasuryOutIx] }) as Data,
  addCollateral: (loanOutIx: number) => ({ alternative: 4, fields: [loanOutIx] }) as Data,
  call: (loanOutIx: number) => ({ alternative: 5, fields: [loanOutIx] }) as Data,
  liquidate: (lenderOutIx: number, treasuryOutIx: number, borrowerOutIx: number) => ({ alternative: 6, fields: [lenderOutIx, treasuryOutIx, borrowerOutIx] }) as Data,
};

// ------------------------------------------------------------------ decoders

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const fieldsOf = (j: J): J[] => j.fields;
const conOf = (j: J) => Number(j.constructor);
const int = (j: J) => BigInt(j.int);
const bytes = (j: J) => String(j.bytes);
const credOf = (j: J): Credential => ({ kind: conOf(j) === 0 ? "key" : "script", hash: bytes(fieldsOf(j)[0]) });
const optOf = <T>(j: J, f: (x: J) => T): T | null => (conOf(j) === 0 ? f(fieldsOf(j)[0]) : null);

export const datumOf = (u: UTxO): J => (u.output.plutusData ? deserializeDatum(u.output.plutusData) : undefined);

export function attestationFromJson(j: J): IssuerAttestation {
  const [h, n, d, v, until] = fieldsOf(j);
  return { holders: h.list.map(credOf), priceNum: int(n), priceDen: int(d), valuationRef: bytes(v), priceValidUntil: Number(int(until)) };
}
export function marketSettingsFromJson(j: J): MarketSettings {
  const [ltv, fee, disc, grace, term, liq] = fieldsOf(j);
  return { maxLtvBps: int(ltv), feeBps: int(fee), liquidationDiscountBps: int(disc), graceMs: int(grace), maxTermMs: int(term), liquidators: liq.list.map(bytes) };
}
export function poolDatumFromJson(j: J, networkId: 0 | 1): PoolDatum {
  const [o, r, rate, term] = fieldsOf(j);
  return { owner: credOf(o), repayTo: serializeAddressObj(r, networkId), rateBpsYear: int(rate), maxTermMs: int(term) };
}
export function loanDatumFromJson(j: J, networkId: 0 | 1): LoanDatum {
  const f = fieldsOf(j);
  return {
    id: bytes(f[0]), borrower: serializeAddressObj(f[1], networkId), borrowerOwner: credOf(f[2]), lender: serializeAddressObj(f[3], networkId),
    principalLeft: int(f[4]), interestLeft: int(f[5]), due: Number(int(f[6])), collateralQty: int(f[7]),
    feeBps: int(f[8]), lovelace: int(f[9]), callDeadline: optOf(f[10], (x) => Number(int(x))),
  };
}
function settingsFromJson<T>(u: UTxO, f: (j: J) => T): Settings<T> {
  const [cur, next, at] = fieldsOf(datumOf(u));
  return { utxo: u, current: f(cur), next: optOf(next, f), nextApply: optOf(at, (x) => Number(int(x))) };
}

// ---------------------------------------------------------------- helpers

export const refOf = (u: UTxO): OutRef => ({ txHash: u.input.txHash, outputIndex: u.input.outputIndex });
export const refKey = (r: OutRef) => `${r.txHash}#${r.outputIndex}`;
export const parseRef = (s: string): OutRef => {
  const [txHash, i] = s.split("#");
  if (!txHash || i === undefined) throw new Error(`Expected <txHash>#<index>, got "${s}"`);
  return { txHash, outputIndex: Number(i) };
};
export const qtyOf = (u: UTxO, unit: string) => BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? 0);
export const lovelaceOf = (u: UTxO) => qtyOf(u, "lovelace");
const cmpRef = (a: OutRef, b: OutRef) => (a.txHash === b.txHash ? a.outputIndex - b.outputIndex : a.txHash < b.txHash ? -1 : 1);
const SENTINEL = "ff".repeat(30);

/** Payment key hash and change address of a wallet. */
export async function walletKey(wallet: { getChangeAddress(): Promise<string> }) {
  const address = await wallet.getChangeAddress();
  return { address, keyHash: deserializeAddress(address).pubKeyHash };
}

type Ctx = { referenceInput: (u: UTxO) => number; output: (l: string) => number };
const w0 = (s: PlutusScript | { reference: UTxO }, data: Data | ((tx: Ctx) => Data), label?: string) =>
  withdrawal.plutus({ script: s as never, redeemer: { data: data as never }, amount: 0n, label });

const POOL_LOVELACE = 2_500_000n;
const LOAN_LOVELACE = 3_500_000n;
const PAYOUT_LOVELACE = 1_500_000n;
const WINDOW_MS = 300_000; // validity window, under the validator's 10 minutes
const LAG_MS = 60_000; // lower bound behind the wall clock, for a node that lags

export type Provider = IFetcher & ISubmitter;
export type Wallet = {
  getChangeAddress(): Promise<string>;
  getUtxos(): Promise<UTxO[]>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
};

// ------------------------------------------------------------------- market

/**
 * One deployment, one provider, one wallet. Readers need no wallet; builders
 * return an unsigned BuiltTx and `send` signs and submits it.
 */
export class Stocky {
  readonly w: World;
  readonly builder: TxBuilder;
  constructor(readonly input: { deployment: Deployment; provider: Provider; network: NetworkInput; wallet?: Wallet }) {
    this.w = derive(input.deployment);
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }
  get provider() { return this.input.provider; }
  get issuer() { if (!this.w.issuer) throw new Error("No issuer in the deployment"); return this.w.issuer; }
  get market() { if (!this.w.market) throw new Error("No market in the deployment: run market-deploy"); return this.w.market; }
  get wallet() { if (!this.input.wallet) throw new Error("No wallet connected"); return this.input.wallet; }

  // ----------------------------------------------------------- readers

  async utxoWith(address: string, unit: string): Promise<UTxO> {
    const u = (await this.provider.fetchAddressUTxOs(address)).find((x) => qtyOf(x, unit) > 0n);
    if (!u) throw new Error(`No UTxO with ${unit.slice(0, 16)}… at ${address.slice(0, 24)}…`);
    return u;
  }
  async readIssuer(): Promise<Settings<IssuerAttestation>> {
    const s = this.issuer.settings;
    return settingsFromJson(await this.utxoWith(s.address, s.unit), attestationFromJson);
  }
  async readMarket(): Promise<Settings<MarketSettings>> {
    const s = this.market.settings;
    return settingsFromJson(await this.utxoWith(s.address, s.unit), marketSettingsFromJson);
  }
  async listPools() {
    const m = this.market;
    const us = await this.provider.fetchAddressUTxOs(m.poolAddress);
    return us.flatMap((u) => {
      const nft = u.output.amount.find((a) => a.unit.startsWith(m.hash) && a.unit !== m.hash);
      if (!nft || !u.output.plutusData) return [];
      return [{ ref: refKey(refOf(u)), utxo: u, id: nft.unit.slice(56), cash: qtyOf(u, this.w.usdrf.unit), datum: poolDatumFromJson(datumOf(u), this.w.networkId) }];
    });
  }
  async listLoans() {
    const m = this.market;
    const us = await this.provider.fetchAddressUTxOs(m.loanAddress);
    return us.flatMap((u) => {
      if (!u.output.amount.some((a) => a.unit.startsWith(m.hash)) || !u.output.plutusData) return [];
      const datum = loanDatumFromJson(datumOf(u), this.w.networkId);
      return [{ ref: refKey(refOf(u)), utxo: u, datum, debt: datum.principalLeft + datum.interestLeft }];
    });
  }
  /** Loans with what the screen and the checks need, at `now`. */
  async loansWithState(now = Date.now()) {
    const [loans, issuer, settings] = await Promise.all([this.listLoans(), this.readIssuer(), this.readMarket()]);
    const a = issuer.current, s = settings.current;
    return loans.map((l) => {
      const healthy = q.isHealthy(l.debt, l.datum.collateralQty, a.priceNum, a.priceDen, s.maxLtvBps);
      const overdue = now > l.datum.due;
      const deadlinePassed = l.datum.callDeadline !== null && now > l.datum.callDeadline;
      const sale = q.saleAmount(l.datum.collateralQty, a.priceNum, a.priceDen, s.liquidationDiscountBps);
      const split = q.splitLiquidation(sale, l.datum.principalLeft, l.datum.interestLeft);
      return {
        ...l, healthy, overdue,
        callable: !healthy && l.datum.callDeadline === null && now <= a.priceValidUntil,
        liquidatable: overdue || (deadlinePassed && !healthy),
        liquidation: { sale, ...split, fee: q.fee(split.interestPart, l.datum.feeBps) },
      };
    });
  }
  async fetchRef(ref: OutRef): Promise<UTxO> {
    const u = (await this.provider.fetchUTxOs(ref.txHash, ref.outputIndex)).find((x) => x.input.outputIndex === ref.outputIndex);
    if (!u) throw new Error(`${refKey(ref)} not found (already spent?)`);
    return u;
  }
  /** Collateral `owner` holds at the PLB. */
  async collateralOf(owner: Credential) {
    const us = await this.provider.fetchAddressUTxOs(this.w.plbAddress(owner));
    const held = us.filter((u) => qtyOf(u, this.issuer.unit) > 0n);
    return { utxos: held, qty: held.reduce((s, u) => s + qtyOf(u, this.issuer.unit), 0n) };
  }
  /** Registry nodes, for proofs: the node of a policy, or the node whose range covers it. */
  async registryNodes() {
    const us = await this.provider.fetchAddressUTxOs(this.w.addr(this.w.core.registryNodeCs));
    return us.filter((u) => u.output.amount.some((a) => a.unit.startsWith(this.w.core.registryNodeCs))).map((u) => {
      const f = fieldsOf(datumOf(u));
      return { utxo: u, key: bytes(f[0]), next: bytes(f[1]), json: datumOf(u) };
    });
  }
  async coreRefs() {
    const c = this.w.core;
    return { params: await this.utxoWith(this.w.addr(c.paramsPolicy), c.paramsPolicy + hex("ProtocolParams")) };
  }

  // --------------------------------------------------------- plumbing

  private async payer() {
    const utxos = await this.wallet.getUtxos();
    const { address, keyHash } = await walletKey(this.wallet);
    return { address, keyHash, utxos };
  }
  /** Validity bounds at slot starts: `upper` is exactly what the validator reads. */
  bounds(now = Date.now()) {
    return { lower: slotStart(this.builder, now - LAG_MS), upper: slotStart(this.builder, now + WINDOW_MS - LAG_MS) };
  }
  private marketScript(): PlutusScript | { reference: UTxO } {
    return (this.refUtxo ? { reference: this.refUtxo } : this.market.script) as never;
  }
  private refUtxo?: UTxO;
  private async loadRef() {
    const r = this.market.refScript;
    if (r && !this.refUtxo) this.refUtxo = await this.fetchRef(r).catch(() => undefined);
  }
  async build(label: string, parts: PartsInput, canSelect?: (u: OutRef) => boolean): Promise<BuiltTx> {
    const p = await this.payer();
    const all = [...(parts as never[]), metadata({ metadataLabel: 674, value: { msg: ["stocky", label] } })];
    return this.builder.build(all as never, { payer: { changeAddress: p.address, utxos: p.utxos }, ...(canSelect ? { canSelect: canSelect as never } : {}) });
  }
  /** Sign with the wallet and submit. Returns the transaction hash. */
  async send(built: BuiltTx): Promise<string> {
    const signed = await this.wallet.signTx(built.tx, true);
    return this.provider.submitTx(signed);
  }

  /** The withdrawals, PLB spends and proofs every collateral move needs. */
  private async cip113Parts(plbInputs: UTxO[], marketRedeemer: Data | ((tx: Ctx) => Data) | null, extraPolicies: string[] = []) {
    const c = this.w.core, iss = this.issuer;
    const [{ params }, nodes, issuerSettings] = await Promise.all([this.coreRefs(), this.registryNodes(), this.utxoWith(iss.settings.address, iss.settings.unit)]);
    const policies = new Set<string>(extraPolicies);
    for (const u of plbInputs) for (const a of u.output.amount) if (a.unit !== "lovelace") policies.add(a.unit.slice(0, 56));
    const proofs = [...policies].sort().map((policy) => {
      const own = nodes.find((n) => n.key === policy);
      if (own) return { node: own.utxo, exists: true };
      const cover = nodes.find((n) => n.key < policy && (policy < n.next || n.next === SENTINEL));
      if (!cover) throw new Error(`No registry node covers ${policy}`);
      return { node: cover.utxo, exists: false };
    });
    const creds = [c.programmableLogicGlobalHash, c.transferHash, iss.transfer.hash, ...(marketRedeemer ? [this.market.hash] : [])];
    const wdrlIdx = withdrawalIndexOf(creds.map((hash) => ({ hash, isScript: true })), { hash: c.programmableLogicGlobalHash, isScript: true });
    const refNodes = [...new Map(proofs.map((p) => [refKey(refOf(p.node)), p.node])).values()];
    return [
      ...plbInputs.map((u) => spend.plutus({
        utxo: u, script: c.programmableLogicBase, datum: u.output.plutusData ? "inline" : "none",
        redeemer: { data: ((tx: Ctx) => baseSpendRedeemer(tx.referenceInput(params), wdrlIdx)) as never },
      })),
      w0(c.programmableLogicGlobal, transferAct()),
      w0(c.transfer, (tx: Ctx) => mConStr0([proofs.map((p) => (p.exists ? mConStr0 : mConStr1)([tx.referenceInput(p.node)]))])),
      w0(iss.transfer, unitData),
      ...(marketRedeemer ? [w0(this.marketScript(), marketRedeemer)] : []),
      referenceInput({ utxo: params }), referenceInput({ utxo: issuerSettings }),
      ...refNodes.map((u) => referenceInput({ utxo: u })),
    ];
  }
  private async settingsRefs() {
    const [m, i] = await Promise.all([this.readMarket(), this.readIssuer()]);
    return { market: m, issuer: i, parts: [referenceInput({ utxo: m.utxo }), referenceInput({ utxo: i.utxo })] };
  }
  private payout(label: string, address: string, stable: bigint, id: string, lovelace = PAYOUT_LOVELACE) {
    return output({ label, address, value: { lovelace, ...(stable > 0n ? { [this.w.usdrf.unit]: stable } : {}) }, datum: { type: "inline", data: id } });
  }
  private loanOut(d: LoanDatum, label = "loan") {
    const m = this.market;
    return output({ label, address: m.loanAddress, value: { lovelace: d.lovelace, [this.issuer.unit]: d.collateralQty, [m.hash + d.id]: 1n }, datum: { type: "inline", data: loanDatumToData(d) } });
  }

  // ------------------------------------------------------------- pools

  /** Opens a pool owned by the wallet's key. Its id is the first input of the transaction. */
  async openPool(amount: bigint, rateBpsYear: bigint, maxTermMs: bigint, repayTo?: string): Promise<BuiltTx> {
    await this.loadRef();
    const p = await this.payer();
    const m = this.market;
    const seed = [...p.utxos].sort((a, b) => cmpRef(refOf(a), refOf(b)))[0];
    if (!seed) throw new Error("The wallet has no UTxOs");
    const id = nftNameFromRef(seed.input);
    const datum: PoolDatum = { owner: key(p.keyHash), repayTo: repayTo ?? p.address, rateBpsYear, maxTermMs };
    return this.build("open-pool", [
      spend.pubKey({ utxo: seed }),
      mint.plutus({ script: this.marketScript() as never, redeemer: { data: unitData }, assets: { [id]: 1n } }),
      w0(this.marketScript(), (tx: Ctx) => action.open(tx.output("pool"))),
      output({ label: "pool", address: m.poolAddress, value: { lovelace: POOL_LOVELACE, [m.hash + id]: 1n, [this.w.usdrf.unit]: amount }, datum: { type: "inline", data: poolDatumToData(datum) } }),
    ], (u) => cmpRef(u, refOf(seed)) >= 0);
  }

  /** Sets a pool's USDrf to `change.amount` and any datum field. Owner only. */
  async managePool(poolRef: OutRef, change: Partial<PoolDatum> & { amount?: bigint }): Promise<BuiltTx> {
    await this.loadRef();
    const pool = await this.fetchRef(poolRef);
    const m = this.market;
    const old = poolDatumFromJson(datumOf(pool), this.w.networkId);
    const nft = pool.output.amount.find((a) => a.unit.startsWith(m.hash))!.unit;
    const { amount, ...fields } = change;
    const datum = { ...old, ...fields };
    return this.build("manage-pool", [
      spend.plutus({ utxo: pool, script: this.marketScript() as never, datum: "inline", redeemer: { data: unitData } }),
      w0(this.marketScript(), (tx: Ctx) => action.manage(tx.output("pool"))),
      guard.pubKey({ keyHash: old.owner.hash }),
      output({ label: "pool", address: pool.output.address, value: { lovelace: lovelaceOf(pool), [nft]: 1n, ...((amount ?? qtyOf(pool, this.w.usdrf.unit)) > 0n ? { [this.w.usdrf.unit]: amount ?? qtyOf(pool, this.w.usdrf.unit) } : {}) }, datum: { type: "inline", data: poolDatumToData(datum) } }),
    ]);
  }

  async closePool(poolRef: OutRef): Promise<BuiltTx> {
    await this.loadRef();
    const pool = await this.fetchRef(poolRef);
    const m = this.market;
    const old = poolDatumFromJson(datumOf(pool), this.w.networkId);
    const nft = pool.output.amount.find((a) => a.unit.startsWith(m.hash))!.unit;
    return this.build("close-pool", [
      spend.plutus({ utxo: pool, script: this.marketScript() as never, datum: "inline", redeemer: { data: unitData } }),
      w0(this.marketScript(), action.manage(null)),
      mint.plutus({ script: this.marketScript() as never, redeemer: { data: unitData }, assets: { [nft.slice(56)]: -1n } }),
      guard.pubKey({ keyHash: old.owner.hash }),
    ]);
  }

  // ------------------------------------------------------------- loans

  /** Why a borrow would fail, or null. Same rules as the validator. */
  async borrowProblem(poolRef: OutRef, collateralQty: bigint, amount: bigint, termMs: bigint, now = Date.now()) {
    const [pool, { market, issuer }] = await Promise.all([this.fetchRef(poolRef), this.settingsRefs()]);
    const pd = poolDatumFromJson(datumOf(pool), this.w.networkId);
    const a = issuer.current, s = market.current;
    const { upper } = this.bounds(now);
    if (upper > a.priceValidUntil) return "The issuer's price is stale";
    if (amount <= 0n) return "The amount must be above zero";
    if (amount > qtyOf(pool, this.w.usdrf.unit)) return "The pool does not hold that much USDrf";
    if (termMs <= 0n || termMs > pd.maxTermMs || termMs > s.maxTermMs) return "The term is longer than the pool or the market allow";
    const debt = amount + q.interest(amount, pd.rateBpsYear, termMs);
    if (!q.isHealthy(debt, collateralQty, a.priceNum, a.priceDen, s.maxLtvBps)) return "The debt would be above the limit for this collateral";
    return null;
  }

  async borrow(poolRef: OutRef, collateralQty: bigint, amount: bigint, termMs: bigint): Promise<BuiltTx> {
    const problem = await this.borrowProblem(poolRef, collateralQty, amount, termMs);
    if (problem) throw new Error(problem);
    await this.loadRef();
    const p = await this.payer();
    const m = this.market, iss = this.issuer;
    const [pool, refs, held] = await Promise.all([this.fetchRef(poolRef), this.settingsRefs(), this.collateralOf(key(p.keyHash))]);
    const pd = poolDatumFromJson(datumOf(pool), this.w.networkId);
    // Smallest set of the borrower's collateral UTxOs that covers the amount; the rest goes back.
    const picked: UTxO[] = [];
    let got = 0n;
    for (const u of [...held.utxos].sort((a, b) => Number(qtyOf(b, iss.unit) - qtyOf(a, iss.unit)))) {
      if (got >= collateralQty) break;
      picked.push(u); got += qtyOf(u, iss.unit);
    }
    if (got < collateralQty) throw new Error(`The wallet holds ${held.qty} of the collateral at the PLB, ${collateralQty} needed`);
    const { lower, upper } = this.bounds();
    const id = nftNameFromRef(pool.input);
    const datum: LoanDatum = {
      id, borrower: p.address, borrowerOwner: key(p.keyHash), lender: pd.repayTo,
      principalLeft: amount, interestLeft: q.interest(amount, pd.rateBpsYear, termMs), due: upper + Number(termMs),
      collateralQty, feeBps: refs.market.current.feeBps, lovelace: LOAN_LOVELACE, callDeadline: null,
    };
    const change = got - collateralQty;
    return this.build("borrow", [
      guard.pubKey({ keyHash: p.keyHash }),
      spend.plutus({ utxo: pool, script: this.marketScript() as never, datum: "inline", redeemer: { data: unitData } }),
      ...(await this.cip113Parts(picked, (tx: Ctx) => action.borrow(amount, termMs, tx.output("pool"), tx.output("loan")))),
      mint.plutus({ script: this.marketScript() as never, redeemer: { data: unitData }, assets: { [id]: 1n } }),
      output({ label: "pool", address: pool.output.address, value: Object.fromEntries(pool.output.amount.map((a) => [a.unit, BigInt(a.quantity) - (a.unit === this.w.usdrf.unit ? amount : 0n)]).filter(([, v]) => (v as bigint) > 0n)), datum: { type: "inline", data: poolDatumToData(pd) } }),
      this.loanOut(datum),
      output({ address: p.address, value: { lovelace: PAYOUT_LOVELACE, [this.w.usdrf.unit]: amount } }),
      ...(change > 0n ? [output({ address: this.w.plbAddress(key(p.keyHash)), value: { lovelace: 1_500_000n, [iss.unit]: change } })] : []),
      ...refs.parts,
      validity({ from: lower, until: upper }),
    ]);
  }

  private async loan(loanRef: OutRef) {
    const utxo = await this.fetchRef(loanRef);
    return { utxo, datum: loanDatumFromJson(datumOf(utxo), this.w.networkId) };
  }

  /** Pays `amount` of the debt, interest first. The whole debt closes the loan and returns the collateral. */
  async pay(loanRef: OutRef, amount: bigint): Promise<BuiltTx> {
    await this.loadRef();
    const { utxo, datum: l } = await this.loan(loanRef);
    const debt = l.principalLeft + l.interestLeft;
    if (amount <= 0n || amount > debt) throw new Error(`Pay between 1 and ${debt}`);
    const [ip, pp] = q.splitPayment(amount, l.interestLeft);
    const fee = q.fee(ip, l.feeBps);
    const m = this.market;
    const full = amount === debt;
    // A partial payment that makes a called loan healthy again clears the call.
    let next: LoanDatum = { ...l, principalLeft: l.principalLeft - pp, interestLeft: l.interestLeft - ip };
    let refs: Awaited<ReturnType<Stocky["settingsRefs"]>> | null = null;
    if (!full && l.callDeadline !== null) {
      refs = await this.settingsRefs();
      const a = refs.issuer.current;
      if (q.isHealthy(next.principalLeft + next.interestLeft, next.collateralQty, a.priceNum, a.priceDen, refs.market.current.maxLtvBps)) next = { ...next, callDeadline: null };
    }
    const clears = next.callDeadline !== l.callDeadline;
    const { lower, upper } = this.bounds();
    return this.build(full ? "pay-all" : "pay", [
      ...(await this.cip113Parts([utxo], (tx: Ctx) => action.pay(amount, tx.output("next"), tx.output("lender"), fee > 0n ? tx.output("treasury") : 0), [m.hash])),
      ...(full ? [
        mint.plutus({ script: this.marketScript() as never, redeemer: { data: unitData }, assets: { [l.id]: -1n } }),
        output({ label: "next", address: this.w.plbAddress(l.borrowerOwner), value: { lovelace: l.lovelace, [this.issuer.unit]: l.collateralQty }, datum: { type: "inline", data: l.id } }),
      ] : [this.loanOut(next, "next")]),
      this.payout("lender", l.lender, amount - fee, l.id),
      ...(fee > 0n ? [this.payout("treasury", m.treasury, fee, l.id)] : []),
      ...(clears && refs ? [...refs.parts, validity({ from: lower, until: upper })] : []),
    ]);
  }

  async addCollateral(loanRef: OutRef, qty: bigint): Promise<BuiltTx> {
    await this.loadRef();
    const p = await this.payer();
    const { utxo, datum: l } = await this.loan(loanRef);
    const held = await this.collateralOf(key(p.keyHash));
    const iss = this.issuer;
    const picked: UTxO[] = [];
    let got = 0n;
    for (const u of held.utxos) { if (got >= qty) break; picked.push(u); got += qtyOf(u, iss.unit); }
    if (got < qty) throw new Error(`The wallet holds ${held.qty} of the collateral, ${qty} needed`);
    let next: LoanDatum = { ...l, collateralQty: l.collateralQty + qty };
    let refs: Awaited<ReturnType<Stocky["settingsRefs"]>> | null = null;
    if (l.callDeadline !== null) {
      refs = await this.settingsRefs();
      const a = refs.issuer.current;
      if (q.isHealthy(next.principalLeft + next.interestLeft, next.collateralQty, a.priceNum, a.priceDen, refs.market.current.maxLtvBps)) next = { ...next, callDeadline: null };
    }
    const { lower, upper } = this.bounds();
    return this.build("add-collateral", [
      guard.pubKey({ keyHash: p.keyHash }),
      ...(await this.cip113Parts([utxo, ...picked], (tx: Ctx) => action.addCollateral(tx.output("loan")), [this.market.hash])),
      this.loanOut(next),
      ...(got > qty ? [output({ address: this.w.plbAddress(key(p.keyHash)), value: { lovelace: 1_500_000n, [iss.unit]: got - qty } })] : []),
      ...(refs && next.callDeadline !== l.callDeadline ? [...refs.parts, validity({ from: lower, until: upper })] : []),
    ]);
  }

  async call(loanRef: OutRef): Promise<BuiltTx> {
    await this.loadRef();
    const { utxo, datum: l } = await this.loan(loanRef);
    const refs = await this.settingsRefs();
    const a = refs.issuer.current, s = refs.market.current;
    if (l.callDeadline !== null) throw new Error("The loan is already called");
    if (q.isHealthy(l.principalLeft + l.interestLeft, l.collateralQty, a.priceNum, a.priceDen, s.maxLtvBps)) throw new Error("The loan is healthy: it cannot be called");
    const { lower, upper } = this.bounds();
    if (upper > a.priceValidUntil) throw new Error("The issuer's price is stale");
    return this.build("call", [
      ...(await this.cip113Parts([utxo], (tx: Ctx) => action.call(tx.output("loan")), [this.market.hash])),
      this.loanOut({ ...l, callDeadline: upper + Number(s.graceMs) }),
      ...refs.parts,
      validity({ from: lower, until: upper }),
    ]);
  }

  /** The wallet buys the whole collateral at the discount; it must be in `liquidators` and an enabled holder. */
  async liquidate(loanRef: OutRef): Promise<BuiltTx> {
    await this.loadRef();
    const p = await this.payer();
    const { utxo, datum: l } = await this.loan(loanRef);
    const refs = await this.settingsRefs();
    const a = refs.issuer.current, s = refs.market.current;
    if (!s.liquidators.includes(p.keyHash)) throw new Error("The wallet is not in liquidators");
    if (!a.holders.some((h) => h.hash === p.keyHash)) throw new Error("The wallet is not an enabled holder");
    const { lower, upper } = this.bounds();
    const healthy = q.isHealthy(l.principalLeft + l.interestLeft, l.collateralQty, a.priceNum, a.priceDen, s.maxLtvBps);
    if (!(lower > l.due || (l.callDeadline !== null && lower > l.callDeadline && !healthy))) throw new Error("The loan is neither overdue nor past a call deadline while unhealthy");
    const sale = q.saleAmount(l.collateralQty, a.priceNum, a.priceDen, s.liquidationDiscountBps);
    const { toLender, interestPart, surplus } = q.splitLiquidation(sale, l.principalLeft, l.interestLeft);
    const fee = q.fee(interestPart, l.feeBps);
    return this.build("liquidate", [
      guard.pubKey({ keyHash: p.keyHash }),
      ...(await this.cip113Parts([utxo], (tx: Ctx) => action.liquidate(tx.output("lender"), fee > 0n ? tx.output("treasury") : 0, tx.output("borrower")), [this.market.hash])),
      mint.plutus({ script: this.marketScript() as never, redeemer: { data: unitData }, assets: { [l.id]: -1n } }),
      this.payout("lender", l.lender, toLender - fee, l.id),
      ...(fee > 0n ? [this.payout("treasury", this.market.treasury, fee, l.id)] : []),
      this.payout("borrower", l.borrower, surplus, l.id, l.lovelace),
      output({ address: this.w.plbAddress(key(p.keyHash)), value: { lovelace: 1_500_000n, [this.issuer.unit]: l.collateralQty } }),
      ...refs.parts,
      validity({ from: lower, until: upper }),
    ]);
  }

  // ------------------------------------------------------------- tokens

  /** Moves the wallet's collateral to another owner's PLB address. Fails on-chain unless `to` is an enabled holder. */
  async transferCollateral(to: Credential, qty: bigint): Promise<BuiltTx> {
    const p = await this.payer();
    const held = await this.collateralOf(key(p.keyHash));
    const iss = this.issuer;
    const picked: UTxO[] = [];
    let got = 0n;
    for (const u of held.utxos) { if (got >= qty) break; picked.push(u); got += qtyOf(u, iss.unit); }
    if (got < qty) throw new Error(`The wallet holds ${held.qty} of the collateral, ${qty} needed`);
    return this.build("transfer", [
      guard.pubKey({ keyHash: p.keyHash }),
      ...(await this.cip113Parts(picked, null)),
      output({ address: this.w.plbAddress(to), value: { lovelace: 1_500_000n, [iss.unit]: qty } }),
      ...(got > qty ? [output({ address: this.w.plbAddress(key(p.keyHash)), value: { lovelace: 1_500_000n, [iss.unit]: got - qty } })] : []),
    ]);
  }

  /** Test USDrf: anyone can mint it. */
  async mintUsdrf(qty: bigint, to?: string): Promise<BuiltTx> {
    const p = await this.payer();
    return this.build("faucet-usdrf", [
      mint.plutus({ script: this.w.usdrf.script, redeemer: { data: unitData }, assets: { [this.w.usdrf.name]: qty } }),
      output({ address: to ?? p.address, value: { lovelace: PAYOUT_LOVELACE, [this.w.usdrf.unit]: qty } }),
    ]);
  }
}

export { settingsDatumToData };
export type { CoreConfig, CoreScripts, Credential };
