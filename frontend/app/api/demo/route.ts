import { output } from "@meshsdk/core";
import { Stocky } from "stocky-off-chain";
import { makeWallet, waitTx } from "stocky-off-chain/node";
import { DEPLOYMENT, NO_PROVIDER } from "../../../lib/market";
import { serverProvider } from "../../../lib/server";

// Funds a demo wallet once: the operator (MNEMONIC) sends it test ada, so a visitor without Lace can try
// every flow. The issuer then enables it and mints its lXAU through /api/issuer; USDrf it mints itself.
// ponytail: no global cap, the operator's ada is the cap. Add a counter in storage if it gets abused.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

// Two outputs: one pays, the other (5 ada alone) is the collateral of every transaction with a script. The library
// keeps it out of the inputs, so a demo wallet always has one.
const ADA = 25_000_000n;
const COLLATERAL = 5_000_000n;
const words = () => (process.env.MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);

export function GET() {
  return Response.json({ on: words().length >= 12 && DEPLOYMENT.networkId === 0 });
}

export async function POST(request: Request) {
  if (DEPLOYMENT.networkId !== 0) return Response.json({ reason: "Testnet only" }, { status: 403 });
  if (words().length < 12) return Response.json({ reason: "MNEMONIC is not set" }, { status: 503 });
  const provider = serverProvider();
  if (!provider) return Response.json({ reason: NO_PROVIDER }, { status: 503 });
  const { address } = ((await request.json().catch(() => ({}))) ?? {}) as { address?: unknown };
  if (typeof address !== "string" || !/^addr_test1[0-9a-z]{50,120}$/.test(address)) return Response.json({ reason: "address must be a preprod address" }, { status: 400 });
  try {
    // Once per wallet: an address that already holds anything is not a fresh demo wallet.
    if ((await provider.fetchAddressUTxOs(address)).length) return Response.json({ reason: "This wallet is already funded" }, { status: 409 });
    const fund = async () => {
      const wallet = await makeWallet(provider, 0, words());
      const s = new Stocky({ deployment: DEPLOYMENT, provider, network: "preprod", wallet });
      return s.send(await s.build("demo-fund", [output({ address, value: { lovelace: ADA } }), output({ address, value: { lovelace: COLLATERAL } })] as never));
    };
    // The operator also publishes prices (/api/oracle), so its UTxOs can be spent under us: wait for the
    // indexer to catch up and rebuild once.
    const hash = await fund().catch(async (cause) => {
      if (!/inputs are spent|BadInputsUTxO/i.test(String((cause as Error)?.message ?? JSON.stringify(cause)))) throw cause;
      await new Promise((r) => setTimeout(r, 25_000));
      return fund();
    });
    await waitTx(provider, hash, address);
    return Response.json({ hash });
  } catch (cause) {
    console.error(cause);
    return Response.json({ reason: cause instanceof Error ? cause.message.split("\n")[0] : "The operator could not fund the wallet" }, { status: 502 });
  }
}
