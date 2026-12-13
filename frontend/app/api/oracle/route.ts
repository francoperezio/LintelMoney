import { marketsOf, setup, Stocky } from "stocky-off-chain";
import { makeWallet, waitTx } from "stocky-off-chain/node";
import { DEPLOYMENT, NO_PROVIDER } from "../../../lib/market";
import { serverProvider } from "../../../lib/server";

// The demo operator's price desk: republishes every mock feed whose price is over an hour old or about to go stale,
// signed here with the operator key (MNEMONIC). The markets accept a price for 96 h, so a quiet weekend does not pause them. A feed with a CoinGecko `source` takes its current price; the others a fixed one below.
// Anyone may call it: it only publishes when a feed is old, so a burst of calls costs one transaction per feed an hour.
// ponytail: fixed prices until the Pyth redeploy; then every market reads Pyth on-chain and this route goes away.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const SCALE = 1_000_000n;
/** USD per unit for feeds without a source. */
const FIXED: Record<string, number> = { lBRKB: 500 };
/** Republish when less than this is left before the market stops accepting the price. */
const MARGIN_MS = 20 * 60_000;
/** Republish anyway past this age, so the price follows the market. */
const REFRESH_MS = 3_600_000;
const words = () => (process.env.MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);
const running: { at: number } = { at: 0 };

export function GET() {
  return Response.json({ on: words().length >= 12 && DEPLOYMENT.networkId === 0 });
}

export async function POST() {
  if (DEPLOYMENT.networkId !== 0) return Response.json({ reason: "Testnet only" }, { status: 403 });
  if (words().length < 12) return Response.json({ reason: "MNEMONIC is not set" }, { status: 503 });
  const provider = serverProvider();
  if (!provider) return Response.json({ reason: NO_PROVIDER }, { status: 503 });
  // One run at a time per instance: the feeds share the operator's wallet UTxOs.
  if (Date.now() - running.at < 4 * 60_000) return Response.json({ busy: true }, { status: 202 });
  running.at = Date.now();
  const wallet = await makeWallet(provider, 0, words());
  const done: Record<string, string> = {};
  const skipped: Record<string, string> = {};
  try {
    for (const d of marketsOf(DEPLOYMENT)) {
      const ticker = d.collateral.ticker ?? d.collateral.name;
      if (!d.oracle) { skipped[ticker] = "no feed"; continue; }
      const s = new Stocky({ deployment: d, provider, network: "preprod", wallet });
      const cur = (await s.readMarket()).current;
      const feed = await s.readPrice(cur).catch(() => null);
      const left = feed ? Math.min(feed.expiry, feed.created + Number(cur.oracleMaxAgeMs)) - Date.now() : 0;
      if (feed && left > MARGIN_MS && Date.now() - feed.created < REFRESH_MS) { skipped[ticker] = `published ${Math.round((Date.now() - feed.created) / 60_000)} min ago`; continue; }
      const usd = d.oracle.source ? await setup.fetchUsd(d.oracle.source.id, process.env.COINGECKO_API_KEY) : FIXED[ticker];
      if (!usd) { skipped[ticker] = "no source and no fixed price"; continue; }
      done[ticker] = await s.send(await s.build("oracle-publish", await setup.publishPriceParts(s, setup.priceFrom(usd, SCALE))));
      // The next feed is paid from this tx's change: wait until the wallet's address shows it.
      await waitTx(provider, done[ticker], await wallet.getChangeAddress());
    }
    return Response.json({ done, skipped });
  } catch (cause) {
    console.error(cause);
    return Response.json({ reason: cause instanceof Error ? cause.message.split("\n")[0] : "Publishing failed", done, skipped }, { status: 502 });
  } finally {
    running.at = 0;
  }
}
