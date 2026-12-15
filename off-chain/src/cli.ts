// Stocky CLI. Amounts are whole tokens (6 decimals), days are days.
// Issuer commands sign with ISSUER_MNEMONIC; every other with MNEMONIC (the operator).
// Market commands act on the first market; MARKET=<ticker> picks another (see market-add).
import { readFileSync } from "node:fs";

import { assetParam, type Credential, DAY_MS, type IssuerKyc, type LineCard, type MarketSettings, marketsOf, type OutRef, parseRef, qtyOf, type Deployment, Stocky, walletKey } from "./index.js";
import { actors, type Actors, loadEnv, marketDeployment, readDeployment, run, runParts, stockyFor, topupOnDevnet, writeDeployment } from "./node.js";
import { registerWithdrawalScript } from "@contracts-library/meshjs";
import { fillDemoPool } from "./demo-pool.js";
import * as setup from "./setup.js";

const DEC = 6;
export function units(s: string, decimals = DEC): bigint {
  const [w, f = ""] = s.replace(/,/g, "").split(".");
  if (!/^\d+$/.test(w!) || !/^\d*$/.test(f) || f.length > decimals) throw new Error(`Not an amount: ${s}`);
  return BigInt(w!) * 10n ** BigInt(decimals) + BigInt(f.padEnd(decimals, "0") || "0");
}
const show = (q: bigint) => {
  const a = q < 0n ? -q : q;
  return `${q < 0n ? "-" : ""}${a / 10n ** BigInt(DEC)}.${(a % 10n ** BigInt(DEC)).toString().padStart(DEC, "0")}`;
};
const pct = (bps: bigint) => `${Number(bps) / 100}%`;
function credArg(s: string): Credential {
  const [kind, hash] = s.includes(":") ? s.split(":") : ["key", s];
  if (!/^[0-9a-f]{56}$/.test(hash!) || (kind !== "key" && kind !== "script")) throw new Error(`Expected [key:|script:]<56 hex>, got ${s}`);
  return { kind, hash: hash! } as Credential;
}
type Ref = { txHash: string; outputIndex: number };
/** A line by its current `<txHash>#<index>` or by a prefix of its id (lines move on every transaction; the id stays). */
async function lineArg(s: Stocky, a: string): Promise<OutRef> {
  if (a.includes("#")) return parseRef(a);
  const found = (await s.lines()).filter((l) => l.datum.id.startsWith(a));
  if (found.length !== 1) throw new Error(`${found.length} lines with an id starting ${a}`);
  return found[0]!.utxo.input;
}
/** `holder=limit`, holder "me" for the signing wallet. */
const cardArg = (me: string) => (a: string) => {
  const [h, l] = a.split("=");
  if (!h || !l) throw new Error(`Expected <holder>=<limit>, got ${a}`);
  return { holder: h === "me" ? { kind: "key" as const, hash: me } : credArg(h), limit: units(l) };
};
/** Coin selection that leaves these seeds alone. */
const besides = (...rs: Ref[]) => (u: Ref) => !rs.some((r) => u.txHash === r.txHash && u.outputIndex === r.outputIndex);

/** Risk per asset, decided 2026-12-13: the riskier the asset, the higher the rate and the lower the LTV.
 *  lXAG moves about twice as much as gold and trades thin; lBRKB prices only in New York regular hours.
 *  None of the three has a price on weekends, so a price stays usable 96 h: Friday's close carries a long
 *  weekend (lBRKB: Friday 16:00 to Tuesday 09:30 with a Monday holiday) and allowances keep paying. */
const WEEKEND_MS = 96n * 3_600_000n;
type Risk = Pick<MarketSettings, "rateBpsYear" | "maxLtvBps" | "liquidationThresholdBps" | "liquidationBonusBps" | "oracleMaxAgeMs">;
const RISK: Record<string, Risk> = {
  lXAU: { rateBpsYear: 600n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationBonusBps: 500n, oracleMaxAgeMs: WEEKEND_MS },
  lXAG: { rateBpsYear: 900n, maxLtvBps: 5500n, liquidationThresholdBps: 6500n, liquidationBonusBps: 800n, oracleMaxAgeMs: WEEKEND_MS },
  lBRKB: { rateBpsYear: 700n, maxLtvBps: 6000n, liquidationThresholdBps: 7000n, liquidationBonusBps: 700n, oracleMaxAgeMs: WEEKEND_MS },
};

