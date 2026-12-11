// Stocky CLI. Amounts are whole tokens (6 decimals), days are days.
// Issuer commands sign with ISSUER_MNEMONIC; every other with MNEMONIC (the operator).
import { readFileSync } from "node:fs";

import { type Credential, DAY_MS, type Deployment, type IssuerAttestation, type MarketSettings, parseRef, qtyOf, Stocky, walletKey } from "./index.js";
import { actors, type Actors, loadEnv, readDeployment, run, runParts, stockyFor, topupOnDevnet, writeDeployment } from "./node.js";
import * as setup from "./setup.js";

const DEC = 6;
export function units(s: string, decimals = DEC): bigint {
  const [w, f = ""] = s.replace(/,/g, "").split(".");
  if (!/^\d+$/.test(w!) || !/^\d*$/.test(f) || f.length > decimals) throw new Error(`Not an amount: ${s}`);
  return BigInt(w!) * 10n ** BigInt(decimals) + BigInt(f.padEnd(decimals, "0") || "0");
}
const show = (q: bigint) => `${q / 10n ** BigInt(DEC)}.${(q % 10n ** BigInt(DEC)).toString().padStart(DEC, "0")}`;
function credArg(s: string): Credential {
  const [kind, hash] = s.includes(":") ? s.split(":") : ["key", s];
  if (!/^[0-9a-f]{56}$/.test(hash!) || (kind !== "key" && kind !== "script")) throw new Error(`Expected [key:|script:]<56 hex>, got ${s}`);
  return { kind, hash: hash! } as Credential;
}

