// Demo wallets made ready in advance (testnets only): enabled by the issuer, with collateral, USDrf and ada, so a
// visitor waits for no transaction. Their words derive from a server secret, so nothing is stored: a free wallet has a
// ticket, a UTxO at the ticket address whose datum is its index, and handing the wallet out spends the ticket. The
// node accepts one spend of it, so two visitors never get the same wallet.
import { createHmac } from "node:crypto";

import { mConStr0, type MeshWallet, mint, output, spend } from "@meshsdk/core";
import { entropyToMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";

import { type Credential, datumOf, type Deployment, type IssuerKyc, Stocky, walletKey } from "./lending.js";
import { type ChainProvider, makeWallet, waitTx } from "./node.js";
import * as setup from "./setup.js";

const TICKETS = "tickets";
/** Of each collateral asset, and of USDrf, in whole tokens. */
const COLLATERAL = 100n, USDRF = 100_000n;
/** One output pays; the 5 ada alone is the collateral of every transaction with a script. */
const ADA = 25_000_000n, FEE_COLLATERAL = 5_000_000n, TICKET = 2_000_000n;

export const demoWords = (secret: string[], id: number | typeof TICKETS): string[] =>
  entropyToMnemonic(createHmac("sha256", secret.join(" ")).update(`lintel-demo:${id}`).digest(), wordlist).split(" ");

const indexOf = (u: Parameters<typeof datumOf>[0]): number | null => {
  const n = Number(datumOf(u)?.int ?? NaN);
  return Number.isSafeInteger(n) ? n : null;
};

/** Takes a ready wallet, or null when none is left. */
export async function claimDemoWallet(provider: ChainProvider, deployment: Deployment, secret: string[]): Promise<string[] | null> {
  const wallet = await makeWallet(provider, 0, demoWords(secret, TICKETS));
  const { address } = await walletKey(wallet);
  const free = (await provider.fetchAddressUTxOs(address)).filter((u) => indexOf(u) !== null);
  // Random order: visitors at the same moment rarely try the same ticket, and the loser tries another.
  for (let tries = 0; free.length && tries < 5; tries++) {
    const [utxo] = free.splice(Math.floor(Math.random() * free.length), 1);
    try {
      const s = new Stocky({ deployment, provider, network: "preprod", wallet });
      await s.send(await s.build("demo-claim", [spend.pubKey({ utxo: utxo! })] as never, () => false));
      return demoWords(secret, indexOf(utxo!)!);
    } catch (cause) { console.error("demo-claim", cause); }
  }
  return null;
}

/**
 * Makes wallets 0 to `total` - 1 ready, skipping the ones already funded (handed out or not). Safe to run again
 * after a failure: each step leaves out what is on chain.
 */
export async function fillDemoPool(op: Stocky, issuer: Stocky, wallets: { operator: MeshWallet; issuer: MeshWallet }, provider: ChainProvider, secret: string[], total: number, log = console.log) {
  const keys = await Promise.all(Array.from({ length: total }, async (_, i) => ({ i, ...(await walletKey(await makeWallet(provider, 0, demoWords(secret, i)))) })));
  const todo: typeof keys = [];
  for (const k of keys) if (!(await provider.fetchAddressUTxOs(k.address)).length) todo.push(k);
  if (!todo.length) return log("every wallet is ready");
  const creds: Credential[] = todo.map((k) => ({ kind: "key", hash: k.keyHash }));
  const run = async (s: Stocky, label: string, parts: Parameters<Stocky["build"]>[1], address: string) => {
    const hash = await s.send(await s.build(label, parts));
    log(`→ ${label} ${hash}`);
    await waitTx(provider, hash, address);
  };
  const issuerAddress = (await walletKey(wallets.issuer)).address;
  const settings = issuer.issuer.settings.address;

  let kyc = await issuer.readIssuer();
  const lacking = (k: IssuerKyc | null) => creds.filter((c) => !k?.holders.some((h) => h.hash === c.hash));
  if (lacking(kyc.current).length) {
    const base = kyc.next ?? kyc.current; // a change already pending is folded in
    if (lacking(base).length) await run(issuer, "issuer-allow", await setup.proposeKycParts(issuer, { holders: [...base.holders, ...lacking(base)] }), settings);
    kyc = await issuer.readIssuer();
    if (kyc.nextApply !== null) await new Promise((r) => setTimeout(r, Math.max(0, kyc.nextApply! - Date.now() + 65_000)));
    await run(issuer, "issuer-apply", await setup.applyKycParts(issuer), settings);
    await new Promise((r) => setTimeout(r, 5_000)); // the issuer's own address can lag the settings'
  }
  for (const asset of await issuer.assets()) {
    const without: Credential[] = [];
    for (const c of creds) if (!(await issuer.heldBy(c))[asset.unit]) without.push(c);
    if (without.length) await run(issuer, `mint ${asset.ticker}`, await setup.mintCollateralParts(issuer, without, COLLATERAL * 10n ** BigInt(asset.decimals), asset), issuerAddress);
  }
  const usd = USDRF * 10n ** BigInt(op.w.dep.usdrf.decimals), { script, name, unit } = op.w.usdrf;
  const { address: tickets } = await walletKey(await makeWallet(provider, 0, demoWords(secret, TICKETS)));
  const opAddress = (await walletKey(wallets.operator)).address;
  // Last and in one transaction per group: a wallet with ada is a finished one, and its ticket comes with it.
  for (let at = 0; at < todo.length; at += 10) {
    const group = todo.slice(at, at + 10);
    await run(op, "demo-fund", [
      mint.plutus({ script, redeemer: { data: mConStr0([]) }, assets: { [name]: usd * BigInt(group.length) } }),
      ...group.flatMap((k) => [
        output({ address: k.address, value: { lovelace: ADA } }),
        output({ address: k.address, value: { lovelace: TICKET, [unit]: usd } }),
        output({ address: k.address, value: { lovelace: FEE_COLLATERAL } }),
        output({ address: tickets, value: { lovelace: TICKET }, datum: { type: "inline", data: k.i } }),
      ]),
    ] as never, opAddress);
  }
}
