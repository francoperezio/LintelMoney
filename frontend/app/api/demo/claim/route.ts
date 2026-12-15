import { claimDemoWallet } from "stocky-off-chain/demo-pool";
import { DEPLOYMENT } from "../../../../lib/market";
import { serverProvider } from "../../../../lib/server";

// Hands out a demo wallet prepared in advance (`just -f off-chain/Justfile demo-pool <total>`): its words, once.
// With none left, or no keys, the answer is { words: null } and the browser makes a fresh wallet that /app/demo sets up.
// ponytail: no per-visitor cap, the pool is the cap: emptying it only brings back the slow path. Add one if it gets drained.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST() {
  const secret = (process.env.ISSUER_MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);
  const provider = serverProvider();
  if (DEPLOYMENT.networkId !== 0 || secret.length < 12 || !provider) return Response.json({ words: null });
  const words = await claimDemoWallet(provider, DEPLOYMENT, secret).catch((cause) => { console.error(cause); return null; });
  return Response.json({ words }, { headers: { "cache-control": "no-store" } });
}
