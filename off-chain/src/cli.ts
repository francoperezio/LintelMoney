// Stocky CLI. Amounts are whole tokens (6 decimals), days are days.
// Issuer commands sign with ISSUER_MNEMONIC; every other with MNEMONIC (the operator).
import { readFileSync } from "node:fs";

import { type Credential, type IssuerKyc, type MarketSettings, parseRef, qtyOf, type Deployment, Stocky, walletKey } from "./index.js";
import { actors, type Actors, loadEnv, readDeployment, run, runParts, stockyFor, topupOnDevnet, writeDeployment } from "./node.js";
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
/** Coin selection that leaves these seeds alone. */
const besides = (...rs: Ref[]) => (u: Ref) => !rs.some((r) => u.txHash === r.txHash && u.outputIndex === r.outputIndex);

/** The demo values of the spec. The feed is the deployment's mock. */
const DEMO_SETTINGS = (s: Stocky): MarketSettings => ({
  rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationDiscountBps: 500n,
  oraclePolicy: s.w.oracle!.policy, oracleName: s.w.oracle!.unit.slice(56), oracleScale: SCALE, oracleMaxAgeMs: 3_600_000n,
});
const SCALE = 1_000_000n;
const COLLATERAL = { name: "tXAU", ticker: "tXAU", decimals: DEC };

