// The Stocky lending market: scripts derived from a deployment record, datum
// codecs matching on-chain/lib/stocky/types.ak, chain readers and one builder
// per protocol action. Framework-agnostic: works with a MeshWallet in Node and
// a CIP-30 wallet in the browser. Spec: spec/lending.md, spec/card.md (wins).
import {
  addressToData,
  applyScript,
  baseSpendRedeemer,
  type CoreConfig,
  type CoreScripts,
  type Credential,
  credentialToData,
  nftNameFromRef,
  outputRefToData,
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
  CachedFetcher,
  collateral,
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
  toMeshUtxo,
  TxBuildError,
  TxBuilder,
  type UTxO,
  utxosAfter,
  validity,
  withdrawal,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";
import { applyCoreScripts } from "./cip113/scripts.js";
import { issuanceMintCompiledCode } from "./cip113/blueprint.js";
import * as q from "./quote.js";
import { bytes as hexBytes, resolveTx3, type Trp } from "./tx3.js";
import type { MarketSettings, PoolDatum } from "./quote.js";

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
  /**
   * The market's stable. `policy` names a real one (mainnet USDM) and `nameHex` its on-chain asset name when it is
   * not plain text (USDM's carries the CIP-68 label); without `policy`, the test token minted from `tag`, which anyone can mint.
   */
  usdrf: { tag: string; name: string; decimals: number; policy?: string; nameHex?: string };
  /**
   * `ticker` is the name the app shows; `name` is the asset name on-chain. `param` is `rwa_issuance`'s
   * `asset` for an asset made with `asset-create` (`assetParam`); without it, the bare name (lXAU's).
   */
  collateral: { name: string; ticker?: string; decimals: number; param?: string };
  issuer?: { key: string; settings: SettingsRecord };
  /** The mock feed: a one-shot NFT the operator republishes from `source`. */
  oracle?: { key: string; seed: OutRef; source?: { api: "coingecko"; id: string } };
  /** The first market: one per collateral token, its own pool, settings and feed. */
  /** `buyer`: key hash of who buys back a liquidated line's collateral, the only one who may liquidate. The issuer's key when absent. */
  market?: { seed: OutRef; settings: SettingsRecord; treasury: string; buyer?: string; refScript?: OutRef };
  txs: Record<string, string>;
  /** Derived hashes and addresses, written for people and explorers. Never read back. */
  summary?: Record<string, string>;
  /** Every market after the first, on the same core, issuer and USDrf. `marketsOf` lists them all. */
  markets?: MarketRecord[];
};
/** A market beyond the first: its collateral, feed and market, with its own txs and summary (only what differs from the first's). */
export type MarketRecord = Pick<Deployment, "collateral" | "oracle" | "market" | "txs" | "summary">;

/** Every market of a deployment as a deployment of its own, the first market first. Pure. */
export function marketsOf(dep: Deployment): Deployment[] {
  const { markets = [], ...first } = dep;
  return [first, ...markets.map((m) => ({ ...first, collateral: m.collateral, oracle: m.oracle, market: m.market, txs: m.txs, summary: m.summary }))];
}

export const hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");
export const unitData = mConStr0([]);
const key = (hash: string): Credential => ({ kind: "key", hash });
const withHash = (s: PlutusScript) => Object.assign(s, { hash: scriptHashOf(s) });
export type Script = ReturnType<typeof withHash>;

export const POOL_NAME = hex("pool");
export const SHARE_NAME = hex("share");
export const FEED_NAME = hex("OracleFeed");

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
  const usdrfPolicy = dep.usdrf.policy ?? usdrfScript.hash;
  const usdrfName = dep.usdrf.nameHex ?? hex(dep.usdrf.name);
  const usdrf = { script: usdrfScript, policy: usdrfPolicy, name: usdrfName, unit: usdrfPolicy + usdrfName, faucet: !dep.usdrf.policy };
  const world = {
    dep, networkId: n, core, plb, usdrf,
    addr: (h: string, stake?: Credential) => scriptAddressOf(h, n, stake && { hash: stake.hash, isScript: stake.kind === "script" }),
    reward: (h: string) => rewardAddressOf(h, n),
    /** Where `owner` holds CIP-113 tokens. */
    plbAddress: (owner: Credential) => scriptAddressOf(plb, n, { hash: owner.hash, isScript: owner.kind === "script" }),
    issuer: undefined as undefined | ReturnType<typeof issuerOf>,
    oracle: undefined as undefined | ReturnType<typeof oracleOf>,
    market: undefined as undefined | ReturnType<typeof marketOf>,
  };
  function issuerOf(rec: NonNullable<Deployment["issuer"]>) {
    const settings = settingsOf(rec.settings, n);
    const thirdParty = withHash(applyScript(code("rwa_third_party.withdraw"), []));
    /** One CIP-113 asset of this issuer: `param` is `rwa_issuance`'s `asset`, the asset name on-chain is `hex(ticker)`. */
    const assetOf = (param: string, ticker: string, decimals: number) => {
      const issuance = withHash(applyScript(code("rwa_issuance.withdraw"), [rec.key, param]));
      const issuanceMint = withHash(applyScript(issuanceMintCompiledCode, [mConStr1([issuance.hash]), core.paramsPolicy]));
      const policy = issuanceMint.hash;
      const transfer = withHash(applyScript(code("rwa_transfer.withdraw"), [settings.policy, plb, policy]));
      const name = hex(ticker);
      return { param, ticker, decimals, issuance, issuanceMint, transfer, policy, name, unit: policy + name };
    };
    // lXAU keeps its first parameter, the bare asset name; a collateral made by asset-create has its `param`.
    const c = dep.collateral;
    const collateral = { ...assetOf(c.param ?? hex(c.name), c.name, c.decimals), ticker: c.ticker ?? c.name };
    return {
      key: rec.key, settings, thirdParty, ...collateral, collateral,
      /** An asset created later, from its catalog record (`assetParam`). Throws on a record that is not one. */
      asset: (param: string) => { const a = assetFromParam(param); return assetOf(param, a.ticker, a.decimals); },
      /** Where the asset records sit: the core's always-fail script, staked to the issuer settings, so nothing ever spends them. */
      catalog: scriptAddressOf(core.alwaysFailHash, n, { hash: settings.policy, isScript: true }),
    };
  }
  function oracleOf(rec: NonNullable<Deployment["oracle"]>) {
    const s = withHash(applyScript(code("mock_oracle.mint"), [rec.key, outputRefToData(rec.seed)]));
    return { script: s, policy: s.hash, unit: s.hash + FEED_NAME, address: scriptAddressOf(s.hash, n), key: rec.key };
  }
  function marketOf(rec: NonNullable<Deployment["market"]>, issuer: ReturnType<typeof issuerOf>) {
    const settings = settingsOf(rec.settings, n);
    const buyer = rec.buyer ?? issuer.key;
    const cfg = mConStr0([outputRefToData(rec.seed), settings.policy, plb, [issuer.policy, issuer.name], [usdrf.policy, usdrf.name], addressToData(rec.treasury), credentialToData(key(buyer))]);
    const s = withHash(applyScript(code("market.withdraw"), [cfg]));
    return {
      settings, script: s, hash: s.hash, treasury: rec.treasury, buyer, refScript: rec.refScript, seed: rec.seed,
      poolAddress: scriptAddressOf(s.hash, n),
      poolUnit: s.hash + POOL_NAME,
      shareUnit: s.hash + SHARE_NAME,
      /** Lines sit at the pool's address: the market's payment credential, no stake. */
      lineAddress: scriptAddressOf(s.hash, n),
      /** Vaults: the market's collateral at the PLB, datum the line id. */
      vaultAddress: scriptAddressOf(plb, n, { hash: s.hash, isScript: true }),
    };
  }
  if (dep.issuer) world.issuer = issuerOf(dep.issuer);
  if (dep.oracle) world.oracle = oracleOf(dep.oracle);
  if (dep.market && world.issuer) world.market = marketOf(dep.market, world.issuer);
  return world;
}
export type World = ReturnType<typeof derive>;
export type IssuedAsset = NonNullable<World["issuer"]>["collateral"];

