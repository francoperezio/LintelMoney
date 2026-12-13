// Node-only helpers: environment, provider, wallets and the deployment file.
// Frontends import the package root and bring their own provider and wallet.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { config as loadDotenv } from "dotenv";
import {
  BlockfrostProvider,
  type BuiltTx,
  customNetwork,
  KoiosProvider,
  MeshWallet,
  type NetworkInput,
  type PartsInput,
  YaciProvider,
} from "@meshsdk/core";

import { PUBLIC_TRP, type Trp } from "./tx3.js";
import { type Deployment, derive, marketsOf, type OutRef, refKey, Stocky, summarize } from "./lending.js";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, "..", "..");

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;
export type ChainProvider = BlockfrostProvider | YaciProvider | KoiosProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; projectId?: string; url?: string }
  | { kind: "koios" };

export type MarketEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  /** Operator: deploys the core and the market, mints test USDrf, liquidates in the demo. */
  mnemonic: string[];
  /** Issuer of the collateral; optional until a command needs it. */
  issuerMnemonic: string[] | null;
  /** Where Tx3 transactions resolve: TRP_URL (and TRP_API_KEY), else Demeter's public endpoint; none on a local devnet. */
  trp: Trp | null;
};

export type EnvResult = { ok: true; env: MarketEnv } | { ok: false; missing: string[] };

const words = (s: string | undefined) => (s ?? "").trim().split(/\s+/).filter(Boolean);

/**
 * Reads ../.env (the connection seam) and ../.env.local (secrets) without
 * overriding process.env. Provider order: a local devnet (INDEXER_URL), then
 * BLOCKFROST_PROJECT_ID, then DEMETER_API_KEY, then Koios with no key.
 */
export function loadEnv(envFiles = [resolve(ROOT, ".env"), resolve(ROOT, ".env.local"), ".env.local", ".env"]): EnvResult {
  for (const path of envFiles) if (existsSync(path)) loadDotenv({ path, override: false, quiet: true } as never);
  const network = (process.env.CARDANO_NETWORK ?? "preprod") as Network;
  const missing: string[] = [];
  if (!(network in NETWORK_IDS)) missing.push("CARDANO_NETWORK (one of preview|preprod|mainnet)");
  const indexer = (process.env.INDEXER_URL ?? "").trim();
  const blockfrost = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();
  const demeter = (process.env.DEMETER_API_KEY ?? "").trim();
  const provider: ProviderConfig = indexer
    ? { kind: "yaci", url: indexer, adminUrl: (process.env.YACI_ADMIN_URL ?? "").trim() || undefined }
    : blockfrost ? { kind: "blockfrost", projectId: blockfrost }
    : demeter ? { kind: "blockfrost", url: `https://${demeter}.cardano-${network}.blockfrost-m1.demeter.run/api/v0` }
    : { kind: "koios" };
  const mnemonic = words(process.env.MNEMONIC);
  if (mnemonic.length < 12) missing.push("MNEMONIC");
  if (missing.length) return { ok: false, missing };
  const issuer = words(process.env.ISSUER_MNEMONIC);
  const trpUrl = (process.env.TRP_URL ?? "").trim();
  const trp = trpUrl ? { url: trpUrl, key: (process.env.TRP_API_KEY ?? "").trim() || undefined } : indexer ? null : PUBLIC_TRP[network] ?? null;
  return { ok: true, env: { network, networkId: NETWORK_IDS[network], provider, mnemonic, issuerMnemonic: issuer.length >= 12 ? issuer : null, trp } };
}

export function createProvider(c: ProviderConfig, network: Network = "preprod"): ChainProvider {
  if (c.kind === "yaci") return c.adminUrl ? new YaciProvider(c.url, c.adminUrl) : new YaciProvider(c.url);
  if (c.kind === "blockfrost") return new BlockfrostProvider((c.projectId ?? c.url)!);
  // Never the URL form: it sends `Authorization: Bearer undefined`.
  return new KoiosProvider(network as "preprod", undefined as never);
}

/** A public network by name; a devnet as a customNetwork from its latest block. */
export async function resolveNetwork(env: MarketEnv, provider: ChainProvider): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;
  const yaci = provider as YaciProvider;
  let slotLengthMs = 1000, epochLength = 432000, magic: number | undefined;
  try {
    const g = await yaci.get("genesis");
    if (Number(g?.slot_length) > 0) slotLengthMs = Number(g.slot_length) * 1000;
    if (Number(g?.epoch_length) > 0) epochLength = Number(g.epoch_length);
    if (Number.isSafeInteger(g?.network_magic)) magic = g.network_magic;
  } catch { /* Yaci Store has no genesis endpoint: 1 s slots */ }
  const block = await yaci.get("blocks/latest");
  const slot = Number(block?.slot), time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) throw new Error("The devnet returned no latest block");
  return customNetwork({ name: "devnet", magic, systemStart: time * 1000 - slot * slotLengthMs, slotLengthMs, epochLength });
}

export async function makeWallet(provider: ChainProvider, networkId: 0 | 1, mnemonic: string[]) {
  const wallet = new MeshWallet({ networkId, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: mnemonic } });
  await wallet.init();
  return wallet;
}

