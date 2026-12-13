import { marketsOf, Stocky } from "stocky-off-chain";
import { makeWallet } from "stocky-off-chain/node";
import { DEPLOYMENT, NO_PROVIDER } from "../../../../lib/market";
import { serverProvider } from "../../../../lib/server";

// The issuer's buyback desk: liquidates one line of one market, signed here with the issuer key, the
// only buyer the market accepts. The issuer wallet needs the USDrf to pay the debt and the fee.
export const maxDuration = 120;
export const dynamic = "force-dynamic";

const words = () => (process.env.ISSUER_MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);

export async function POST(request: Request) {
  if (DEPLOYMENT.networkId !== 0) return Response.json({ reason: "Testnet only" }, { status: 403 });
  if (words().length < 12) return Response.json({ reason: "ISSUER_MNEMONIC is not set" }, { status: 503 });
  const provider = serverProvider();
  if (!provider) return Response.json({ reason: NO_PROVIDER }, { status: 503 });
  const { market, txHash, outputIndex } = ((await request.json().catch(() => ({}))) ?? {}) as { market?: unknown; txHash?: unknown; outputIndex?: unknown };
  const dep = typeof market === "number" ? marketsOf(DEPLOYMENT)[market] : undefined;
  if (!dep) return Response.json({ reason: "Unknown market" }, { status: 400 });
  if (typeof txHash !== "string" || !/^[0-9a-f]{64}$/.test(txHash) || typeof outputIndex !== "number") return Response.json({ reason: "The line reference is not valid" }, { status: 400 });
  try {
    const wallet = await makeWallet(provider, 0, words());
    const s = new Stocky({ deployment: dep, provider, network: "preprod", wallet });
    const tx = await s.send(await s.liquidate({ txHash, outputIndex }));
    return Response.json({ tx });
  } catch (cause) {
    console.error(cause);
    return Response.json({ reason: cause instanceof Error ? cause.message.split("\n")[0] : "The buyback could not finish" }, { status: 502 });
  }
}