/**
 * `rwa_issuance`'s `asset` for an asset created after the deployment: one byte of
 * decimals, then the name. Both are bound into the policy, so a record cannot lie about them.
 */
export function assetParam(ticker: string, decimals: number): string {
  const name = hex(ticker);
  if (!/^[\x21-\x7e]{1,31}$/.test(ticker)) throw new Error("A ticker is 1 to 31 printable characters, no spaces");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) throw new Error("Decimals go from 0 to 18");
  return decimals.toString(16).padStart(2, "0") + name;
}
export function assetFromParam(param: string): { ticker: string; decimals: number } {
  if (!/^([0-9a-f]{2})+$/.test(param) || param.length < 4) throw new Error("Not an asset record");
  const ticker = new TextDecoder().decode(new Uint8Array(param.slice(2).match(/../g)!.map((b) => parseInt(b, 16))));
  const decimals = parseInt(param.slice(0, 2), 16);
  if (assetParam(ticker, decimals) !== param) throw new Error("Not an asset record");
  return { ticker, decimals };
}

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
  if (w.oracle) Object.assign(s, { oraclePolicy: w.oracle.policy, oracleUnit: w.oracle.unit, oracleAddress: w.oracle.address });
  if (w.market) Object.assign(s, {
    marketSettingsPolicy: w.market.settings.policy, marketSettingsAddress: w.market.settings.address,
    market: w.market.hash, poolAddress: w.market.poolAddress, shareUnit: w.market.shareUnit, vaultAddress: w.market.vaultAddress,
  });
  return s;
}

// -------------------------------------------------------------------- types

export type { MarketSettings, PoolDatum };
export type IssuerKyc = { holders: Credential[] };
/** A card of a line: quote.ts's Card plus who may spend it. */
export type LineCard = q.Card & { holder: Credential };
export type LineDatum = {
  id: string; owner: Credential; borrower: string; debtNorm: bigint; collateralQty: bigint;
  creditLimit: bigint; periodMs: bigint; cards: LineCard[]; lovelace: bigint;
  /** POSIX ms: the debt must be zero by then; past it plus the grace the buyer may liquidate. */
  due: bigint;
};
export type Settings<T> = { utxo: UTxO; current: T; next: T | null; nextApply: number | null };
/** The feed's datum in Charli3's format: price times the market's scale, POSIX ms. */
export type Price = { price: bigint; created: number; expiry: number };

// ------------------------------------------------------------------ encoders

export const kycToData = (k: IssuerKyc): Data => mConStr0([k.holders.map(credentialToData)]);
export const marketSettingsToData = (m: MarketSettings): Data =>
  mConStr0([m.rateBpsYear, m.feeBps, m.maxLtvBps, m.liquidationThresholdBps, m.liquidationBonusBps, m.liquidationFeeBps, m.oraclePolicy, m.oracleName, m.oracleScale, m.oracleMaxAgeMs, m.graceMs]);
export const poolDatumToData = (p: PoolDatum): Data =>
  mConStr0([p.totalShares, p.borrowedNorm, p.index, p.lastAccrual, p.reserve, p.rateBpsYear, p.feeBps]);
const boolToData = (b: boolean) => (b ? mConStr1([]) : mConStr0([]));
export const cardToData = (c: LineCard): Data =>
  mConStr0([credentialToData(c.holder), c.limit, c.spent, c.periodStart, boolToData(c.frozen)]);
export const lineDatumToData = (l: LineDatum): Data =>
  mConStr0([l.id, credentialToData(l.owner), addressToData(l.borrower), l.debtNorm, l.collateralQty, l.creditLimit, l.periodMs, l.cards.map(cardToData), l.lovelace, l.due]);
/** Charli3: 121([_ 123([_ {_ 0: price, 1: created, 2: expiry }])]) */
export const priceToData = (p: Price): Data =>
  mConStr0([{ alternative: 2, fields: [new Map<Data, Data>([[0, p.price], [1, p.created], [2, p.expiry]])] } as Data]);

