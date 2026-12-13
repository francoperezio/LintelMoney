// End to end on a Yaci devnet: the whole protocol from an empty chain. Runs
// only when INDEXER_URL points at a devnet (devnet/Justfile `test` sets it)
// and the blueprint is bundled; otherwise it skips, so `just test` stays green.
import { MeshWallet, type YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { assetParam, type Deployment, hasBundledBlueprint, type OutRef, qtyOf, Stocky, walletKey } from "./lending.js";
import { createProvider, makeWallet, report, resolveNetwork, waitTx } from "./node.js";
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
  it("create, deposit, open a line with two cards, spend, accrue, rate change, freeze, repay, collateral, close, liquidate, collect, withdraw", async () => {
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
      usdrf: { tag: "usdrf", name: "USDrf", decimals: 6 }, collateral: { name: "lXAU", ticker: "lXAU", decimals: 6 }, txs: {},
    };
    const S = () => new Stocky({ deployment: dep, provider, network, wallet: opW });
    const I = () => new Stocky({ deployment: dep, provider, network, wallet: isW });
    const send = async (s: Stocky, label: string, built: Promise<Awaited<ReturnType<Stocky["build"]>>>) => {
      const b = await built;
      const r = report(b);
      const hash = await s.send(b);
      await waitTx(provider, hash, undefined, 120_000);
      log(label, hash.slice(0, 12), r.rows.length ? `mem ${r.mem} steps ${r.steps} size ${r.size}` : "");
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

    // ---- issuer: KYC holders are both wallets and the market (it owns the vaults)
    await parts(I(), "issuer-launch", setup.launchIssuerParts(I(), { holders: [{ kind: "key", hash: is.keyHash }, { kind: "key", hash: op.keyHash }, { kind: "script", hash: market }] }), besides(dep.issuer.settings.seed));
    await parts(I(), "token-stakes", setup.registerRwaParts(I()));
    await parts(I(), "token-register", setup.insertNodeParts(I()));
    await parts(I(), "token-mint", setup.mintCollateralParts(I(), { kind: "key", hash: op.keyHash }, 200n * USD));

    // ---- a second asset of the issuer from chain alone: create it, enable a new holder, mint, transfer, list
    const ag = I().issuer.asset(assetParam("tAG", 2));
    await parts(I(), "asset-stakes", setup.registerRwaParts(I(), [I().issuer.thirdParty.hash], ag));
    await parts(I(), "asset-register", setup.insertNodeParts(I(), ag));
    const fresh = { kind: "key" as const, hash: "ad".repeat(28) };
    await parts(I(), "issuer-allow-new", setup.proposeKycParts(I(), { holders: [...(await I().readIssuer()).current.holders, fresh] }));
    while (Date.now() < (await I().readIssuer()).nextApply! + 5000) await sleep(5000);
    await parts(I(), "issuer-apply-new", setup.applyKycParts(I()));
    await parts(I(), "asset-mint", setup.mintCollateralParts(I(), { kind: "key", hash: is.keyHash }, 500n, ag));
    await send(I(), "asset-transfer", I().transferCollateral(fresh, 120n, ag));
    const listed = await S().assets();
    expect(listed.map((x) => [x.ticker, x.decimals])).toEqual([["lXAU", 6], ["tAG", 2]]);
    expect(await S().heldBy(fresh)).toEqual({ [ag.unit]: 120n });
    expect((await I().collateralOf({ kind: "key", hash: is.keyHash }, ag.unit)).qty).toBe(380n);
    log("tAG supply as the indexer reports it", await S().supplyOf(listed[1]!));

    // ---- oracle at 2,000 USD, market with the demo settings, the pool seeded with 100 USDrf
    await parts(S(), "oracle-launch", setup.launchOracleParts(S(), setup.priceFrom(2000, 1_000_000n)), besides(settingsSeed!, poolSeed!));
    const settings = {
      rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationBonusBps: 500n, liquidationFeeBps: 100n,
      oraclePolicy: S().w.oracle!.policy, oracleName: S().w.oracle!.unit.slice(56), oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n, graceMs: 604_800_000n,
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

    // ---- a line on 50 lXAU with two cards: the operator's (500) and the issuer's (200)
    const opCred = { kind: "key" as const, hash: op.keyHash }, isCred = { kind: "key" as const, hash: is.keyHash };
    await send(S(), "line-open", S().openLine({ collateralQty: 50n * USD, creditLimit: 60_000n * USD, cards: [{ holder: opCred, limit: 500n * USD }, { holder: isCred, limit: 200n * USD }] }));
    const [line] = await S().linesOwnedBy(op.keyHash);
    expect(line!.datum.collateralQty).toBe(50n * USD);
    const id = line!.datum.id;
    const at = async () => (await S().lines()).find((l) => l.datum.id === id)!.utxo.input;
    expect(await S().cardsHeldBy(is.keyHash)).toHaveLength(1);

    // ---- each card spends; the issuer's card is refused over its limit
    await send(S(), "spend-op", S().spend(await at(), 0, 35n * USD));
    await send(I(), "spend-issuer", I().spend(await at(), 1, 190n * USD));
    await expect(I().spend(await at(), 1, 20n * USD)).rejects.toThrow(/limit/);
    // a wallet that is not the card's holder: refused off-chain (the validator's case is spend_signed_by_another_card_holder)
    await expect(I().spend(await at(), 0, 1n * USD)).rejects.toThrow(/does not hold/);
    v = await S().marketView();
    expect(v.lines[0]!.debt).toBeGreaterThanOrEqual(225n * USD);
    expect(v.pool.cash).toBe(100_100n * USD - 225n * USD);

    // ---- accrual: the debt grows with time
    await sleep(5000);
    v = await S().marketView();
    expect(v.lines[0]!.debt).toBeGreaterThan(225n * USD);

    // ---- rate change: propose, apply, sync; the pool moves to 1000% a year
    await parts(S(), "market-propose", setup.proposeMarketParts(S(), { ...settings, rateBpsYear: 100_000n }));
    const pending = await S().readMarket();
    while (Date.now() < pending.nextApply! + 5000) await sleep(5000);
    await parts(S(), "market-apply", setup.applyMarketParts(S()));
    await send(S(), "sync", S().sync());
    v = await S().marketView();
    expect(v.pool.datum.rateBpsYear).toBe(100_000n);
    expect(v.pool.datum.reserve).toBeGreaterThan(0n);

    // ---- the owner freezes the issuer's card
    const d = (await S().lines())[0]!.datum;
    await send(S(), "line-manage", S().manageLine(await at(), { cards: d.cards.map((c, i) => (i === 1 ? { ...c, frozen: true } : c)) }));
    await expect(I().spend(await at(), 1, 1n * USD)).rejects.toThrow(/frozen/);

    // ---- repay a part, then all of it: the line stays open with no debt
    await send(S(), "repay", S().repay(await at(), 100n * USD));
    await send(S(), "repay-all", S().repay(await at(), "all"));
    v = await S().marketView();
    expect(v.lines).toHaveLength(1);
    expect(v.lines[0]!.datum.debtNorm).toBe(0n);
    expect(v.pool.datum.borrowedNorm).toBe(0n);

    // ---- collateral: add 10, take 5 back, then close: all of it comes home
    await send(S(), "collateral-add", S().addCollateral(await at(), 10n * USD));
    await send(S(), "collateral-take", S().withdrawCollateral(await at(), 5n * USD));
    expect((await S().lines())[0]!.datum.collateralQty).toBe(55n * USD);
    await send(S(), "line-close", S().closeLine(await at()));
    expect(await S().lines()).toHaveLength(0);
    expect((await S().collateralOf(opCred)).qty).toBe(200n * USD);

    // ---- Send money (frontend/lib/send.ts), each drawing exactly the amount sent to another address:
    // lock an asset (open a line sized to the amount with one allowance for the owner, then spend),
    // and an owned line without the owner's allowance (add it with ManageLine, then spend). Step 2 finds the line by step 1's hash.
    const usdOf = async (addr: string) => (await provider.fetchAddressUTxOs(addr)).reduce((t, u) => t + qtyOf(u, S().w.usdrf.unit), 0n);
    const byTx = async (hash: string) => (await S().lines()).find((l) => l.ref.startsWith(`${hash}#`))!;
    const sent = 100n * USD, got = await usdOf(is.address);
    const locked = await send(S(), "send-lock-open", S().openLine({ collateralQty: 1n * USD, creditLimit: sent + 1n * USD, cards: [{ holder: opCred, limit: sent + 1n * USD }] }));
    const drawn = await send(S(), "send-lock-spend", S().spend((await byTx(locked)).utxo.input, 0, sent, is.address));
    expect((await byTx(drawn)).datum.debtNorm).toBeGreaterThan(0n);
    const family = await byTx(await send(S(), "send-own-open", S().openLine({ collateralQty: 1n * USD, creditLimit: 500n * USD, cards: [{ holder: isCred, limit: 50n * USD }] })));
    await expect(S().spend(family.utxo.input, 0, sent, is.address)).rejects.toThrow(/does not hold/);
    const added = await send(S(), "send-own-add-me", S().manageLine(family.utxo.input, { cards: [...family.datum.cards, { holder: opCred, limit: 500n * USD, spent: 0n, periodStart: 0n, frozen: false }] }));
    await send(S(), "send-own-spend", S().spend((await byTx(added)).utxo.input, 1, sent, is.address));
    expect((await usdOf(is.address)) - got).toBe(2n * sent);
    for (const l of await S().linesOwnedBy(op.keyHash)) await send(S(), "send-close", S().closeLine((await byTx(await send(S(), "send-repay", S().repay(l.utxo.input, "all")))).utxo.input));
    expect(await S().lines()).toHaveLength(0);

    // ---- a second line drawn to 60,000; the price drops to 1,300 and the issuer (an enabled holder) liquidates
    // credit limit above the draw: with an index above 1 the debt rounds up past the amount drawn
    await send(S(), "line-open-2", S().openLine({ collateralQty: 50n * USD, creditLimit: 61_000n * USD, cards: [{ holder: opCred, limit: 60_000n * USD }] }));
    const second = (await S().lines())[0]!;
    await send(S(), "spend-2", S().spend(second.utxo.input, 0, 60_000n * USD));
    await expect(I().liquidate((await S().lines())[0]!.utxo.input)).rejects.toThrow(/threshold/);
    await parts(S(), "oracle-publish", setup.publishPriceParts(S(), setup.priceFrom(1300, 1_000_000n)));
    const doomed = (await S().marketView()).lines[0]!;
    expect(doomed.liquidatable).toBe(true);
    await send(I(), "faucet-usdrf-liquidator", I().mintUsdrf(100_000n * USD));
    await send(I(), "liquidate", I().liquidate(doomed.utxo.input));
    v = await S().marketView();
    expect(v.lines).toHaveLength(0);
    expect((await I().collateralOf(isCred)).qty).toBe(50n * USD);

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
