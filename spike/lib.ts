// Spike plumbing: Koios (no key) on preprod, the MNEMONIC wallet, deployment.json.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { applyScript, scriptHashOf } from "@contracts-library/meshjs";
import {
  type Data,
  deserializeAddress,
  KoiosProvider,
  MeshWallet,
  type PartsInput,
  type PlutusScript,
  TxBuilder,
  type UTxO,
} from "@meshsdk/core";
import { config } from "dotenv";

const here = (p: string) => new URL(p, import.meta.url).pathname;
config({ path: here("../.env.local"), quiet: true } as never);

export const NETWORK_ID = 0 as const;
export const provider = new KoiosProvider("preprod", undefined as never); // no token
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const hex = (s: string) => Buffer.from(s).toString("hex");

// ------------------------------------------------------------ deployment.json
const DEP = here("deployment.json");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const dep: any = existsSync(DEP) ? JSON.parse(readFileSync(DEP, "utf8")) : { network: "preprod", txs: {} };
export const save = () => writeFileSync(DEP, `${JSON.stringify(dep, null, 2)}\n`);

// --------------------------------------------------------------------- wallet
export async function loadWallet() {
  const words = (process.env.MNEMONIC ?? "").trim().split(/\s+/);
  if (words.length < 12) throw new Error("MNEMONIC missing in ../.env.local");
  const wallet = new MeshWallet({ networkId: NETWORK_ID, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  return { wallet, address, keyHash: deserializeAddress(address).pubKeyHash };
}
export type Me = Awaited<ReturnType<typeof loadWallet>>;

export const utxosOf = (address: string) => provider.fetchAddressUTxOs(address);
export const lovelaceOf = (us: UTxO[]) =>
  us.reduce((s, u) => s + BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? 0), 0n);
export const ada = (l: bigint) => `${(Number(l) / 1e6).toFixed(6)} tADA`;

// -------------------------------------------------------------------- scripts
const blueprint = JSON.parse(readFileSync(here("onchain/plutus.json"), "utf8"));
export function script(name: string, params: Data[]): PlutusScript & { hash: string } {
  const v = blueprint.validators.find((x: { title: string }) => x.title.startsWith(`spike.${name}.`));
  if (!v) throw new Error(`no validator ${name}`);
  const s = applyScript(v.compiledCode, params);
  return { ...s, hash: scriptHashOf(s) };
}

// ------------------------------------------------------------- build and send
export const builder = (evaluator?: unknown) =>
  new TxBuilder({ network: "preprod", provider, ...(evaluator ? { evaluator: evaluator as never } : {}) });

export async function build(me: Me, parts: PartsInput, canSelect?: (u: { txHash: string; outputIndex: number }) => boolean) {
  const utxos = await utxosOf(me.address);
  return builder().build(parts, { payer: { changeAddress: me.address, utxos }, ...(canSelect ? { canSelect: canSelect as never } : {}) });
}

/** Per-redeemer budget of a built tx, plus totals and size. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function report(built: any) {
  const rows = built.redeemers.map((r: any) => ({
    tag: r.tag, index: r.index, label: r.label ?? "", mem: Number(r.exUnits.mem), steps: Number(r.exUnits.steps),
  }));
  const mem = rows.reduce((s: number, r: any) => s + r.mem, 0);
  const steps = rows.reduce((s: number, r: any) => s + r.steps, 0);
  return { rows, mem, steps, size: built.tx.length / 2, fee: built.fee.toString() };
}

export async function waitFor(hash: string, address?: string) {
  for (let i = 0; i < 90; i++) {
    await sleep(5000);
    try {
      const info = await provider.fetchTxInfo(hash);
      if (info?.block) {
        if (!address) return info;
        if ((await utxosOf(address)).some((u) => u.input.txHash === hash)) return info;
      }
    } catch { /* not indexed yet */ }
  }
  throw new Error(`tx ${hash} not seen after 450 s`);
}

/** Sign, submit through Koios, wait until Koios shows it, record it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function send(me: Me, label: string, built: any, deposit = 0n) {
  const signed = await me.wallet.signTx(built.tx, true);
  const hash = await provider.submitTx(signed);
  const info = await waitFor(hash, me.address);
  const r = report(built);
  dep.txs[label] = { hash, fee: r.fee, deposit: deposit.toString(), size: r.size, mem: r.mem, steps: r.steps, slot: info.slot };
  save();
  console.log(`✔ ${label} ${hash} fee=${r.fee} size=${r.size}`);
  return hash;
}