const con = (alternative: number, fields: Data[]) => ({ alternative, fields }) as Data;
export const action = {
  create: (poolOutIx: number) => con(0, [poolOutIx]),
  deposit: (amount: bigint, poolOutIx: number) => con(1, [amount, poolOutIx]),
  withdraw: (shares: bigint, poolOutIx: number) => con(2, [shares, poolOutIx]),
  openLine: (lineOutIx: number, vaultOutIx: number) => con(3, [lineOutIx, vaultOutIx]),
  manageLine: (lineOutIx: number) => con(4, [lineOutIx]),
  spend: (cardIx: number, amount: bigint, poolOutIx: number, lineOutIx: number) => con(5, [cardIx, amount, poolOutIx, lineOutIx]),
  repay: (amount: bigint, poolOutIx: number, lineOutIx: number) => con(6, [amount, poolOutIx, lineOutIx]),
  addCollateral: (lineOutIx: number, vaultOutIx: number) => con(7, [lineOutIx, vaultOutIx]),
  withdrawCollateral: (qty: bigint, lineOutIx: number, vaultOutIx: number) => con(8, [qty, lineOutIx, vaultOutIx]),
  closeLine: (ownerOutIx: number) => con(9, [ownerOutIx]),
  liquidate: (poolOutIx: number, borrowerOutIx: number) => con(10, [poolOutIx, borrowerOutIx]),
  sync: (poolOutIx: number) => con(11, [poolOutIx]),
  collect: (amount: bigint, poolOutIx: number, treasuryOutIx: number) => con(12, [amount, poolOutIx, treasuryOutIx]),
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

export const kycFromJson = (j: J): IssuerKyc => ({ holders: fieldsOf(j)[0].list.map(credOf) });
export function marketSettingsFromJson(j: J): MarketSettings {
  const f = fieldsOf(j);
  return {
    rateBpsYear: int(f[0]), feeBps: int(f[1]), maxLtvBps: int(f[2]), liquidationThresholdBps: int(f[3]), liquidationBonusBps: int(f[4]), liquidationFeeBps: int(f[5]),
    oraclePolicy: bytes(f[6]), oracleName: bytes(f[7]), oracleScale: int(f[8]), oracleMaxAgeMs: int(f[9]), graceMs: int(f[10]),
  };
}
export function poolDatumFromJson(j: J): PoolDatum {
  const [s, b, i, t, r, rate, fee] = fieldsOf(j).map(int);
  return { totalShares: s!, borrowedNorm: b!, index: i!, lastAccrual: t!, reserve: r!, rateBpsYear: rate!, feeBps: fee! };
}
export function cardFromJson(j: J): LineCard {
  const f = fieldsOf(j);
  return { holder: credOf(f[0]), limit: int(f[1]), spent: int(f[2]), periodStart: int(f[3]), frozen: conOf(f[4]) === 1 };
}
export function lineDatumFromJson(j: J, networkId: 0 | 1): LineDatum {
  const f = fieldsOf(j);
  return {
    id: bytes(f[0]), owner: credOf(f[1]), borrower: serializeAddressObj(f[2], networkId), debtNorm: int(f[3]), collateralQty: int(f[4]),
    creditLimit: int(f[5]), periodMs: int(f[6]), cards: f[7].list.map(cardFromJson), lovelace: int(f[8]), due: int(f[9]),
  };
}
export function priceFromJson(j: J): Price {
  const generic = fieldsOf(j)[0];
  if (conOf(generic) !== 2) throw new Error("The feed's datum is not GenericData");
  const map: { k: J; v: J }[] = fieldsOf(generic)[0].map;
  const get = (k: number) => { const e = map.find((x) => Number(int(x.k)) === k); if (!e) throw new Error(`The feed has no key ${k}`); return int(e.v); };
  return { price: get(0), created: Number(get(1)), expiry: Number(get(2)) };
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
const SENTINEL = "ff".repeat(30);
/** Ledger order of inputs: by transaction hash, then index. */
export const cmpRef = (a: OutRef, b: OutRef) => (a.txHash === b.txHash ? a.outputIndex - b.outputIndex : a.txHash < b.txHash ? -1 : 1);
const maxOf = (a: bigint, b: bigint) => (a > b ? a : b);
const assetsOf = (u: UTxO) => Object.fromEntries(u.output.amount.map((a) => [a.unit, BigInt(a.quantity)])) as Record<string, bigint>;

/** `max_cards` of math.ak. */
export const MAX_CARDS = 8;
export const PERIOD_MS = 30n * q.DAY_MS;

/** Why `amount` cannot be spent on card `cardIx` at `now`, or null. The checks of the validator's Spend. */
export function spendProblem(d: LineDatum, cardIx: number, amount: bigint, now: bigint, index: bigint, price: bigint, s: MarketSettings, cash: bigint): string | null {
  const card = d.cards[cardIx];
  if (!card) return `The line has no card ${cardIx}`;
  if (card.frozen) return "The card is frozen";
  if (now > d.due) return "The line is past its due date: repay and close it";
  if (amount <= 0n) return "The amount must be above zero";
  if (amount > cash) return "The pool does not hold that much USDrf";
  const { spentBase } = q.cardPeriod(card, d.periodMs, now);
  if (spentBase + amount > card.limit) return `Over the card's limit: ${card.limit - spentBase} left this period`;
  const debt = q.debtOf(d.debtNorm + q.normOfBorrow(amount, index), index);
  if (debt > d.creditLimit) return "Over the line's credit limit";
  if (!q.borrowable(debt, d.collateralQty, price, s)) return "The debt would be above the borrow limit for this collateral";
  return null;
}

/** The line after card `cardIx` spends `amount` at `now`: what Spend's line output must be. */
export function afterSpend(d: LineDatum, cardIx: number, amount: bigint, now: bigint, index: bigint): { datum: LineDatum; norm: bigint } {
  const norm = q.normOfBorrow(amount, index);
  const cards = d.cards.map((c, i) => {
    if (i !== cardIx) return c;
    const { spentBase, periodStart } = q.cardPeriod(c, d.periodMs, now);
    return { ...c, spent: spentBase + amount, periodStart };
  });
  return { datum: { ...d, debtNorm: d.debtNorm + norm, cards }, norm };
}

/** Payment key hash and change address of a wallet. */
export async function walletKey(wallet: { getChangeAddress(): Promise<string> }) {
  const address = await wallet.getChangeAddress();
  return { address, keyHash: deserializeAddress(address).pubKeyHash };
}

type Ctx = { referenceInput: (u: UTxO) => number; output: (l: string) => number };
type Redeemer = Data | ((tx: Ctx) => Data);
const w0 = (s: PlutusScript | { reference: UTxO }, data: Redeemer, label?: string) =>
  withdrawal.plutus({ script: s as never, redeemer: { data: data as never }, amount: 0n, label });

const LINE_LOVELACE = 5_000_000n; // enough for a datum with MAX_CARDS cards
const VAULT_LOVELACE = 2_000_000n;
const PAYOUT_LOVELACE = 1_500_000n;
const WINDOW_MS = 300_000; // validity window, under the validator's 10 minutes
const LAG_MS = 60_000; // lower bound behind the wall clock, for a node that lags
const COLLATERAL_LOVELACE = 5_000_000n;
/** What a wallet with no UTxO fit for collateral is told. */
export const NO_COLLATERAL = "Your wallet needs 5 ADA in a clean UTxO (ADA only) as collateral. In Lace: Settings, Collateral.";

/**
 * The transactions this process sent a moment ago. A provider (and Lace) lists a
 * wallet's UTxOs some seconds behind the chain, and its replicas disagree while a block spreads: a
 * build right after another one would spend inputs that one already spent. Every build takes these
 * as `after`, so their inputs are left alone and their change is spendable, and every read of an address
 * (the pool, a line, the wallet) comes after them too.
 * ponytail: kept by time, not until seen (a read can list a transaction and the next one not); a
 * transaction that never lands holds its inputs back for SENT_MS. Drop it on a failed wait if that hurts.
 */
const SENT_MS = 180_000;
let sent: { built: BuiltTx; at: number }[] = [];
const justSent = (now = Date.now()) => (sent = sent.filter((x) => now - x.at < SENT_MS)).map((x) => x.built);
/** `read`, the UTxOs a provider lists at `address`, as they are after the transactions just sent: less what they spend, plus what they leave there. */
const afterSent = (read: UTxO[], address: string, after = justSent()): UTxO[] =>
  after.length ? utxosAfter(read, after, (o) => o.address === address).map(toMeshUtxo) : read;

/**
 * The one collateral of every transaction that runs a script: the UTxO the wallet sets aside
 * (`aside`, CIP-30 `getCollateral`), else its smallest UTxO holding ADA alone, 5 ADA or more.
 * Null when there is none. Pure; tested in lending.test.ts.
 */
export function scriptCollateral(utxos: UTxO[], aside: UTxO[] = []): UTxO | null {
  const fit = (u: UTxO) => u.output.amount.length === 1 && lovelaceOf(u) >= COLLATERAL_LOVELACE;
  const byLovelace = (a: UTxO, b: UTxO) => Number(lovelaceOf(a) - lovelaceOf(b));
  return aside.find(fit) ?? utxos.filter(fit).sort(byLovelace)[0] ?? null;
}
/** Whether any of the parts runs a Plutus script, so the transaction needs collateral. */
const runsPlutus = (parts: unknown[]) => parts.flat(Infinity as 1).some((p) => (p as { witness?: { type?: string } } | null)?.witness?.type === "plutus");

export type Provider = IFetcher & ISubmitter;
export type Wallet = {
  getChangeAddress(): Promise<string>;
  getUtxos(): Promise<UTxO[]>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
};

/** The pool as the screens and the builders read it. */
export type Pool = { utxo: UTxO; datum: PoolDatum; cash: bigint };
export type Line = { ref: string; utxo: UTxO; datum: LineDatum };
/** A card of some line, with its index there. */
export type HeldCard = { line: Line; cardIx: number; card: LineCard };

/** A market read at `now`, every derived number from quote.ts. */
export type MarketView = Awaited<ReturnType<Stocky["marketView"]>>;

// ------------------------------------------------------------------- market

/**
 * One deployment, one provider, one wallet. Readers need no wallet; builders
 * return an unsigned BuiltTx and `send` signs and submits it.
 */
export class Stocky {
  readonly w: World;
  readonly builder: TxBuilder;
  /** `trp`: resolve the Tx3 transactions there (spec/tx3.md); without it every builder uses MeshJS. */
  constructor(readonly input: { deployment: Deployment; provider: Provider; network: NetworkInput; wallet?: Wallet; trp?: Trp | null }) {
    this.w = derive(input.deployment);
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }
  get provider() { return this.input.provider; }
  get issuer() { if (!this.w.issuer) throw new Error("No issuer in the deployment"); return this.w.issuer; }
  get market() { if (!this.w.market) throw new Error("No market in the deployment: run market-deploy"); return this.w.market; }
  get wallet() { if (!this.input.wallet) throw new Error("No wallet connected"); return this.input.wallet; }

  // ----------------------------------------------------------- readers

  /** The UTxOs at `address`, after the transactions just sent. */
  async at(address: string): Promise<UTxO[]> {
    return afterSent(await this.provider.fetchAddressUTxOs(address), address);
  }
  async utxoWith(address: string, unit: string): Promise<UTxO> {
    const u = (await this.at(address)).find((x) => qtyOf(x, unit) > 0n);
    if (!u) throw new Error(`No UTxO with ${unit.slice(0, 16)}… at ${address.slice(0, 24)}…`);
    return u;
  }
  async readIssuer(): Promise<Settings<IssuerKyc>> {
    const s = this.issuer.settings;
    return settingsFromJson(await this.utxoWith(s.address, s.unit), kycFromJson);
  }
  async readMarket(): Promise<Settings<MarketSettings>> {
    const s = this.market.settings;
    return settingsFromJson(await this.utxoWith(s.address, s.unit), marketSettingsFromJson);
  }
  /** The feed the settings name: the mock at its known address, any other by its NFT. */
  async readPrice(s: MarketSettings): Promise<{ utxo: UTxO } & Price> {
    const unit = s.oraclePolicy + s.oracleName;
    const address = this.w.oracle?.unit === unit ? this.w.oracle.address : (await this.provider.fetchAssetAddresses(unit))[0]?.address;
    if (!address) throw new Error(`No feed holds ${unit.slice(0, 16)}…`);
    const utxo = await this.utxoWith(address, unit);
    return { utxo, ...priceFromJson(datumOf(utxo)) };
  }
  async readPool(): Promise<Pool> {
    const m = this.market;
    const utxo = await this.utxoWith(m.poolAddress, m.poolUnit);
    return { utxo, datum: poolDatumFromJson(datumOf(utxo)), cash: qtyOf(utxo, this.w.usdrf.unit) };
  }
  /** Every line of the market: a UTxO at the line address with one 32-byte market token and its datum. */
  async lines(): Promise<Line[]> {
    const m = this.market;
    const us = await this.at(m.lineAddress);
    return us.flatMap((u) => {
      const own = u.output.amount.filter((a) => a.unit.startsWith(m.hash));
      if (own.length !== 1 || own[0]!.unit.length !== 56 + 64 || !u.output.plutusData) return [];
      try {
        const datum = lineDatumFromJson(datumOf(u), this.w.networkId);
        return datum.id === own[0]!.unit.slice(56) ? [{ ref: refKey(refOf(u)), utxo: u, datum }] : [];
      } catch { return []; }
    });
  }
  async linesOwnedBy(keyHash: string): Promise<Line[]> {
    return (await this.lines()).filter((l) => l.datum.owner.hash === keyHash);
  }
  /** Every card whose holder is `keyHash`, on any line. */
  async cardsHeldBy(keyHash: string): Promise<HeldCard[]> {
    return (await this.lines()).flatMap((line) => line.datum.cards.flatMap((card, cardIx) => (card.holder.hash === keyHash ? [{ line, cardIx, card }] : [])));
  }
  /** The vaults of line `id` that hold only lovelace and the collateral: the ones a transaction can carry on. */
  async vaultsOf(id: string): Promise<UTxO[]> {
    const m = this.market, unit = this.issuer.unit;
    const us = await this.at(m.vaultAddress);
    return us.filter((u) => u.output.plutusData && datumOf(u)?.bytes === id && u.output.amount.every((a) => a.unit === "lovelace" || a.unit === unit));
  }
  /** Settings, price, the pool accrued to `now` and every line with its debt, risk and cards. */
  async marketView(now = Date.now()) {
    const [settings, pool, lines] = await Promise.all([this.readMarket(), this.readPool(), this.lines()]);
    const s = settings.current;
    const feed = await this.readPrice(s).catch(() => null);
    const price = feed?.price ?? 0n;
    const fresh = feed !== null && now <= feed.expiry && BigInt(now - feed.created) <= s.oracleMaxAgeMs;
    const p = q.accrue(pool.datum, BigInt(now));
    return {
      now, settings, feed, price, fresh, pool: { ...pool, accrued: p },
      shareValue: q.shareValue(p, pool.cash),
      utilizationBps: q.utilizationBps(p, pool.cash),
      supplyRateBps: q.supplyRateBps(p, pool.cash),
      lines: lines.map((l) => {
        const d = l.datum;
        const debt = q.debtOf(d.debtNorm, p.index);
        const { taken, toPool, fee, shortfall } = q.seize(d.collateralQty, price, debt, s);
        const defaulted = q.defaulted(debt, d.due, s, BigInt(now));
        return {
          ...l, debt,
          value: q.valueOf(d.collateralQty, price, s),
          ltvBps: q.ltvBps(debt, d.collateralQty, price, s),
          stopPrice: q.stopPrice(debt, d.collateralQty, s),
          liquidationPrice: q.liquidationPrice(debt, d.collateralQty, s),
          defaulted,
          liquidatable: price > 0n && (defaulted || q.liquidatable(debt, d.collateralQty, price, s)),
          freeCollateral: q.maxWithdrawCollateral(debt, d.collateralQty, price, s),
          liquidation: { paid: toPool + fee, toPool, fee, shortfall, taken, kept: d.collateralQty - taken },
          cards: d.cards.map((c) => ({
            ...c,
            spentNow: q.cardPeriod(c, d.periodMs, BigInt(now)).spentBase,
            available: fresh ? q.cardAvailable(c, d.periodMs, BigInt(now), { debt, creditLimit: d.creditLimit, collateralQty: d.collateralQty }, price, s, pool.cash) : 0n,
          })),
        };
      }),
    };
  }
  async fetchRef(ref: OutRef): Promise<UTxO> {
    // An output of a transaction just sent: the provider may not know it yet.
    const mine = justSent().flatMap((x) => x.outputs).find((o) => o.txHash === ref.txHash && o.outputIndex === ref.outputIndex);
    if (mine) return toMeshUtxo(mine);
    const u = (await this.provider.fetchUTxOs(ref.txHash, ref.outputIndex)).find((x) => x.input.outputIndex === ref.outputIndex);
    if (!u) throw new Error(`${refKey(ref)} not found (already spent?)`);
    return u;
  }
  /** What `owner` holds at the PLB of `unit` (default the collateral). */
  async collateralOf(owner: Credential, unit = this.issuer.unit) {
    const us = await this.at(this.w.plbAddress(owner));
    const held = us.filter((u) => qtyOf(u, unit) > 0n);
    return { utxos: held, qty: held.reduce((s, u) => s + qtyOf(u, unit), 0n) };
  }
  /** Every unit `owner` holds at the PLB, with its quantity. */
  async heldBy(owner: Credential): Promise<Record<string, bigint>> {
    const held: Record<string, bigint> = {};
    for (const u of await this.at(this.w.plbAddress(owner))) for (const a of u.output.amount) if (a.unit !== "lovelace") held[a.unit] = (held[a.unit] ?? 0n) + BigInt(a.quantity);
    return held;
  }
  /**
   * Every asset of the issuer, the deployment's collateral first: each catalog record
   * whose derived policy has a registry node. A record anyone else posts derives to a
   * policy that is not registered (only the issuer can register it), so it is skipped.
   */
  async assets(): Promise<IssuedAsset[]> {
    const i = this.issuer;
    const [nodes, records] = await Promise.all([this.registryNodes(), this.at(i.catalog).catch(() => [] as UTxO[])]);
    const registered = new Set(nodes.map((n) => n.key));
    const found = new Map<string, IssuedAsset>([[i.policy, i.collateral]]);
    for (const u of records) {
      const param = datumOf(u)?.bytes;
      if (typeof param !== "string") continue;
      try { const a = i.asset(param); if (registered.has(a.policy) && !found.has(a.policy)) found.set(a.policy, a); } catch { /* not a record */ }
    }
    return [...found.values()];
  }
  /** Total minted of `a` (0 when the provider lists none under its policy), or null when the provider cannot say. */
  async supplyOf(a: IssuedAsset): Promise<bigint | null> {
    try {
      const { assets } = await this.provider.fetchCollectionAssets(a.policy);
      const row = assets.find((x) => x.unit === a.unit);
      return row ? BigInt(row.quantity) : 0n;
    } catch { return null; }
  }
  /** Registry nodes, for proofs: the node of a policy, or the node whose range covers it. */
  async registryNodes() {
    const us = await this.at(this.w.addr(this.w.core.registryNodeCs));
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

  /** The wallet as the next transaction finds it: its UTxOs less what the ones just sent spend, plus their change. */
  async payer() {
    const [read, { address, keyHash }] = await Promise.all([this.wallet.getUtxos(), walletKey(this.wallet)]);
    const after = justSent();
    return { address, keyHash, utxos: afterSent(read, address, after), after };
  }
  /** The collateral of a transaction built for `p` (see `scriptCollateral`), or null. */
  private async scriptCollateralOf(p: { utxos: UTxO[]; after: BuiltTx[] }): Promise<UTxO | null> {
    const aside: UTxO[] = await (this.wallet as { getCollateral?: () => Promise<UTxO[]> }).getCollateral?.().catch(() => []) ?? [];
    // The wallet answers from the same late read: leave out what the transactions just sent spend.
    const spent = new Set(p.after.flatMap((b) => b.inputs.map((i) => refKey(i))));
    return scriptCollateral(p.utxos, aside.filter((u) => !spent.has(refKey(refOf(u)))));
  }
  /** Validity bounds at slot starts: exactly what the validator reads. */
  bounds(now = Date.now()) {
    return { lower: slotStart(this.builder, now - LAG_MS), upper: slotStart(this.builder, now + WINDOW_MS - LAG_MS) };
  }
  marketScript(): PlutusScript | { reference: UTxO } {
    return (this.refUtxo ? { reference: this.refUtxo } : this.market.script) as never;
  }
  private refUtxo?: UTxO;
  private async loadRef() {
    const r = this.market.refScript;
    if (r && !this.refUtxo) this.refUtxo = await this.fetchRef(r).catch(() => undefined);
  }
  /**
   * Every transaction is built here. One that runs a script puts up the wallet's one collateral
   * (`scriptCollateral`), which is not spent as an input unless the rest cannot pay; with none, NO_COLLATERAL.
   */
  async build(label: string, parts: PartsInput, canSelect?: (u: OutRef) => boolean): Promise<BuiltTx> {
    const p = await this.payer();
    const all: unknown[] = [...(parts as never[]), metadata({ metadataLabel: 674, value: { msg: ["stocky", label] } })];
    let kept: string | null = null;
    if (runsPlutus(all)) {
      const c = await this.scriptCollateralOf(p);
      if (!c) throw new Error(NO_COLLATERAL);
      all.push(collateral({ utxo: c }));
      kept = refKey(refOf(c));
    }
    const go = (spare: boolean) => this.builder.build(all as never, {
      payer: { changeAddress: p.address, utxos: p.utxos }, after: p.after, topUpCollateral: false,
      canSelect: ((u: OutRef) => !(spare && refKey(u) === kept) && (canSelect?.(u) ?? true)) as never,
    });
    return go(true).catch((e) => { if (kept && TxBuildError.is(e, "INSUFFICIENT_FUNDS")) return go(false); throw e; });
  }
  /**
   * Transaction `tx` of tx3/stocky.tx3, resolved through the TRP, or null to build it with
   * MeshJS: no TRP configured, a transaction sent a moment ago, or the TRP refused.
   */
  private async viaTx3(tx: string, parties: Record<string, string>, args: Record<string, unknown>): Promise<BuiltTx | null> {
    const trp = this.input.trp;
    // The TRP picks the wallet's inputs from its own read of the chain: right after another transaction, MeshJS builds it.
    if (!trp || justSent().length) return null;
    try {
      return { tx: await resolveTx3(trp, tx, parties, args), via: "tx3" } as unknown as BuiltTx;
    } catch (e) {
      console.warn(`Tx3 could not resolve ${tx}; building it with MeshJS.`, e instanceof Error ? e.message : e);
      return null;
    }
  }
  /** What deposit and withdraw share in tx3/stocky.tx3: the pool, the market and the pool's next datum. */
  private poolArgs(pool: Pool, datum: PoolDatum, lower: number, upper: number) {
    const m = this.market;
    if (!m.refScript) return null;
    return {
      parties: { wallet: "", pool: m.poolAddress, market: this.w.reward(m.hash) },
      args: {
        pool_ref: refKey(refOf(pool.utxo)), market_ref: refKey(m.refScript), market_policy: hexBytes(m.hash),
        usdrf_policy: hexBytes(this.w.usdrf.policy), usdrf_name: hexBytes(this.w.usdrf.name),
        total_shares: datum.totalShares, borrowed_norm: datum.borrowedNorm, index: datum.index, last_accrual: datum.lastAccrual,
        reserve: datum.reserve, rate_bps_year: datum.rateBpsYear, fee_bps: datum.feeBps,
        since: this.builder.slotAt(lower), until: this.builder.slotAt(upper),
      },
    };
  }

  /** Sign with the wallet and submit. Returns the transaction hash. */
  async send(built: BuiltTx): Promise<string> {
    const signed = await this.wallet.signTx(built.tx, true);
    const hash = await this.provider.submitTx(signed);
    // A wallet on this provider caches its UTxOs: forget them, they are spent now.
    CachedFetcher.wrap(this.provider).clearVolatile();
    // The next build takes it as `after`. A Tx3 transaction is only bytes: read it back.
    const mine = "inputs" in built ? built : await this.builder.fromCbor((built as { tx: string }).tx).catch(() => null);
    if (mine) sent.push({ built: mine, at: Date.now() });
    return hash;
  }

  /** The withdrawals, PLB spends and proofs every collateral move needs. */
  private async cip113Parts(plbInputs: UTxO[], marketRedeemer: Redeemer | null, asset: IssuedAsset = this.issuer.collateral) {
    const c = this.w.core, iss = this.issuer;
    const [{ params }, nodes, issuerSettings] = await Promise.all([this.coreRefs(), this.registryNodes(), this.utxoWith(iss.settings.address, iss.settings.unit)]);
    const policies = new Set<string>();
    for (const u of plbInputs) for (const a of u.output.amount) if (a.unit !== "lovelace") policies.add(a.unit.slice(0, 56));
    const proofs = [...policies].sort().map((policy) => {
      const own = nodes.find((n) => n.key === policy);
      if (own) return { node: own.utxo, exists: true };
      const cover = nodes.find((n) => n.key < policy && (policy < n.next || n.next === SENTINEL));
      if (!cover) throw new Error(`No registry node covers ${policy}`);
      return { node: cover.utxo, exists: false };
    });
    const creds = [c.programmableLogicGlobalHash, c.transferHash, asset.transfer.hash, ...(marketRedeemer ? [this.market.hash] : [])];
    const wdrlIdx = withdrawalIndexOf(creds.map((hash) => ({ hash, isScript: true })), { hash: c.programmableLogicGlobalHash, isScript: true });
    const refNodes = [...new Map(proofs.map((p) => [refKey(refOf(p.node)), p.node])).values()];
    return [
      ...plbInputs.map((u) => spend.plutus({
        utxo: u, script: c.programmableLogicBase, datum: u.output.plutusData ? "inline" : "none",
        redeemer: { data: ((tx: Ctx) => baseSpendRedeemer(tx.referenceInput(params), wdrlIdx)) as never },
      })),
      w0(c.programmableLogicGlobal, transferAct()),
      w0(c.transfer, (tx: Ctx) => mConStr0([proofs.map((p) => (p.exists ? mConStr0 : mConStr1)([tx.referenceInput(p.node)]))])),
      w0(asset.transfer, unitData),
      ...(marketRedeemer ? [w0(this.marketScript(), marketRedeemer)] : []),
      referenceInput({ utxo: params }), referenceInput({ utxo: issuerSettings }),
      ...refNodes.map((u) => referenceInput({ utxo: u })),
    ];
  }
  /** Spends the pool and sends it on with `delta` USDrf and `datum`. */
  private poolParts(pool: Pool, delta: bigint, datum: PoolDatum) {
    const usd = this.w.usdrf.unit;
    const value: Record<string, bigint> = {};
    for (const a of pool.utxo.output.amount) value[a.unit] = BigInt(a.quantity);
    value[usd] = (value[usd] ?? 0n) + delta;
    if (value[usd] === 0n) delete value[usd];
    if ((value[usd] ?? 0n) < 0n) throw new Error("The pool does not hold that much USDrf");
    return [
      spend.plutus({ utxo: pool.utxo, script: this.marketScript() as never, datum: "inline", redeemer: { data: unitData } }),
      output({ label: "pool", address: pool.utxo.output.address, value, datum: { type: "inline", data: poolDatumToData(datum) } }),
    ];
  }
  private mintMarket(assets: Record<string, bigint>) {
    return mint.plutus({ script: this.marketScript() as never, redeemer: { data: unitData }, assets });
  }
  /** Market settings and a fresh price as reference inputs, or why not. */
  private async priced(upper: number) {
    const settings = await this.readMarket();
    const s = settings.current;
    const feed = await this.readPrice(s);
    if (upper > feed.expiry || BigInt(upper - feed.created) > s.oracleMaxAgeMs) throw new Error("The price feed is stale: publish a new price first");
    return { s, price: feed.price, parts: [referenceInput({ utxo: settings.utxo }), referenceInput({ utxo: feed.utxo })] };
  }
  /** The line output at the line address, labelled "line". */
  private lineOut(value: Record<string, bigint>, d: LineDatum) {
    return output({ label: "line", address: this.market.lineAddress, value, datum: { type: "inline", data: lineDatumToData(d) } });
  }
  private lineSpend(l: Line) {
    return spend.plutus({ utxo: l.utxo, script: this.marketScript() as never, datum: "inline", redeemer: { data: unitData } });
  }
  /** Spends the line and sends it on with the same value and `d`. */
  private lineParts(l: Line, d: LineDatum) {
    return [
      this.lineSpend(l),
      this.lineOut(assetsOf(l.utxo), d),
    ];
  }
  /** A vault output for line `id`, labelled "vault". */
  private vaultOut(id: string, qty: bigint, lovelace: bigint) {
    return output({ label: "vault", address: this.market.vaultAddress, value: { lovelace, [this.issuer.unit]: qty }, datum: { type: "inline", data: id } });
  }
  private async line(lineRef: OutRef): Promise<Line> {
    const utxo = await this.fetchRef(lineRef);
    return { ref: refKey(lineRef), utxo, datum: lineDatumFromJson(datumOf(utxo), this.w.networkId) };
  }
  /** The line, its vaults and what they hold together. */
  private async lineWithVaults(lineRef: OutRef) {
    const l = await this.line(lineRef);
    const vaults = await this.vaultsOf(l.datum.id);
    const held = vaults.reduce((t, u) => t + qtyOf(u, this.issuer.unit), 0n);
    const lovelace = vaults.reduce((t, u) => t + lovelaceOf(u), 0n);
    return { l, vaults, held, lovelace };
  }
  private ownerKey(d: LineDatum) {
    if (d.owner.kind !== "key") throw new Error("A script-owned line acts through its owner script");
    return d.owner.hash;
  }
  /** The wallet's collateral UTxOs that cover `qty`, largest first, and the change. */
  private async pickCollateral(keyHash: string, qty: bigint, unit = this.issuer.unit) {
    const held = await this.collateralOf(key(keyHash), unit);
    const picked: UTxO[] = [];
    let got = 0n;
    for (const u of [...held.utxos].sort((a, b) => Number(qtyOf(b, unit) - qtyOf(a, unit)))) {
      if (got >= qty) break;
      picked.push(u); got += qtyOf(u, unit);
    }
    if (got < qty) throw new Error(`The wallet holds ${held.qty} of ${unit === this.issuer.unit ? "the collateral" : "that asset"} at the PLB, ${qty} needed`);
    const change = got - qty;
    return { picked, change: change > 0n ? [output({ address: this.w.plbAddress(key(keyHash)), value: { lovelace: PAYOUT_LOVELACE, [unit]: change } })] : [] };
  }

  // --------------------------------------------------------- providers

  /** Deposits `amount` USDrf for shares, sent to the wallet. */
  async deposit(amount: bigint): Promise<BuiltTx> {
    await this.loadRef();
    const [pool, p] = await Promise.all([this.readPool(), this.payer()]);
    const { lower, upper } = this.bounds();
    const a = q.accrue(pool.datum, BigInt(lower));
    const shares = q.sharesFor(amount, a, pool.cash);
    if (amount <= 0n || shares <= 0n) throw new Error("The deposit is too small to buy a share");
    const t = this.poolArgs(pool, { ...a, totalShares: a.totalShares + shares }, lower, upper);
    const viaTx3 = t && await this.viaTx3("deposit", { ...t.parties, wallet: p.address }, { ...t.args, amount, shares });
    if (viaTx3) return viaTx3;
    return this.build("deposit", [
      ...this.poolParts(pool, amount, { ...a, totalShares: a.totalShares + shares }),
      this.mintMarket({ [SHARE_NAME]: shares }),
      w0(this.marketScript(), (tx: Ctx) => action.deposit(amount, tx.output("pool"))),
      output({ address: p.address, value: { lovelace: PAYOUT_LOVELACE, [this.market.shareUnit]: shares } }),
      validity({ from: lower, until: upper }),
    ]);
  }

  /** Burns `shares` for their USDrf, sent to the wallet. */
  async withdraw(shares: bigint): Promise<BuiltTx> {
    await this.loadRef();
    const [pool, p] = await Promise.all([this.readPool(), this.payer()]);
    const { lower, upper } = this.bounds();
    const a = q.accrue(pool.datum, BigInt(lower));
    const paid = q.withdrawalFor(shares, a, pool.cash);
    if (shares <= 0n || paid <= 0n) throw new Error("Burn at least one share's worth");
    if (paid > pool.cash) throw new Error(`The pool holds ${pool.cash} in cash; withdraw fewer shares or wait for repayments`);
    const t = this.poolArgs(pool, { ...a, totalShares: a.totalShares - shares }, lower, upper);
    // Tx3 takes the same collateral, named, so its many-input source leaves it alone.
    const c = t && await this.scriptCollateralOf(p);
    const collateralRef = c && refKey(refOf(c));
    const viaTx3 = t && collateralRef && await this.viaTx3("withdraw", { ...t.parties, wallet: p.address }, { ...t.args, shares, paid, collateral_ref: collateralRef });
    if (viaTx3) return viaTx3;
    return this.build("withdraw", [
      ...this.poolParts(pool, -paid, { ...a, totalShares: a.totalShares - shares }),
      this.mintMarket({ [SHARE_NAME]: -shares }),
      w0(this.marketScript(), (tx: Ctx) => action.withdraw(shares, tx.output("pool"))),
      output({ address: p.address, value: { lovelace: PAYOUT_LOVELACE, [this.w.usdrf.unit]: paid } }),
      validity({ from: lower, until: upper }),
    ]);
  }

  // ------------------------------------------------------------- lines

  /**
   * Locks `collateralQty` of the wallet's collateral in a vault and opens a line
   * owned by the wallet, with `cards` (holder and limit per period).
   */
  /** `termMs`: how long until the line is due, a year when absent. */
  async openLine(o: { collateralQty: bigint; creditLimit: bigint; cards: { holder: Credential; limit: bigint }[]; periodMs?: bigint; borrower?: string; termMs?: bigint }): Promise<BuiltTx> {
    if (o.collateralQty <= 0n) throw new Error("Lock some collateral");
    if (o.creditLimit < 0n) throw new Error("The credit limit cannot be negative");
    if (o.cards.length > MAX_CARDS) throw new Error(`At most ${MAX_CARDS} cards`);
    if (o.cards.some((c) => c.limit < 0n)) throw new Error("A card limit cannot be negative");
    if (o.termMs !== undefined && o.termMs <= 0n) throw new Error("The term must be above zero");
    await this.loadRef();
    const p = await this.payer();
    const { lower, upper } = this.bounds();
    const { picked, change } = await this.pickCollateral(p.keyHash, o.collateralQty);
    // The id is the hash of the transaction's first input: make it an input we choose, and select none before it.
    // The seed is spent: any UTxO but the collateral, unless the wallet holds nothing else.
    const c = await this.scriptCollateralOf(p);
    const spendable = p.utxos.filter((u) => !c || refKey(refOf(u)) !== refKey(refOf(c)));
    const seed = [...(spendable.length ? spendable : p.utxos), ...picked].sort((a, b) => cmpRef(a.input, b.input))[0]!;
    const id = nftNameFromRef(seed.input);
    const line: LineDatum = {
      id, owner: key(p.keyHash), borrower: o.borrower ?? p.address, debtNorm: 0n, collateralQty: o.collateralQty,
      creditLimit: o.creditLimit, periodMs: o.periodMs ?? PERIOD_MS,
      cards: o.cards.map((c) => ({ holder: c.holder, limit: c.limit, spent: 0n, periodStart: BigInt(lower), frozen: false })),
      lovelace: LINE_LOVELACE + VAULT_LOVELACE,
      due: BigInt(upper) + (o.termMs ?? 365n * q.DAY_MS),
    };
    return this.build("line-open", [
      guard.pubKey({ keyHash: p.keyHash }),
      ...(picked.includes(seed) ? [] : [spend.pubKey({ utxo: seed })]),
      ...(await this.cip113Parts(picked, (tx: Ctx) => action.openLine(tx.output("line"), tx.output("vault")))),
      this.mintMarket({ [id]: 1n }),
      this.lineOut({ lovelace: LINE_LOVELACE, [this.market.hash + id]: 1n }, line),
      this.vaultOut(id, o.collateralQty, VAULT_LOVELACE),
      ...change,
      validity({ from: lower, until: upper }),
    ], (u) => cmpRef(u, seed.input) >= 0);
  }

  /** The owner sets the credit limit, the period and the cards: add, remove, change a limit, freeze. */
  async manageLine(lineRef: OutRef, next: Partial<Pick<LineDatum, "creditLimit" | "periodMs" | "cards">>): Promise<BuiltTx> {
    await this.loadRef();
    const l = await this.line(lineRef);
    const d = { ...l.datum, ...next };
    if (d.cards.length > MAX_CARDS) throw new Error(`At most ${MAX_CARDS} cards`);
    if (d.creditLimit < 0n || d.periodMs <= 0n || d.cards.some((c) => c.limit < 0n || c.spent < 0n)) throw new Error("Limits are at least zero and the period above zero");
    return this.build("line-manage", [
      guard.pubKey({ keyHash: this.ownerKey(l.datum) }),
      ...this.lineParts(l, d),
      w0(this.marketScript(), (tx: Ctx) => action.manageLine(tx.output("line"))),
    ]);
  }

  /** The wallet, holder of card `cardIx`, draws `amount` USDrf from the pool to `to` (default the wallet). */
  async spend(lineRef: OutRef, cardIx: number, amount: bigint, to?: string): Promise<BuiltTx> {
    await this.loadRef();
    const [pool, l, p] = await Promise.all([this.readPool(), this.line(lineRef), this.payer()]);
    const card = l.datum.cards[cardIx];
    if (!card) throw new Error(`The line has no card ${cardIx}`);
    if (card.holder.kind !== "key" || card.holder.hash !== p.keyHash) throw new Error("The wallet does not hold this card");
    const { lower, upper } = this.bounds();
    const { s, price, parts } = await this.priced(upper);
    const a = q.sync(q.accrue(pool.datum, BigInt(lower)), s);
    const problem = spendProblem(l.datum, cardIx, amount, BigInt(lower), a.index, price, s, pool.cash);
    if (problem) throw new Error(problem);
    const { datum, norm } = afterSpend(l.datum, cardIx, amount, BigInt(lower), a.index);
    return this.build("spend", [
      guard.pubKey({ keyHash: p.keyHash }),
      ...this.poolParts(pool, -amount, { ...a, borrowedNorm: a.borrowedNorm + norm }),
      ...this.lineParts(l, datum),
      w0(this.marketScript(), (tx: Ctx) => action.spend(cardIx, amount, tx.output("pool"), tx.output("line"))),
      output({ address: to ?? p.address, value: { lovelace: PAYOUT_LOVELACE, [this.w.usdrf.unit]: amount } }),
      ...parts,
      validity({ from: lower, until: upper }),
    ]);
  }

  /** Anyone repays `amount` of the line's debt, or all of it. The line stays open. */
  async repay(lineRef: OutRef, amount: bigint | "all"): Promise<BuiltTx> {
    await this.loadRef();
    const [pool, l] = await Promise.all([this.readPool(), this.line(lineRef)]);
    const { lower, upper } = this.bounds();
    const a = q.accrue(pool.datum, BigInt(lower));
    const debt = q.debtOf(l.datum.debtNorm, a.index);
    const pay = amount === "all" ? debt : amount;
    if (pay <= 0n || pay > debt) throw new Error(`Repay between 1 and ${debt}`);
    const reduce = pay === debt ? l.datum.debtNorm : q.normOfRepay(pay, a.index);
    if (reduce <= 0n) throw new Error("The payment is too small to reduce the debt");
    return this.build("repay", [
      ...this.poolParts(pool, pay, { ...a, borrowedNorm: a.borrowedNorm - reduce }),
      ...this.lineParts(l, { ...l.datum, debtNorm: l.datum.debtNorm - reduce }),
      w0(this.marketScript(), (tx: Ctx) => action.repay(pay, tx.output("pool"), tx.output("line"))),
      validity({ from: lower, until: upper }),
    ]);
  }

  /** The wallet adds `qty` of its collateral to the line's vault. */
  async addCollateral(lineRef: OutRef, qty: bigint): Promise<BuiltTx> {
    if (qty <= 0n) throw new Error("Add some collateral");
    await this.loadRef();
    const [{ l, vaults, held, lovelace }, p] = await Promise.all([this.lineWithVaults(lineRef), this.payer()]);
    const { picked, change } = await this.pickCollateral(p.keyHash, qty);
    const next = held + qty;
    return this.build("collateral-add", [
      guard.pubKey({ keyHash: p.keyHash }),
      ...this.lineParts(l, { ...l.datum, collateralQty: next }),
      ...(await this.cip113Parts([...vaults, ...picked], (tx: Ctx) => action.addCollateral(tx.output("line"), tx.output("vault")))),
      this.vaultOut(l.datum.id, next, maxOf(lovelace, l.datum.lovelace - lovelaceOf(l.utxo))),
      ...change,
    ]);
  }

  /** The owner takes `qty` of collateral to their PLB address; the line must stay borrowable. */
  async withdrawCollateral(lineRef: OutRef, qty: bigint): Promise<BuiltTx> {
    await this.loadRef();
    const [pool, { l, vaults, held, lovelace }] = await Promise.all([this.readPool(), this.lineWithVaults(lineRef)]);
    const { lower, upper } = this.bounds();
    const { s, price, parts } = await this.priced(upper);
    const debt = q.debtOf(l.datum.debtNorm, q.accrue(pool.datum, BigInt(lower)).index);
    const left = held - qty;
    if (qty <= 0n || left <= 0n || !q.borrowable(debt, left, price, s)) throw new Error(`At most ${q.maxWithdrawCollateral(debt, held, price, s)} of the collateral can be withdrawn at this price`);
    return this.build("collateral-take", [
      guard.pubKey({ keyHash: this.ownerKey(l.datum) }),
      ...this.lineParts(l, { ...l.datum, collateralQty: left }),
      ...(await this.cip113Parts(vaults, (tx: Ctx) => action.withdrawCollateral(qty, tx.output("line"), tx.output("vault")))),
      this.vaultOut(l.datum.id, left, maxOf(lovelace, l.datum.lovelace - lovelaceOf(l.utxo))),
      output({ address: this.w.plbAddress(l.datum.owner), value: { lovelace: PAYOUT_LOVELACE, [this.issuer.unit]: qty } }),
      referenceInput({ utxo: pool.utxo }),
      ...parts,
      validity({ from: lower, until: upper }),
    ]);
  }

  /** The owner closes a line with no debt: the NFT burns, the collateral goes back to the owner's PLB address. */
  async closeLine(lineRef: OutRef): Promise<BuiltTx> {
    await this.loadRef();
    const { l, vaults, held } = await this.lineWithVaults(lineRef);
    if (l.datum.debtNorm !== 0n) throw new Error("Repay the whole debt first");
    if (held < l.datum.collateralQty) throw new Error("The vaults hold less than the line's collateral");
    return this.build("line-close", [
      guard.pubKey({ keyHash: this.ownerKey(l.datum) }),
      this.lineSpend(l),
      ...(await this.cip113Parts(vaults, (tx: Ctx) => action.closeLine(tx.output("owner")))),
      this.mintMarket({ [l.datum.id]: -1n }),
      output({ label: "owner", address: this.w.plbAddress(l.datum.owner), value: { lovelace: PAYOUT_LOVELACE, [this.issuer.unit]: held }, datum: { type: "inline", data: l.datum.id } }),
    ]);
  }

  /**
   * The buyer (the issuer) buys back the whole collateral at the discount, on a line past the liquidation
   * threshold or in default. The sale pays the debt, then the fee to the reserve; the owner gets the rest.
   */
  async liquidate(lineRef: OutRef): Promise<BuiltTx> {
    await this.loadRef();
    const [pool, { l, vaults, held }, p, kyc] = await Promise.all([this.readPool(), this.lineWithVaults(lineRef), this.payer(), this.readIssuer()]);
    if (p.keyHash !== this.market.buyer) throw new Error("Only the issuer buys back the collateral of this market");
    if (!kyc.current.holders.some((h) => h.hash === p.keyHash)) throw new Error("The wallet is not an enabled holder: the collateral cannot land there");
    if (held < l.datum.collateralQty) throw new Error("The vaults hold less than the line's collateral");
    const { lower, upper } = this.bounds();
    const { s, price, parts } = await this.priced(upper);
    const a = q.sync(q.accrue(pool.datum, BigInt(lower)), s);
    const debt = q.debtOf(l.datum.debtNorm, a.index);
    if (!q.liquidatable(debt, l.datum.collateralQty, price, s) && !q.defaulted(debt, l.datum.due, s, BigInt(lower))) {
      throw new Error("The line is under the liquidation threshold and not in default");
    }
    const { taken, toPool, fee, shortfall } = q.seize(l.datum.collateralQty, price, debt, s);
    const kept = l.datum.collateralQty - taken;
    // The rest goes back as collateral to the owner's PLB; if the owner may no longer hold it, its value in USDrf.
    const ownerHolds = kyc.current.holders.some((h) => h.hash === l.datum.owner.hash);
    const back = kept > 0n && ownerHolds
      ? output({ label: "borrower", address: this.w.plbAddress(l.datum.owner), value: { lovelace: l.datum.lovelace, [this.issuer.unit]: kept }, datum: { type: "inline", data: l.datum.id } })
      : output({ label: "borrower", address: l.datum.borrower, value: { lovelace: l.datum.lovelace, ...(kept > 0n ? { [this.w.usdrf.unit]: (kept * price) / s.oracleScale } : {}) }, datum: { type: "inline", data: l.datum.id } });
    return this.build("liquidate", [
      guard.pubKey({ keyHash: p.keyHash }),
      ...this.poolParts(pool, toPool + fee, { ...a, borrowedNorm: a.borrowedNorm - l.datum.debtNorm, reserve: q.absorb(a.reserve, shortfall) + fee }),
      this.lineSpend(l),
      ...(await this.cip113Parts(vaults, (tx: Ctx) => action.liquidate(tx.output("pool"), tx.output("borrower")))),
      this.mintMarket({ [l.datum.id]: -1n }),
      back,
      output({ address: this.w.plbAddress(key(p.keyHash)), value: { lovelace: PAYOUT_LOVELACE, [this.issuer.unit]: held - (kept > 0n && ownerHolds ? kept : 0n) } }),
      ...parts,
      validity({ from: lower, until: upper }),
    ]);
  }

  // ----------------------------------------------------------- keepers

  /** Accrues at the old rate, then moves the pool to the settings' rate and fee. */
  async sync(): Promise<BuiltTx> {
    await this.loadRef();
    const [pool, settings] = await Promise.all([this.readPool(), this.readMarket()]);
    const { lower, upper } = this.bounds();
    return this.build("sync", [
      ...this.poolParts(pool, 0n, q.sync(q.accrue(pool.datum, BigInt(lower)), settings.current)),
      w0(this.marketScript(), (tx: Ctx) => action.sync(tx.output("pool"))),
      referenceInput({ utxo: settings.utxo }),
      validity({ from: lower, until: upper }),
    ]);
  }

  /** Pays the reserve (or `amount` of it) to the treasury. */
  async collect(amount?: bigint): Promise<BuiltTx> {
    await this.loadRef();
    const pool = await this.readPool();
    const { lower, upper } = this.bounds();
    const a = q.accrue(pool.datum, BigInt(lower));
    const take = amount ?? (a.reserve < pool.cash ? a.reserve : pool.cash);
    if (take <= 0n || take > a.reserve || take > pool.cash) throw new Error(`Collect between 1 and ${a.reserve < pool.cash ? a.reserve : pool.cash}`);
    return this.build("collect", [
      ...this.poolParts(pool, -take, { ...a, reserve: a.reserve - take }),
      w0(this.marketScript(), (tx: Ctx) => action.collect(take, tx.output("pool"), tx.output("treasury"))),
      output({ label: "treasury", address: this.market.treasury, value: { lovelace: PAYOUT_LOVELACE, [this.w.usdrf.unit]: take } }),
      validity({ from: lower, until: upper }),
    ]);
  }

  // ------------------------------------------------------------- tokens

  /** Moves the wallet's `asset` (default the collateral) to another owner's PLB address. Fails on-chain unless `to` is an enabled holder. */
  async transferCollateral(to: Credential, qty: bigint, asset: IssuedAsset = this.issuer.collateral): Promise<BuiltTx> {
    if (qty <= 0n) throw new Error("Transfer more than zero");
    const p = await this.payer();
    const { picked, change } = await this.pickCollateral(p.keyHash, qty, asset.unit);
    return this.build("transfer", [
      guard.pubKey({ keyHash: p.keyHash }),
      ...(await this.cip113Parts(picked, null, asset)),
      output({ address: this.w.plbAddress(to), value: { lovelace: PAYOUT_LOVELACE, [asset.unit]: qty } }),
      ...change,
    ]);
  }

  /** Test USDrf: anyone can mint it. */
  async mintUsdrf(qty: bigint, to?: string): Promise<BuiltTx> {
    if (!this.w.usdrf.faucet) throw new Error("This deployment's stable is a real asset: there is no faucet");
    const p = await this.payer();
    return this.build("faucet-usdrf", [
      mint.plutus({ script: this.w.usdrf.script, redeemer: { data: unitData }, assets: { [this.w.usdrf.name]: qty } }),
      output({ address: to ?? p.address, value: { lovelace: PAYOUT_LOVELACE, [this.w.usdrf.unit]: qty } }),
    ]);
  }
}

export { settingsDatumToData };
export type { CoreConfig, CoreScripts, Credential };