/** The demo values of the spec, with the asset's risk when it has one. The feed is the market's mock. */
const DEFAULT_RISK: Risk = { rateBpsYear: 800n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationBonusBps: 500n, oracleMaxAgeMs: 3_600_000n };
const DEMO_SETTINGS = (s: Stocky): MarketSettings => ({
  feeBps: 1000n, liquidationFeeBps: 100n, graceMs: 7n * DAY_MS, ...(RISK[s.w.dep.collateral.ticker ?? s.w.dep.collateral.name] ?? DEFAULT_RISK),
  oraclePolicy: s.w.oracle!.policy, oracleName: s.w.oracle!.unit.slice(56), oracleScale: SCALE,
});
const SCALE = 1_000_000n;
const COLLATERAL = { name: "lXAU", ticker: "lXAU", decimals: DEC };
/** Mainnet's stable: Moneta's USDM (CIP-68 fungible, label 333), checked on Koios 2026-12-13. No faucet. */
const USDM = { tag: "usdm", name: "USDM", decimals: 6, policy: "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad", nameHex: "0014df105553444d" };

async function main() {
  const [cmd = "status", ...args] = process.argv.slice(2);
  const loaded = loadEnv();
  if (!loaded.ok) throw new Error(`Missing configuration: ${loaded.missing.join(", ")}. See ../.env.example.`);
  const a: Actors = await actors(loaded.env);
  const network = loaded.env.provider.kind === "yaci" ? "devnet" : loaded.env.network;
  const opKey = await walletKey(a.operator);
  const root = readDeployment(network);
  let dep = root && marketDeployment(root, process.env.MARKET);
  const need = (): Deployment => { if (!dep) throw new Error(`No deployments/${network}.json: run core-deploy first`); return dep; };
  const op = () => stockyFor(a, need(), a.operator);
  const iss = () => { if (!a.issuer) throw new Error("ISSUER_MNEMONIC missing in .env.local"); return stockyFor(a, need(), a.issuer); };
  if (cmd === "issuer-address") return console.log(a.issuer ? (await walletKey(a.issuer)).address : "no issuer");
  /** A fixed USD price from the first argument, or the feed source's current one. */
  const usdArg = async (d: Deployment) => {
    if (args[0]) return Number(args[0]);
    if (!d.oracle?.source) throw new Error("This feed has no source: give a USD price");
    return setup.fetchUsd(d.oracle.source.id, process.env.COINGECKO_API_KEY);
  };
  /** Every seed the deployment names, of every market: no seed or coin selection may take one another market still waits on. */
  const taken = (): Ref[] => (root ? marketsOf(root).flatMap((d) => [d.issuer?.settings.seed, d.oracle?.seed, d.market?.seed, d.market?.settings.seed]).filter((r): r is Ref => !!r) : []);
  const keep = () => besides(...taken());
  const arg = (i: number, name: string) => { const v = args[i]; if (v === undefined) throw new Error(`usage: ${cmd} … <${name}>`); return v; };

  switch (cmd) {
    case "status": {
      console.log(`network ${network}, provider ${loaded.env.provider.kind}, operator ${opKey.address}`);
      if (a.issuer) console.log(`issuer ${(await walletKey(a.issuer)).address}`);
      if (!dep) return console.log("no deployment yet");
      const s = op();
      console.log(JSON.stringify(dep.summary, null, 2));
      if (s.w.issuer) { const i = await s.readIssuer().catch(() => null); if (i) console.log("issuer settings", { holders: i.current.holders.length, pending: !!i.next }); }
      if (s.w.market) {
        const v = await s.marketView().catch((e: Error) => { console.log(`market: ${e.message}`); return null; });
        if (v) {
          const p = v.pool.accrued;
          console.log("market settings", v.settings.current, v.settings.next ? `pending, applies after ${new Date(v.settings.nextApply!).toISOString()}` : "");
          console.log(`price ${show(v.price)} ${v.fresh ? "fresh" : "STALE"}${v.feed ? ` (created ${new Date(v.feed.created).toISOString()})` : ""}`);
          console.log(`pool cash ${show(v.pool.cash)} shares ${show(p.totalShares)} share ${show(v.shareValue)} reserve ${show(p.reserve)} rate ${pct(p.rateBpsYear)} utilization ${pct(v.utilizationBps)} supply APY ${pct(v.supplyRateBps)}`);
          for (const l of v.lines) {
            const d = l.datum;
            console.log(`line ${d.id.slice(0, 16)} at ${l.ref} owner ${d.owner.hash.slice(0, 12)} debt ${show(l.debt)} of ${show(d.creditLimit)} collateral ${show(d.collateralQty)} ltv ${pct(l.ltvBps)} cards stop below ${show(l.stopPrice)} liquidation below ${show(l.liquidationPrice)}${l.liquidatable ? " LIQUIDATABLE" : ""}`);
            l.cards.forEach((c, i) => console.log(`  card ${i} ${c.holder.kind}:${c.holder.hash.slice(0, 12)} spent ${show(c.spentNow)} of ${show(c.limit)} available ${show(c.available)}${c.frozen ? " FROZEN" : ""}`));
          }
        }
      }
      const mine = await a.provider.fetchAddressUTxOs(opKey.address);
      console.log(`operator USDrf ${show(mine.reduce((t, u) => t + qtyOf(u, s.w.usdrf.unit), 0n))}${s.w.market ? ` shares ${show(mine.reduce((t, u) => t + qtyOf(u, s.market.shareUnit), 0n))}` : ""}`);
      if (s.w.issuer) console.log(`operator collateral ${show((await s.collateralOf({ kind: "key", hash: opKey.keyHash })).qty)}`);
      return;
    }
    case "core-adopt": {
      // Reuse a core already deployed by another record (the spike's preprod core).
      if (dep) throw new Error(`deployments/${network}.json already exists`);
      const src = JSON.parse(readFileSync(arg(0, "deployment.json"), "utf8"));
      dep = { network, networkId: loaded.env.networkId, core: src.config, operator: opKey.keyHash, usdrf: { tag: "usdrf", name: "USDrf", decimals: DEC }, collateral: COLLATERAL, txs: Object.fromEntries(Object.entries(src.txs).filter(([k]) => k.startsWith("core-")).map(([k, v]) => [k, (v as { hash: string }).hash])) };
      writeDeployment(dep);
      return console.log(`adopted core from ${args[0]}`);
    }
    case "core-deploy": {
      if (!dep) {
        const topped = await topupOnDevnet(a.provider, opKey.address, "20000");
        if (topped) for (let i = 0; i < 6; i++) await topupOnDevnet(a.provider, opKey.address, "100");
        if (topped) await new Promise((r) => setTimeout(r, 3000));
        dep = { network, networkId: loaded.env.networkId, core: setup.coreConfig(await setup.seeds(a.operator, 4)), operator: opKey.keyHash, usdrf: network === "mainnet" ? USDM : { tag: "usdrf", name: "USDrf", decimals: DEC }, collateral: COLLATERAL, txs: {} };
        writeDeployment(dep);
      }
      const s = op();
      for (const [label, parts] of setup.coreSteps(s, dep.operator)) {
        if (dep.txs[label]) { console.log(`· ${label} done`); continue; }
        await runParts(s, label, parts(), dep, setup.coreReserved(dep.core));
      }
      return;
    }
    case "issuer-launch": {
      const d = need();
      if (!a.issuer) throw new Error("ISSUER_MNEMONIC missing");
      const ik = await walletKey(a.issuer);
      if (!d.issuer) {
        d.issuer = { key: ik.keyHash, settings: { seed: (await setup.seeds(a.issuer, 1, taken()))[0]!, key: ik.keyHash, applyDelay: Number(args[0] ?? 60_000) } };
        writeDeployment(d);
      }
      if (d.txs["issuer-launch"]) return console.log("· issuer-launch done");
      const kyc: IssuerKyc = { holders: [{ kind: "key", hash: ik.keyHash }, { kind: "key", hash: opKey.keyHash }] };
      const s = iss();
      await runParts(s, "issuer-launch", setup.launchIssuerParts(s, kyc), d, keep());
      return;
    }
    case "token-register": {
      const d = need(), s = iss();
      if (!d.txs["token-stakes"]) {
        try {
          await runParts(s, "token-stakes", setup.registerRwaParts(s), d);
        } catch (e) {
          const done = setup.alreadyRegistered(e);
          if (!done.length) throw e;
          const rest = setup.registerRwaParts(s, done);
          if ((rest as unknown[]).length) await runParts(s, "token-stakes", rest, d);
        }
      }
      if (!d.txs["token-register"]) await runParts(s, "token-register", setup.insertNodeParts(s), d);
      return;
    }
    case "token-mint": {
      const s = iss();
      const owner = args[0] === "operator" || args[0] === undefined ? { kind: "key" as const, hash: opKey.keyHash } : credArg(args[0]);
      await runParts(s, "token-mint", setup.mintCollateralParts(s, owner, units(args[1] ?? "100000")), need());
      return;
    }
    case "token-transfer": {
      const s = op();
      await run(s, "token-transfer", s.transferCollateral(credArg(arg(0, "credential")), units(arg(1, "qty"))), need());
      return;
    }
    case "asset-create": {
      // A new CIP-113 asset of the issuer, on the same KYC holders: its scripts' stakes, then its registry node and catalog record.
      const s = iss(), decimals = Number(args[1] ?? DEC);
      const asset = s.issuer.asset(assetParam(arg(0, "ticker"), decimals));
      try {
        await runParts(s, `asset-stakes-${asset.ticker}`, setup.registerRwaParts(s, [s.issuer.thirdParty.hash], asset), need());
      } catch (e) {
        if (!setup.alreadyRegistered(e).length) throw e;
        console.log("· stakes already registered");
      }
      await runParts(s, `asset-register-${asset.ticker}`, setup.insertNodeParts(s, asset), need());
      return console.log(`${asset.ticker} (${decimals} decimals) policy ${asset.policy}`);
    }
    case "market-add": {
      // A market for an asset of the issuer: its record, then with MARKET=<ticker>: oracle-launch, market-deploy, issuer-allow, issuer-apply, market-create.
      const r = root ?? need(), ticker = arg(0, "ticker");
      if (marketsOf(r).some((d) => (d.collateral.ticker ?? d.collateral.name) === ticker)) return console.log(`· ${ticker} market already listed`);
      const asset = (await op().assets()).find((x) => x.ticker === ticker);
      if (!asset) throw new Error(`The issuer has no asset ${ticker}: asset-create first`);
      (r.markets ??= []).push({ collateral: { name: ticker, ticker, decimals: asset.decimals, param: asset.param }, txs: {} });
      writeDeployment(r);
      return console.log(`${ticker} market listed; next: MARKET=${ticker} just oracle-launch <usd>`);
    }
    case "markets": {
      // Every market: its pool and settings, read from chain.
      for (const d of marketsOf(need())) {
        const s = stockyFor(a, d, a.operator), t = d.collateral.ticker ?? d.collateral.name;
        if (!d.market) { console.log(`${t}: no market yet`); continue; }
        const v = await s.marketView().catch((e: Error) => { console.log(`${t}: ${e.message}`); return null; });
        if (!v) continue;
        const m = v.settings.current, p = v.pool.accrued;
        console.log(`${t} market ${s.market.hash} price ${show(v.price)} ${v.fresh ? "fresh" : "stale"} cash ${show(v.pool.cash)} shares ${show(p.totalShares)} share ${show(v.shareValue)} rate ${pct(m.rateBpsYear)} fee ${pct(m.feeBps)} max LTV ${pct(m.maxLtvBps)} liquidation ${pct(m.liquidationThresholdBps)} buyback discount ${pct(m.liquidationBonusBps)} fee ${pct(m.liquidationFeeBps)} deposit APY ${pct(v.supplyRateBps)} lines ${v.lines.length}`);
      }
      return;
    }
    case "assets": {
      // Every asset of the issuer, read from chain; holdings of the issuer wallet when ISSUER_MNEMONIC is set.
      const s = op();
      const held = a.issuer ? await s.heldBy({ kind: "key", hash: (await walletKey(a.issuer)).keyHash }) : {};
      for (const x of await s.assets()) {
        const supply = await s.supplyOf(x);
        console.log(`${x.ticker} decimals ${x.decimals} policy ${x.policy} supply ${supply === null ? "?" : supply} issuer holds ${held[x.unit] ?? 0n}`);
      }
      const k = await s.readIssuer();
      return console.log(`holders ${k.current.holders.map((h) => `${h.kind}:${h.hash}`).join(" ")}`);
    }
    case "asset-mint":
    case "asset-transfer": {
      // asset-mint <ticker> <owner> <qty> | asset-transfer <ticker> <credential> <qty>: the issuer signs. Owner "issuer" is the issuer's key.
      const s = iss();
      const ticker = arg(0, "ticker");
      const asset = (await s.assets()).find((x) => x.ticker === ticker);
      if (!asset) throw new Error(`The issuer has no asset ${ticker}: see assets`);
      const to = args[1] === "issuer" ? { kind: "key" as const, hash: (await walletKey(a.issuer!)).keyHash } : credArg(arg(1, "credential"));
      const qty = units(arg(2, "qty"), asset.decimals);
      if (cmd === "asset-mint") await runParts(s, cmd, setup.mintCollateralParts(s, to, qty, asset));
      else await run(s, cmd, s.transferCollateral(to, qty, asset));
      return;
    }
    case "send-ada": {
      // Operator pays `ada` to `address`, split in `n` outputs (seeds for a new wallet, or its own before core-deploy).
      // It needs no deployment: without one the transaction is built on a placeholder core that nothing reads.
      const none: Ref = { txHash: "00".repeat(32), outputIndex: 0 };
      const s = dep ? op() : stockyFor(a, { network, networkId: loaded.env.networkId, core: setup.coreConfig([none, none, none, none]), operator: opKey.keyHash, usdrf: { tag: "usdrf", name: "USDrf", decimals: DEC }, collateral: COLLATERAL, txs: {} }, a.operator);
      const n = Number(args[2] ?? 5), each = units(arg(1, "ada")) / BigInt(n);
      const { output } = await import("@meshsdk/core");
      await runParts(s, "send-ada", Array.from({ length: n }, () => output({ address: arg(0, "address"), value: { lovelace: each } })) as never);
      return;
    }
    case "faucet-usdrf": {
      const s = op();
      await run(s, "faucet-usdrf", s.mintUsdrf(units(args[0] ?? "1000000"), args[1]), need());
      return;
    }
    case "demo-pool": {
      // demo-pool <total>: wallets 0 to total - 1 ready for visitors (see demo-pool.ts). Run it again with a larger total to add more.
      if (network === "mainnet") throw new Error("Demo wallets are for testnets");
      const total = Number(arg(0, "total"));
      if (!Number.isInteger(total) || total < 1 || total > 100) throw new Error("total must be 1 to 100");
      await fillDemoPool(op(), iss(), { operator: a.operator, issuer: a.issuer! }, a.provider, loaded.env.issuerMnemonic!, total);
      return;
    }
    case "issuer-allow": {
      const s = iss();
      const cur = await s.readIssuer();
      const base = cur.next ?? cur.current;
      const c = credArg(arg(0, "credential"));
      await runParts(s, cmd, setup.proposeKycParts(s, { holders: [...base.holders.filter((h) => h.hash !== c.hash), c] }), need());
      const after = await s.readIssuer();
      return console.log(`pending; issuer-apply after ${new Date(after.nextApply!).toISOString()}`);
    }
    case "issuer-apply": {
      const s = iss();
      const cur = await s.readIssuer();
      if (cur.nextApply && cur.nextApply > Date.now() - 60_000) await new Promise((r) => setTimeout(r, cur.nextApply! - Date.now() + 65_000));
      await runParts(s, "issuer-apply", setup.applyKycParts(s), need());
      return;
    }
    case "oracle-launch": {
      const d = need();
      // oracle-launch [usd] [coingecko id]: lXAU follows PAX Gold; a feed with no source takes a fixed price.
      if (!d.oracle) {
        const id = args[1] ?? (d.collateral.name === COLLATERAL.name ? "pax-gold" : undefined);
        d.oracle = { key: opKey.keyHash, seed: (await setup.seeds(a.operator, 1, taken()))[0]!, ...(id && { source: { api: "coingecko" as const, id } }) };
        writeDeployment(d);
      }
      if (d.txs["oracle-launch"]) return console.log("· oracle-launch done");
      const usd = await usdArg(d);
      const s = op();
      await runParts(s, "oracle-launch", setup.launchOracleParts(s, setup.priceFrom(usd, SCALE)), d, keep());
      return;
    }
    case "oracle-publish": {
      // A fixed USD price, or the source's current one.
      const d = need(), s = op();
      const usd = await usdArg(d);
      const r = await runParts(s, "oracle-publish", setup.publishPriceParts(s, setup.priceFrom(usd, SCALE)));
      return console.log(`published ${usd} USD (${r.hash})`);
    }
    case "market-deploy": {
      const d = need();
      if (!d.issuer || !d.oracle) throw new Error("Launch the issuer and the oracle first");
      if (!d.market) {
        const [settingsSeed, poolSeed] = await setup.seeds(a.operator, 2, taken());
        d.market = { seed: poolSeed!, settings: { seed: settingsSeed!, key: opKey.keyHash, applyDelay: Number(args[0] ?? 60_000) }, treasury: opKey.address };
        writeDeployment(d);
        console.log(`market script ${op().market.hash}; the issuer must enable it: issuer-allow script:${op().market.hash}`);
      }
      const s = op();
      const m = d.market;
      if (!d.txs["market-launch"]) await runParts(s, "market-launch", setup.launchMarketParts(s, DEMO_SETTINGS(s)), d, keep());
      if (!m.refScript) {
        const r = await runParts(s, "market-ref-script", setup.marketRefScriptParts(s), d, keep());
        const ref = (await a.provider.fetchUTxOs(r.hash)).find((u) => u.output.scriptRef);
        m.refScript = { txHash: r.hash, outputIndex: ref!.input.outputIndex };
        writeDeployment(d);
      }
      return;
    }
    case "market-renew": {
      // A new market script on the same settings, oracle and token: a fresh seed, its withdrawal
      // stake registered, the old market's txs kept under "<prefix>-". Then market-deploy (reference
      // script), issuer-allow script:<hash>, issuer-apply, market-create.
      const d = need(), m = d.market;
      if (!m || !d.txs["market-launch"]) throw new Error("No launched market to renew: run market-deploy");
      if (!d.txs["market-stake"]) {
        const prefix = arg(0, "prefix for the old market's txs");
        for (const k of ["market-ref-script", "market-create", "issuer-allow", "issuer-apply"]) if (d.txs[k]) { d.txs[`${prefix}-${k}`] = d.txs[k]!; delete d.txs[k]; }
        m.seed = (await setup.seeds(a.operator, 1, taken()))[0]!;
        delete m.refScript;
        writeDeployment(d);
        const s = op();
        await runParts(s, "market-stake", [registerWithdrawalScript(s.market.script)] as never, d, keep());
      }
      return console.log(`market script ${op().market.hash}; next: market-deploy, issuer-allow script:${op().market.hash}`);
    }
    case "market-create": {
      // The seed deposit is never withdrawn: it keeps the first share price honest.
      const d = need(), s = op();
      if (d.txs["market-create"]) return console.log("· market-create done");
      await runParts(s, "market-create", setup.createMarketParts(s, units(args[0] ?? "100")), d, keep());
      return;
    }
    case "market-propose": {
      // A field of MarketSettings and its new value, e.g. rateBpsYear 1200.
      const s = op();
      const cur = await s.readMarket();
      const field = arg(0, "field") as keyof MarketSettings;
      const base = cur.next ?? cur.current;
      if (!(field in base)) throw new Error(`No field ${field}. Fields: ${Object.keys(base).join(", ")}`);
      const v = arg(1, "value");
      const next = { ...base, [field]: typeof base[field] === "bigint" ? BigInt(v) : v } as MarketSettings;
      await runParts(s, "market-propose", setup.proposeMarketParts(s, next), need());
      const after = await s.readMarket();
      return console.log(`pending; market-apply after ${new Date(after.nextApply!).toISOString()}, then sync`);
    }
    case "market-apply": {
      const s = op();
      const cur = await s.readMarket();
      if (cur.nextApply && cur.nextApply > Date.now() - 60_000) await new Promise((r) => setTimeout(r, cur.nextApply! - Date.now() + 65_000));
      await runParts(s, "market-apply", setup.applyMarketParts(s), need());
      return;
    }
    case "deposit": { const s = op(); await run(s, "deposit", s.deposit(units(arg(0, "amount"))), need()); return; } // records the market's latest deposit
    case "withdraw": { const s = op(); await run(s, "withdraw", s.withdraw(units(arg(0, "shares")))); return; }
    case "line-open": {
      // line-open <collateralQty> <creditLimit> <holder=limit,holder=limit> [days]
      const s = op();
      const cards = arg(2, "holder=limit,…").split(",").map(cardArg(opKey.keyHash));
      await run(s, "line-open", s.openLine({ collateralQty: units(arg(0, "collateralQty")), creditLimit: units(arg(1, "creditLimit")), cards, periodMs: BigInt(args[3] ?? 30) * DAY_MS }));
      return;
    }
    case "line-manage": {
      // line-manage <line> limit <amount> | days <n> | card <holder=limit> | freeze <ix> | unfreeze <ix> | remove <ix>
      const s = op(), ref = await lineArg(s, arg(0, "line"));
      const d = (await s.lines()).find((l) => l.utxo.input.txHash === ref.txHash && l.utxo.input.outputIndex === ref.outputIndex)!.datum;
      const what = arg(1, "limit|days|card|freeze|unfreeze|remove"), v = arg(2, "value");
      const at = (f: (c: LineCard) => LineCard | null) => d.cards.flatMap((c, i) => (i === Number(v) ? [f(c)].filter((x): x is LineCard => x !== null) : [c]));
      const next = what === "limit" ? { creditLimit: units(v) }
        : what === "days" ? { periodMs: BigInt(v) * DAY_MS }
        : what === "freeze" ? { cards: at((c) => ({ ...c, frozen: true })) }
        : what === "unfreeze" ? { cards: at((c) => ({ ...c, frozen: false })) }
        : what === "remove" ? { cards: at(() => null) }
        : what === "card" ? (() => {
          // Same holder: change its limit. New holder: a new card, its period starting at its first spend.
          const c = cardArg(opKey.keyHash)(v);
          const i = d.cards.findIndex((x) => x.holder.hash === c.holder.hash);
          return { cards: i >= 0 ? d.cards.map((x, j) => (j === i ? { ...x, limit: c.limit } : x)) : [...d.cards, { ...c, spent: 0n, periodStart: 0n, frozen: false }] };
        })()
        : (() => { throw new Error(`Unknown line-manage ${what}`); })();
      await run(s, "line-manage", s.manageLine(ref, next));
      return;
    }
    case "spend": {
      // spend <line> <cardIx> <amount> [address]
      const s = op();
      await run(s, "spend", s.spend(await lineArg(s, arg(0, "line")), Number(arg(1, "cardIx")), units(arg(2, "amount")), args[3]));
      return;
    }
    case "repay": { const s = op(); await run(s, "repay", s.repay(await lineArg(s, arg(0, "line")), arg(1, "amount|all") === "all" ? "all" : units(args[1]!))); return; }
    case "collateral-add": { const s = op(); await run(s, "collateral-add", s.addCollateral(await lineArg(s, arg(0, "line")), units(arg(1, "qty")))); return; }
    case "collateral-take": { const s = op(); await run(s, "collateral-take", s.withdrawCollateral(await lineArg(s, arg(0, "line")), units(arg(1, "qty")))); return; }
    case "line-close": { const s = op(); await run(s, "line-close", s.closeLine(await lineArg(s, arg(0, "line")))); return; }
    case "liquidate": { const s = iss(); await run(s, "liquidate", s.liquidate(await lineArg(s, arg(0, "line")))); return; }
    case "sync": { const s = op(); await run(s, "sync", s.sync()); return; }
    case "collect": { const s = op(); await run(s, "collect", s.collect(args[0] ? units(args[0]) : undefined)); return; }
    default:
      throw new Error(`Unknown command ${cmd}. See off-chain/Justfile.`);
  }
}

main().then(() => process.exit(0), (err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

export { Stocky };