/** On a Yaci devnet, fund `address` from the faucet (`ada` in ADA). No-op elsewhere. */
export async function topupOnDevnet(provider: ChainProvider, address: string, ada: string): Promise<boolean> {
  if (provider instanceof YaciProvider) { await provider.addressTopup(address, ada); return true; }
  return false;
}

// ------------------------------------------------------------- deployments

export const deploymentPath = (network: string) => resolve(ROOT, "deployments", `${network}.json`);
export function readDeployment(network: string): Deployment | null {
  const p = deploymentPath(network);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Deployment) : null;
}
/** A market's view (see `marketDeployment`) and where it writes back. */
const views = new WeakMap<Deployment, { root: Deployment; i: number }>();
/**
 * The market whose collateral ticker is `ticker` (default the first) as a deployment of its own.
 * The first is `root` itself; any other is a view that `writeDeployment` folds back into `root.markets`.
 */
export function marketDeployment(root: Deployment, ticker?: string): Deployment {
  const all = marketsOf(root);
  const i = ticker ? all.findIndex((d) => (d.collateral.ticker ?? d.collateral.name) === ticker) : 0;
  if (i < 0) throw new Error(`No market for ${ticker}: add it with market-add`);
  if (i === 0) return root; // itself, `markets` included, so writing it keeps them
  views.set(all[i]!, { root, i: i - 1 });
  return all[i]!;
}
export function writeDeployment(dep: Deployment) {
  const v = views.get(dep);
  if (v) {
    const { collateral, oracle, market, txs } = dep;
    v.root.markets![v.i] = { collateral, oracle, market, txs };
    dep = v.root;
  }
  const summary = summarize(derive(dep));
  // Each later market keeps only the hashes and addresses that differ from the first's.
  const markets = dep.markets?.map((m, i) => {
    const own = summarize(derive(marketsOf(dep)[i + 1]!));
    return { ...m, summary: Object.fromEntries(Object.entries(own).filter(([k, x]) => summary[k] !== x)) };
  });
  const p = deploymentPath(dep.network);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, `${JSON.stringify({ ...dep, summary, ...(markets && { markets }) }, null, 2)}\n`);
}

// ------------------------------------------------------------------ runner

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until the provider shows `hash` and, if given, lists an output of it among `address`'s UTxOs
 *  (Blockfrost's address index can lag its tx index, so read-after-write on a script address needs this). */
export async function waitTx(provider: ChainProvider, hash: string, address?: string, timeoutMs = 600_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    await sleep(provider instanceof YaciProvider ? 1000 : 5000);
    try {
      const outs = address ? (await provider.fetchAddressUTxOs(address)).filter((u) => u.input.txHash === hash) : await provider.fetchUTxOs(hash);
      if (outs.length) return;
    } catch { /* not indexed yet */ }
  }
  throw new Error(`tx ${hash} not seen after ${timeoutMs / 1000} s`);
}

/** Per-redeemer budget and size of a built transaction. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function report(built: any) {
  const rows = (built.redeemers ?? []).map((r: any) => ({ tag: r.tag, index: r.index, mem: Number(r.exUnits.mem), steps: Number(r.exUnits.steps) }));
  return { mem: rows.reduce((s: number, r: { mem: number }) => s + r.mem, 0), steps: rows.reduce((s: number, r: { steps: number }) => s + r.steps, 0), size: built.tx.length / 2, fee: String(built.fee), rows };
}

/** Sign with the Stocky's wallet, submit, wait, record. */
export async function run(s: Stocky, label: string, built: BuiltTx | Promise<BuiltTx>, dep?: Deployment) {
  const b = await built;
  const r = report(b);
  const hash = await s.send(b);
  console.log(`→ ${label} ${hash} (fee ${r.fee}, ${r.size} bytes, mem ${r.mem}, cpu ${r.steps})`);
  await waitTx(s.provider as ChainProvider, hash);
  if (dep) { dep.txs[label] = hash; writeDeployment(dep); }
  return { hash, report: r };
}
/** Build `parts` as one transaction of the Stocky's wallet and run it. */
export async function runParts(s: Stocky, label: string, parts: PartsInput | Promise<PartsInput>, dep?: Deployment, canSelect?: (u: OutRef) => boolean) {
  return run(s, label, s.build(label, await parts, canSelect), dep);
}

export type Actors = { env: MarketEnv; provider: ChainProvider; network: NetworkInput; operator: MeshWallet; issuer: MeshWallet | null };
export async function actors(env: MarketEnv): Promise<Actors> {
  const provider = createProvider(env.provider, env.network);
  const network = await resolveNetwork(env, provider);
  const operator = await makeWallet(provider, env.networkId, env.mnemonic);
  const issuer = env.issuerMnemonic ? await makeWallet(provider, env.networkId, env.issuerMnemonic) : null;
  return { env, provider, network, operator, issuer };
}
export const stockyFor = (a: Actors, dep: Deployment, wallet: MeshWallet) => new Stocky({ deployment: dep, provider: a.provider, network: a.network, wallet, trp: a.env.trp });

export { refKey };
