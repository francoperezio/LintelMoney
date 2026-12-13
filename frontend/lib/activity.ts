// The wallet's movements: its transactions (Blockfrost, through /api/chain), named by the CIP-20 label 674
// the off-chain library writes (["stocky", label]), with the wallet's net change of one token (USDrf).

import { t } from "./i18n";

export type AddressTx = { tx_hash: string; block_time: number; block_height?: number };
export type TxMetadata = { label: string; json_metadata: unknown }[];
type Amount = { unit: string; quantity: string };
export type TxUtxos = { inputs: { address: string; amount: Amount[] }[]; outputs: { address: string; amount: Amount[] }[] };

export type Movement = {
  hash: string;
  /** Milliseconds. */
  time: number;
  /** The library's label (line-open, spend, repay, …), or null for a transaction Lintel did not build. */
  label: string | null;
  title: string;
  /** Net change of the token in the wallet: positive in, negative out. */
  net: bigint;
};

const TITLES: Record<string, string> = {
  "line-open": "Opened a line", "line-manage": "Changed allowances", "line-close": "Closed a line",
  "collateral-add": "Added collateral", "collateral-take": "Took collateral back",
  spend: "Sent", repay: "Paid", deposit: "Deposited", withdraw: "Withdrew",
  "faucet-usdrf": "Got test USDrf", "demo-fund": "Got test ADA", transfer: "Received tokens", liquidate: "Liquidation", sync: "Market update", collect: "Collected",
};

/** The label of a Lintel transaction, or null. Accepts the array form and Tx3's single string ("stocky deposit"). */
export function labelOf(meta: TxMetadata | null | undefined): string | null {
  const msg = (meta?.find((m) => m.label === "674")?.json_metadata as { msg?: unknown } | undefined)?.msg;
  if (Array.isArray(msg) && msg[0] === "stocky" && typeof msg[1] === "string") return msg[1];
  if (typeof msg === "string" && msg.startsWith("stocky ")) return msg.slice(7);
  if (Array.isArray(msg) && typeof msg[0] === "string" && msg[0].startsWith("stocky ")) return msg[0].slice(7);
  return null;
}

/** What `address` gained (or lost, negative) of `unit` in the transaction. */
export function netOf(utxos: TxUtxos | null | undefined, address: string, unit: string): bigint {
  if (!utxos) return 0n;
  const sum = (side: TxUtxos["inputs"]) => side.filter((x) => x.address === address)
    .reduce((a, x) => a + x.amount.filter((y) => y.unit === unit).reduce((b, y) => b + BigInt(y.quantity), 0n), 0n);
  return sum(utxos.outputs) - sum(utxos.inputs);
}

/** One movement: the title follows the label, and the direction for a send to oneself or a plain transfer. */
export function movement(tx: AddressTx, meta: TxMetadata | null, utxos: TxUtxos | null, address: string, unit: string): Movement {
  const label = labelOf(meta), net = netOf(utxos, address, unit);
  const title = label === "spend" && net > 0n ? t("Received from a line")
    : label ? t(TITLES[label] ?? label)
    : net > 0n ? t("Received") : net < 0n ? t("Sent") : t("Transaction");
  return { hash: tx.tx_hash, time: tx.block_time * 1000, label, title, net };
}

const get = async <T>(path: string): Promise<T | null> => {
  const r = await fetch(`/api/chain/${path}`).catch(() => null);
  return r?.ok ? ((await r.json()) as T) : null;
};

/** The transaction's label and the wallet's net of `unit`, for one hash. */
export async function loadMovement(tx: AddressTx, address: string, unit: string): Promise<Movement> {
  const [meta, utxos] = await Promise.all([get<TxMetadata>(`txs/${tx.tx_hash}/metadata`), get<TxUtxos>(`txs/${tx.tx_hash}/utxos`)]);
  return movement(tx, meta, utxos, address, unit);
}

/** The wallet's latest `count` movements, newest first; null when the provider does not answer. */
export async function loadActivity(address: string, unit: string, count = 20): Promise<Movement[] | null> {
  const txs = await fetch(`/api/chain/addresses/${address}/transactions?order=desc&count=${count}`).catch(() => null);
  if (txs?.status === 404) return []; // an address with no transactions yet
  if (!txs?.ok) return null;
  return Promise.all(((await txs.json()) as AddressTx[]).map((tx) => loadMovement(tx, address, unit)));
}