async function main() {
  const [cmd = "status", ...args] = process.argv.slice(2);
  const loaded = loadEnv();
  if (!loaded.ok) throw new Error(`Missing configuration: ${loaded.missing.join(", ")}. See ../.env.example.`);
  const a: Actors = await actors(loaded.env);
  const network = loaded.env.provider.kind === "yaci" ? "devnet" : loaded.env.network;
  const opKey = await walletKey(a.operator);
  let dep = readDeployment(network);
  const need = (): Deployment => { if (!dep) throw new Error(`No deployments/${network}.json: run core-deploy first`); return dep; };
  const op = () => stockyFor(a, need(), a.operator);
  const iss = () => { if (!a.issuer) throw new Error("ISSUER_MNEMONIC missing in .env.local"); return stockyFor(a, need(), a.issuer); };
  if (cmd === "issuer-address") return console.log(a.issuer ? (await walletKey(a.issuer)).address : "no issuer");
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
          for (const l of v.loans) console.log(`loan ${l.ref} debt ${show(l.debt)} collateral ${show(l.datum.collateralQty)} ltv ${pct(l.ltvBps)} liquidation below ${show(l.liquidationPrice)}${l.liquidatable ? " LIQUIDATABLE" : ""}`);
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
        dep = { network, networkId: loaded.env.networkId, core: setup.coreConfig(await setup.seeds(a.operator, 4)), operator: opKey.keyHash, usdrf: { tag: "usdrf", name: "USDrf", decimals: DEC }, collateral: COLLATERAL, txs: {} };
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
        d.issuer = { key: ik.keyHash, settings: { seed: (await setup.seeds(a.issuer, 1))[0]!, key: ik.keyHash, applyDelay: Number(args[0] ?? 60_000) } };
        writeDeployment(d);
      }
      if (d.txs["issuer-launch"]) return console.log("· issuer-launch done");
      const kyc: IssuerKyc = { holders: [{ kind: "key", hash: ik.keyHash }, { kind: "key", hash: opKey.keyHash }] };
      const s = iss();
      await runParts(s, "issuer-launch", setup.launchIssuerParts(s, kyc), d, besides(d.issuer.settings.seed));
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
    case "send-ada": {
      // Operator pays `ada` to `address`, split in `n` outputs (seeds for a new wallet).
      const s = op(), n = Number(args[2] ?? 5), each = units(arg(1, "ada")) / BigInt(n);
      const { output } = await import("@meshsdk/core");
      await runParts(s, "send-ada", Array.from({ length: n }, () => output({ address: arg(0, "address"), value: { lovelace: each } })) as never);
      return;
    }
    case "faucet-usdrf": {
      const s = op();
      await run(s, "faucet-usdrf", s.mintUsdrf(units(args[0] ?? "1000000"), args[1]), need());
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
      if (!d.oracle) {
        d.oracle = { key: opKey.keyHash, seed: (await setup.seeds(a.operator, 1))[0]!, source: { api: "coingecko", id: "pax-gold" } };
        writeDeployment(d);
      }
      if (d.txs["oracle-launch"]) return console.log("· oracle-launch done");
      const usd = args[0] ? Number(args[0]) : await setup.fetchUsd(d.oracle.source.id, process.env.COINGECKO_API_KEY);
      const s = op();
      await runParts(s, "oracle-launch", setup.launchOracleParts(s, setup.priceFrom(usd, SCALE)), d, besides(d.oracle.seed));
      return;
    }
    case "oracle-publish": {
      // A fixed USD price, or the source's current one.
      const d = need(), s = op();
      const usd = args[0] ? Number(args[0]) : await setup.fetchUsd(d.oracle!.source.id, process.env.COINGECKO_API_KEY);
      const r = await runParts(s, "oracle-publish", setup.publishPriceParts(s, setup.priceFrom(usd, SCALE)));
      return console.log(`published ${usd} USD (${r.hash})`);
    }
    case "market-deploy": {
      const d = need();
      if (!d.issuer || !d.oracle) throw new Error("Launch the issuer and the oracle first");
      if (!d.market) {
        const [settingsSeed, poolSeed] = await setup.seeds(a.operator, 2);
        d.market = { seed: poolSeed!, settings: { seed: settingsSeed!, key: opKey.keyHash, applyDelay: Number(args[0] ?? 60_000) }, treasury: opKey.address };
        writeDeployment(d);
        console.log(`market script ${op().market.hash}; the issuer must enable it: issuer-allow script:${op().market.hash}`);
      }
      const s = op();
      const m = d.market;
      const keep = besides(m.seed, m.settings.seed);
      if (!d.txs["market-launch"]) await runParts(s, "market-launch", setup.launchMarketParts(s, DEMO_SETTINGS(s)), d, keep);
      if (!m.refScript) {
        const r = await runParts(s, "market-ref-script", setup.marketRefScriptParts(s), d, keep);
        const ref = (await a.provider.fetchUTxOs(r.hash)).find((u) => u.output.scriptRef);
        m.refScript = { txHash: r.hash, outputIndex: ref!.input.outputIndex };
        writeDeployment(d);
      }
      return;
    }
    case "market-create": {
      // The seed deposit is never withdrawn: it keeps the first share price honest.
      const d = need(), s = op();
      if (d.txs["market-create"]) return console.log("· market-create done");
      await runParts(s, "market-create", setup.createMarketParts(s, units(args[0] ?? "100")), d, besides(d.market!.seed));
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
    case "deposit": { const s = op(); await run(s, "deposit", s.deposit(units(arg(0, "amount")))); return; }
    case "withdraw": { const s = op(); await run(s, "withdraw", s.withdraw(units(arg(0, "shares")))); return; }
    case "borrow": { const s = op(); await run(s, "borrow", s.borrow(units(arg(0, "collateralQty")), units(arg(1, "amount")))); return; }
    case "repay": { const s = op(); await run(s, "repay", s.repay(parseRef(arg(0, "loanRef")), arg(1, "amount|all") === "all" ? "all" : units(args[1]!))); return; }
    case "add-collateral": { const s = op(); await run(s, "add-collateral", s.addCollateral(parseRef(arg(0, "loanRef")), units(arg(1, "qty")))); return; }
    case "withdraw-collateral": { const s = op(); await run(s, "withdraw-collateral", s.withdrawCollateral(parseRef(arg(0, "loanRef")), units(arg(1, "qty")))); return; }
    case "liquidate": { const s = op(); await run(s, "liquidate", s.liquidate(parseRef(arg(0, "loanRef")))); return; }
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
