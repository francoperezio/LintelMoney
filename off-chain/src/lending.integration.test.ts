// End to end on a Yaci devnet: the whole protocol from an empty chain. Runs
// only when INDEXER_URL points at a devnet (devnet/Justfile `test` sets it)
// and the blueprint is bundled; otherwise it skips, so `just test` stays green.
import { MeshWallet, type YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { type Deployment, hasBundledBlueprint, type OutRef, qtyOf, Stocky, walletKey } from "./lending.js";
import { createProvider, makeWallet, resolveNetwork, waitTx } from "./node.js";
import * as setup from "./setup.js";

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("market on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error("Devnet is live but no bundled blueprint: build the on-chain component first.");
    });
  });
}

const USD = 1_000_000n;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const besides = (...rs: OutRef[]) => (u: OutRef) => !rs.some((r) => u.txHash === r.txHash && u.outputIndex === r.outputIndex);
const log = (...a: unknown[]) => console.log("  ·", ...a);

describe.skipIf(!canRun)("market on a Yaci devnet", () => {
  it("create, deposit, borrow, accrue, rate change, repay, collateral, liquidate, collect, withdraw", async () => {
    const provider = createProvider({ kind: "yaci", url: indexerUrl, adminUrl });
    const yaci = provider as YaciProvider;
    // Validity ranges start a minute in the past: wait until the chain is older than that.
    while (Number((await yaci.get("blocks/latest")).slot) < 90) await sleep(2000);
    const network = await resolveNetwork({ network: "preprod", networkId: 0, provider: { kind: "yaci", url: indexerUrl }, mnemonic: [], issuerMnemonic: null }, provider);

    const opW = await makeWallet(provider, 0, MeshWallet.brew() as string[]);
    const isW = await makeWallet(provider, 0, MeshWallet.brew() as string[]);
    const op = await walletKey(opW), is = await walletKey(isW);
    await yaci.addressTopup(op.address, "20000");
    for (let i = 0; i < 8; i++) await yaci.addressTopup(op.address, "100");
    await yaci.addressTopup(is.address, "2000");
    for (let i = 0; i < 3; i++) await yaci.addressTopup(is.address, "100");
    await sleep(3000);

    const dep: Deployment = {
      network: "devnet", networkId: 0, core: setup.coreConfig(await setup.seeds(opW, 4)), operator: op.keyHash,
      usdrf: { tag: "usdrf", name: "USDrf", decimals: 6 }, collateral: { name: "tXAU", ticker: "tXAU", decimals: 6 }, txs: {},
    };
    const S = () => new Stocky({ deployment: dep, provider, network, wallet: opW });
    const I = () => new Stocky({ deployment: dep, provider, network, wallet: isW });
    const send = async (s: Stocky, label: string, built: Promise<Awaited<ReturnType<Stocky["build"]>>>) => {
      const hash = await s.send(await built);
      await waitTx(provider, hash, undefined, 120_000);
      log(label, hash.slice(0, 12));
      return hash;
    };
    const parts = (s: Stocky, label: string, p: Promise<unknown> | unknown, canSelect?: (u: OutRef) => boolean) =>
      send(s, label, (async () => s.build(label, (await p) as never, canSelect))());

    // ---- core, then every seed reserved up front so the market hash is known before the issuer launches
    for (const [label, p] of setup.coreSteps(S(), op.keyHash)) await parts(S(), label, p(), setup.coreReserved(dep.core));
    await send(S(), "faucet-usdrf", S().mintUsdrf(1_000_000n * USD));
    const [oracleSeed, settingsSeed, poolSeed] = await setup.seeds(opW, 3);
    dep.oracle = { key: op.keyHash, seed: oracleSeed!, source: { api: "coingecko", id: "pax-gold" } };
    dep.issuer = { key: is.keyHash, settings: { seed: (await setup.seeds(isW, 1))[0]!, key: is.keyHash, applyDelay: 1000 } };
    dep.market = { seed: poolSeed!, settings: { seed: settingsSeed!, key: op.keyHash, applyDelay: 1000 }, treasury: op.address };
    const keep = besides(oracleSeed!, settingsSeed!, poolSeed!);
    const market = S().market.hash;

    // ---- issuer: KYC holders are both wallets and the market (it owns the loans)
    await parts(I(), "issuer-launch", setup.launchIssuerParts(I(), { holders: [{ kind: "key", hash: is.keyHash }, { kind: "key", hash: op.keyHash }, { kind: "script", hash: market }] }), besides(dep.issuer.settings.seed));
    await parts(I(), "token-stakes", setup.registerRwaParts(I()));
    await parts(I(), "token-register", setup.insertNodeParts(I()));
    await parts(I(), "token-mint", setup.mintCollateralParts(I(), { kind: "key", hash: op.keyHash }, 200n * USD));

    // ---- oracle at 2,000 USD, market with the demo settings, the pool seeded with 100 USDrf
    await parts(S(), "oracle-launch", setup.launchOracleParts(S(), setup.priceFrom(2000, 1_000_000n)), besides(settingsSeed!, poolSeed!));
    const settings = {
      rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationDiscountBps: 500n,
      oraclePolicy: S().w.oracle!.policy, oracleName: S().w.oracle!.unit.slice(56), oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n,
    };
    await parts(S(), "market-launch", setup.launchMarketParts(S(), settings), besides(poolSeed!));
    const ref = await parts(S(), "market-ref-script", setup.marketRefScriptParts(S()), keep);
    dep.market.refScript = { txHash: ref, outputIndex: (await provider.fetchUTxOs(ref)).find((u) => u.output.scriptRef)!.input.outputIndex };
    await parts(S(), "market-create", setup.createMarketParts(S(), 100n * USD), keep);
    let v = await S().marketView();
    expect(v.pool.cash).toBe(100n * USD);
    expect(v.pool.datum.totalShares).toBe(100n * USD);

    // ---- provider deposits 100,000 at par
    await send(S(), "deposit", S().deposit(100_000n * USD));
    const shares = (await provider.fetchAddressUTxOs(op.address)).reduce((t, u) => t + qtyOf(u, S().market.shareUnit), 0n);
    expect(shares).toBe(100_000n * USD);

    // ---- borrow 60,000 against 50 tXAU; over the limit is refused
    await expect(S().borrow(50n * USD, 70_001n * USD)).rejects.toThrow(/limit/);
    await send(S(), "borrow", S().borrow(50n * USD, 60_000n * USD));
    v = await S().marketView();
    expect(v.loans).toHaveLength(1);
    expect(v.pool.cash).toBe(40_100n * USD);

    // ---- accrual: the debt grows with time
    await sleep(5000);
    v = await S().marketView();
    expect(v.loans[0]!.debt).toBeGreaterThan(60_000n * USD);

    // ---- rate change: propose, apply, sync; the pool moves to 1000% a year
    await parts(S(), "market-propose", setup.proposeMarketParts(S(), { ...settings, rateBpsYear: 100_000n }));
    const pending = await S().readMarket();
    while (Date.now() < pending.nextApply! + 5000) await sleep(5000);
    await parts(S(), "market-apply", setup.applyMarketParts(S()));
    await send(S(), "sync", S().sync());
    v = await S().marketView();
    expect(v.pool.datum.rateBpsYear).toBe(100_000n);
    expect(v.pool.datum.reserve).toBeGreaterThan(0n);

    // ---- repay a part, then all of it: the collateral comes back
    const loan1 = v.loans[0]!.utxo.input;
    await send(S(), "repay", S().repay(loan1, 10_000n * USD));
    v = await S().marketView();
    const loan1b = v.loans[0]!.utxo.input;
    await send(S(), "repay-all", S().repay(loan1b, "all"));
    v = await S().marketView();
    expect(v.loans).toHaveLength(0);
    expect(v.pool.datum.borrowedNorm).toBe(0n);
    expect((await S().collateralOf({ kind: "key", hash: op.keyHash })).qty).toBe(200n * USD);

    // ---- a second loan: add collateral, take some back
    await send(S(), "borrow-2", S().borrow(50n * USD, 60_000n * USD));
    let loan = (await S().marketView()).loans[0]!;
    await send(S(), "add-collateral", S().addCollateral(loan.utxo.input, 10n * USD));
    loan = (await S().marketView()).loans[0]!;
    expect(loan.datum.collateralQty).toBe(60n * USD);
    await send(S(), "withdraw-collateral", S().withdrawCollateral(loan.utxo.input, 5n * USD));
    loan = (await S().marketView()).loans[0]!;
    expect(loan.datum.collateralQty).toBe(55n * USD);
    await expect(I().liquidate(loan.utxo.input)).rejects.toThrow(/threshold/);

    // ---- the price drops to 1,300: the issuer (an enabled holder) liquidates
    await parts(S(), "oracle-publish", setup.publishPriceParts(S(), setup.priceFrom(1300, 1_000_000n)));
    loan = (await S().marketView()).loans[0]!;
    expect(loan.liquidatable).toBe(true);
    await send(I(), "faucet-usdrf-liquidator", I().mintUsdrf(100_000n * USD));
    await send(I(), "liquidate", I().liquidate(loan.utxo.input));
    v = await S().marketView();
    expect(v.loans).toHaveLength(0);
    expect((await I().collateralOf({ kind: "key", hash: is.keyHash })).qty).toBe(55n * USD);

    // ---- the treasury collects the reserve; the provider withdraws more than it deposited
    const reserve = v.pool.accrued.reserve;
    expect(reserve).toBeGreaterThan(0n);
    await send(S(), "collect", S().collect());
    v = await S().marketView();
    expect(v.pool.datum.reserve).toBeLessThan(reserve);
    const before = (await provider.fetchAddressUTxOs(op.address)).reduce((t, u) => t + qtyOf(u, S().w.usdrf.unit), 0n);
    await send(S(), "withdraw", S().withdraw(shares));
    const after = (await provider.fetchAddressUTxOs(op.address)).reduce((t, u) => t + qtyOf(u, S().w.usdrf.unit), 0n);
    expect(after - before).toBeGreaterThan(100_000n * USD);
    v = await S().marketView();
    expect(v.pool.datum.totalShares).toBe(100n * USD); // the seed stays
    log("provider earned", Number(after - before - 100_000n * USD) / 1e6, "USDrf; share value", Number(v.shareValue) / 1e6);
  }, 1_200_000);
});
