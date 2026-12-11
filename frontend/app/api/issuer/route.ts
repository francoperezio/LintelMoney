import { type IssuerAttestation, setup, Stocky } from "stocky-off-chain";
import { makeWallet, waitTx } from "stocky-off-chain/node";
import { DEPLOYMENT, NO_PROVIDER } from "../../../lib/market";
import { serverProvider } from "../../../lib/server";

// The demo issuer's desk: enables the caller's key as a holder (propose, wait
// the delay, apply) and mints 100,000 STKY-APT to it, signed here with the issuer key.
// ponytail: no lock; two callers at once race for the issuer settings UTxO and one fails. Queue them if the demo gets busy.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const MINT = 100_000n * 10n ** 6n;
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
  const { keyHash } = ((await request.json().catch(() => ({}))) ?? {}) as { keyHash?: unknown };
  if (typeof keyHash !== "string" || !/^[0-9a-f]{56}$/.test(keyHash)) return Response.json({ reason: "keyHash must be 56 hex characters" }, { status: 400 });

  const wallet = await makeWallet(provider, 0, words());
  const s = new Stocky({ deployment: DEPLOYMENT, provider, network: "preprod", wallet });
  const owner = { kind: "key" as const, hash: keyHash };
  const txs: Record<string, string> = {};
  const step = async (label: string, parts: Parameters<Stocky["build"]>[1]) => {
    txs[label] = await s.send(await s.build(label, parts));
    await waitTx(provider, txs[label]);
  };
  try {
    let issuer = await s.readIssuer();
    const holder = (a: IssuerAttestation | null) => Boolean(a?.holders.some((h) => h.hash === keyHash));
    if (holder(issuer.current) && (await s.collateralOf(owner)).qty > 0n) return Response.json({ reason: "This key is already enabled and holds STKY-APT" }, { status: 409 });
    if (!holder(issuer.current)) {
      // A change already pending is folded in, as the CLI does: the new holder is added to it.
      const base = issuer.next ?? issuer.current;
      if (!holder(base)) await step("issuer-allow", await setup.proposeAttestationParts(s, { ...base, holders: [...base.holders, owner] }));
      issuer = await s.readIssuer();
      // The CLI's margin: the node must be past nextApply before the apply's validity starts.
      if (issuer.nextApply !== null) await sleep(Math.max(0, issuer.nextApply - Date.now() + 65_000));
      await step("issuer-apply", await setup.applyAttestationParts(s));
    }
    await step("token-mint", await setup.mintCollateralParts(s, owner, MINT));
    return Response.json({ txs });
  } catch (cause) {
    console.error(cause);
    return Response.json({ reason: cause instanceof Error ? cause.message.split("\n")[0] : "The issuer could not finish", txs }, { status: 502 });
  }
}