const DEMO_SETTINGS = (operator: string, devnet: boolean): MarketSettings => ({
  maxLtvBps: 7000n, feeBps: 1000n, liquidationDiscountBps: 1000n,
  graceMs: devnet ? 120_000n : 72n * 3_600_000n, maxTermMs: 365n * DAY_MS, liquidators: [operator],
});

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
      console.log(JSON.stringify(setup && dep.summary, null, 2));
      if (s.w.issuer) { const i = await s.readIssuer().catch(() => null); if (i) console.log("issuer settings", { holders: i.current.holders.length, price: `${i.current.priceNum}/${i.current.priceDen}`, validUntil: new Date(i.current.priceValidUntil).toISOString(), pending: !!i.next }); }
      if (s.w.market) {
        const m = await s.readMarket().catch(() => null);
        if (m) console.log("market settings", m.current, m.next ? `pending, applies after ${new Date(m.nextApply!).toISOString()}` : "");
        for (const p of await s.listPools()) console.log(`pool ${p.ref} cash ${show(p.cash)} rate ${p.datum.rateBpsYear} bps max ${p.datum.maxTermMs / DAY_MS} d owner ${p.datum.owner.hash.slice(0, 8)}`);
        for (const l of await s.loansWithState()) console.log(`loan ${l.ref} debt ${show(l.debt)} collateral ${show(l.datum.collateralQty)} due ${new Date(l.datum.due).toISOString()} ${l.healthy ? "healthy" : "UNHEALTHY"}${l.datum.callDeadline ? ` called until ${new Date(l.datum.callDeadline).toISOString()}` : ""}${l.liquidatable ? " LIQUIDATABLE" : ""}`);
      }
      const usd = (await a.provider.fetchAddressUTxOs(opKey.address)).reduce((t, u) => t + qtyOf(u, s.w.usdrf.unit), 0n);
      console.log(`operator USDrf ${show(usd)}`);
      if (s.w.issuer) console.log(`operator collateral ${show((await s.collateralOf({ kind: "key", hash: opKey.keyHash })).qty)}`);
      return;
    }
    case "core-adopt": {
      // Reuse a core already deployed by another record (the spike's preprod core).
      if (dep) throw new Error(`deployments/${network}.json already exists`);
      const src = JSON.parse(readFileSync(arg(0, "deployment.json"), "utf8"));
      dep = { network, networkId: loaded.env.networkId, core: src.config, operator: opKey.keyHash, usdrf: { tag: "usdrf", name: "USDrf", decimals: DEC }, collateral: { name: "STKY-APT", decimals: DEC }, txs: Object.fromEntries(Object.entries(src.txs).filter(([k]) => k.startsWith("core-")).map(([k, v]) => [k, (v as { hash: string }).hash])) };
      writeDeployment(dep);
      return console.log(`adopted core from ${args[0]}`);
    }
    case "core-deploy": {
      if (!dep) {
        const topped = await topupOnDevnet(a.provider, opKey.address, "20000");
        if (topped) for (let i = 0; i < 6; i++) await topupOnDevnet(a.provider, opKey.address, "100");
        if (topped) await new Promise((r) => setTimeout(r, 3000));
        dep = { network, networkId: loaded.env.networkId, core: setup.coreConfig(await setup.seeds(a.operator, 4)), operator: opKey.keyHash, usdrf: { tag: "usdrf", name: "USDrf", decimals: DEC }, collateral: { name: "STKY-APT", decimals: DEC }, txs: {} };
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
      const holders: Credential[] = [{ kind: "key", hash: ik.keyHash }, { kind: "key", hash: opKey.keyHash }];
      const att: IssuerAttestation = { holders, priceNum: 1n, priceDen: 1n, valuationRef: "00".repeat(32), priceValidUntil: Date.now() + 35 * 86_400_000 };
      const s = iss();
      await runParts(s, "issuer-launch", setup.launchIssuerParts(s, att), d, (u) => !(u.txHash === d.issuer!.settings.seed.txHash && u.outputIndex === d.issuer!.settings.seed.outputIndex));
      return;
    }
    case "token-register": {
      const d = need(), s = iss();
      if (!d.txs["token-stakes"]) await runParts(s, "token-stakes", setup.registerRwaParts(s), d);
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
    case "issuer-allow": case "issuer-price": {
      const s = iss();
      const cur = await s.readIssuer();
      const base = cur.next ?? cur.current;
      const next: IssuerAttestation = cmd === "issuer-allow"
        ? { ...base, holders: [...base.holders.filter((h) => h.hash !== credArg(arg(0, "credential")).hash), credArg(args[0]!)] }
        : { ...base, priceNum: BigInt(arg(0, "num")), priceDen: BigInt(arg(1, "den")), valuationRef: args[2] ?? base.valuationRef, priceValidUntil: Date.now() + Number(args[3] ?? 35) * 86_400_000 };
      await runParts(s, cmd, setup.proposeAttestationParts(s, next), need());
      const after = await s.readIssuer();
      return console.log(`pending; issuer-apply after ${new Date(after.nextApply!).toISOString()}`);
    }
    case "issuer-apply": {
      const s = iss();
      const cur = await s.readIssuer();
      if (cur.nextApply && cur.nextApply > Date.now() - 60_000) await new Promise((r) => setTimeout(r, cur.nextApply! - Date.now() + 65_000));
      await runParts(s, "issuer-apply", setup.applyAttestationParts(s), need());
      return;
    }
    case "market-deploy": {
      const d = need();
      if (!d.issuer) throw new Error("Launch the issuer first");
      if (!d.market) {
        d.market = { settings: { seed: (await setup.seeds(a.operator, 1))[0]!, key: opKey.keyHash, applyDelay: Number(args[0] ?? 60_000) }, treasury: opKey.address };
        writeDeployment(d);
        console.log(`market script ${op().market.hash}; the issuer must enable it: issuer-allow script:${op().market.hash}`);
      }
      const s = op();
      const seed = d.market.settings.seed;
      if (!d.txs["market-launch"]) await runParts(s, "market-launch", setup.launchMarketParts(s, DEMO_SETTINGS(opKey.keyHash, network === "devnet")), d, (u) => !(u.txHash === seed.txHash && u.outputIndex === seed.outputIndex));
      if (!d.market.refScript) {
        const r = await runParts(s, "market-ref-script", setup.marketRefScriptParts(s), d);
        const outs = await a.provider.fetchUTxOs(r.hash);
        const ref = outs.find((u) => u.output.scriptRef);
        d.market.refScript = { txHash: r.hash, outputIndex: ref!.input.outputIndex };
        writeDeployment(d);
      }
      return;
    }
    case "market-propose": {
      const s = op();
      const cur = await s.readMarket();
      const field = arg(0, "field") as keyof MarketSettings;
      const v = arg(1, "value");
      const next = { ...(cur.next ?? cur.current), [field]: field === "liquidators" ? v.split(",") : BigInt(v) } as MarketSettings;
      await runParts(s, "market-propose", setup.proposeMarketParts(s, next), need());
      return;
    }
    case "market-apply": {
      const s = op();
      const cur = await s.readMarket();
      if (cur.nextApply && cur.nextApply > Date.now() - 60_000) await new Promise((r) => setTimeout(r, cur.nextApply! - Date.now() + 65_000));
      await runParts(s, "market-apply", setup.applyMarketParts(s), need());
      return;
    }
    case "pool-open": {
      const s = op();
      await run(s, "pool-open", s.openPool(units(arg(0, "amount")), BigInt(arg(1, "rateBps")), BigInt(arg(2, "maxDays")) * DAY_MS), need());
      return;
    }
    case "pool-set": { const s = op(); await run(s, "pool-set", s.managePool(parseRef(arg(0, "poolRef")), { amount: units(arg(1, "amount")) }), need()); return; }
    case "pool-close": { const s = op(); await run(s, "pool-close", s.closePool(parseRef(arg(0, "poolRef"))), need()); return; }
    case "borrow": {
      const s = op();
      await run(s, "borrow", s.borrow(parseRef(arg(0, "poolRef")), units(arg(1, "collateralQty")), units(arg(2, "amount")), BigInt(arg(3, "days")) * DAY_MS), need());
      return;
    }
    case "pay": { const s = op(); await run(s, "pay", s.pay(parseRef(arg(0, "loanRef")), args[1] === "all" ? (await s.listLoans()).find((l) => l.ref === args[0])!.debt : units(arg(1, "amount"))), need()); return; }
    case "add-collateral": { const s = op(); await run(s, "add-collateral", s.addCollateral(parseRef(arg(0, "loanRef")), units(arg(1, "qty"))), need()); return; }
    case "call": { const s = op(); await run(s, "call", s.call(parseRef(arg(0, "loanRef"))), need()); return; }
    case "liquidate": { const s = op(); await run(s, "liquidate", s.liquidate(parseRef(arg(0, "loanRef"))), need()); return; }
    default:
      throw new Error(`Unknown command ${cmd}. See off-chain/Justfile.`);
  }
}

main().then(() => process.exit(0), (err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

export { Stocky };
