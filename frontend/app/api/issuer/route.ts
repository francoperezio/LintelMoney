import { type IssuerKyc, setup, Stocky } from "stocky-off-chain";
import { makeWallet, waitTx } from "stocky-off-chain/node";
import { formatUnits, parseUnits } from "../../../lib/assets";
import { DEPLOYMENT, NO_PROVIDER } from "../../../lib/market";
import { serverProvider } from "../../../lib/server";

// The demo issuer's desk: enables the caller's key as a holder (propose, wait
// the delay, apply) and mints the asked asset to it, signed here with the issuer key: `qty` is one of
// QTYS (the Tools screen), 100 when absent (the demo wallet). A key never holds more than 100 this way.
// Every asset shares one holder list, so the key is enabled once for all of them.
// ponytail: no lock; two callers at once race for the issuer settings UTxO and one fails. Queue them if the demo gets busy.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const MINT = 100n;
const QTYS = ["0.5", "1", "5"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const words = () => (process.env.ISSUER_MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);

export function GET() {
  return Response.json({ on: words().length >= 12 && DEPLOYMENT.networkId === 0 });
}

export async function POST(request: Request) {
  if (DEPLOYMENT.networkId !== 0) return Response.json({ reason: "Testnet only" }, { status: 403 });
  if (words().length < 12) return Response.json({ reason: "ISSUER_MNEMONIC is not set" }, { status: 503 });
  const provider = serverProvider();
  if (!provider) return Response.json({ reason: NO_PROVIDER }, { status: 503 });
  const { keyHash, ticker, qty } = ((await request.json().catch(() => ({}))) ?? {}) as { keyHash?: unknown; ticker?: unknown; qty?: unknown };
  if (typeof keyHash !== "string" || !/^[0-9a-f]{56}$/.test(keyHash)) return Response.json({ reason: "keyHash must be 56 hex characters" }, { status: 400 });
  if (qty !== undefined && !QTYS.includes(qty as string)) return Response.json({ reason: `qty must be one of ${QTYS.join(", ")}` }, { status: 400 });

  const wallet = await makeWallet(provider, 0, words());
  const s = new Stocky({ deployment: DEPLOYMENT, provider, network: "preprod", wallet });
  const owner = { kind: "key" as const, hash: keyHash };
  const txs: Record<string, string> = {};
  // The next step spends the wallet's change and reads the settings back, so wait until both addresses show the tx.
  const me = await wallet.getChangeAddress();
  const step = async (label: string, parts: Parameters<Stocky["build"]>[1], address?: string) => {
    txs[label] = await s.send(await s.build(label, parts));
    await waitTx(provider, txs[label], me);
    if (address) await waitTx(provider, txs[label], address);
  };
  try {
    const asset = (await s.assets()).find((a) => a.ticker === (ticker ?? s.issuer.collateral.ticker));
    if (!asset) return Response.json({ reason: `The issuer has no asset ${String(ticker)}` }, { status: 400 });
    let issuer = await s.readIssuer();
    const holder = (a: IssuerKyc | null) => Boolean(a?.holders.some((h) => h.hash === keyHash));
    const cap = MINT * 10n ** BigInt(asset.decimals), mint = qty === undefined ? cap : (parseUnits(qty as string, asset.decimals) ?? 0n);
    if (mint <= 0n) return Response.json({ reason: `${asset.ticker} cannot be sent in that amount` }, { status: 400 });
    const held = holder(issuer.current) ? (await s.collateralOf(owner, asset.unit)).qty : 0n;
    if (held + mint > cap) return Response.json({ reason: `This key already holds ${formatUnits(held, asset.decimals)} ${asset.ticker}; the demo issuer tops it up to ${MINT}` }, { status: 409 });
    if (!holder(issuer.current)) {
      // A change already pending is folded in, as the CLI does: the new holder is added to it.
      const base = issuer.next ?? issuer.current;
      if (!holder(base)) await step("issuer-allow", await setup.proposeKycParts(s, { holders: [...base.holders, owner] }), s.issuer.settings.address);
      issuer = await s.readIssuer();
      // The CLI's margin: the node must be past nextApply before the apply's validity starts.
      if (issuer.nextApply !== null) await sleep(Math.max(0, issuer.nextApply - Date.now() + 65_000));
      await step("issuer-apply", await setup.applyKycParts(s), s.issuer.settings.address);
    }
    await step("token-mint", await setup.mintCollateralParts(s, owner, mint, asset));
    return Response.json({ txs });
  } catch (cause) {
    console.error(cause);
    return Response.json({ reason: cause instanceof Error ? cause.message.split("\n")[0] : "The issuer could not finish", txs }, { status: 502 });
  }
}
