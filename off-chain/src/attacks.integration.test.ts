// Attacks on a Yaci devnet: each is an honest builder's transaction with one thing changed, built
// without local evaluation so the node's own script run decides, and each has an honest control
// built the same way that the node accepts. Gated like lending.integration.test.ts.
import { MeshWallet, TxBuilder, type YaciProvider } from "@meshsdk/core";
import { deserializeTx } from "@meshsdk/core-cst";
import { describe, expect, it } from "vitest";

import { type BuiltTx, type Deployment, hasBundledBlueprint, type OutRef, Stocky, walletKey } from "./lending.js";
import { createProvider, makeWallet, resolveNetwork, waitTx } from "./node.js";
import * as setup from "./setup.js";

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

const USD = 1_000_000n;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const besides = (...rs: OutRef[]) => (u: OutRef) => !rs.some((r) => u.txHash === r.txHash && u.outputIndex === r.outputIndex);
const log = (...a: unknown[]) => console.log("  ·", ...a);
const TAGS = ["SPEND", "MINT", "CERT", "REWARD", "VOTE", "PROPOSE"] as const;
/** What the node says when a script fails: the attack must die there, not anywhere earlier. */
const SCRIPT_FAILURE = /PlutusFailure|ScriptFailure|ValidationTagMismatch|FailedUnexpectedly|script|validat/i;

describe.skipIf(!canRun)("attacks rejected by the node (Yaci devnet)", () => {
  it("rejects each attack and accepts its honest control", async () => {
    const provider = createProvider({ kind: "yaci", url: indexerUrl, adminUrl });
    const yaci = provider as YaciProvider;
    while (Number((await yaci.get("blocks/latest")).slot) < 90) await sleep(2000);
    const network = await resolveNetwork({ network: "preprod", networkId: 0, provider: { kind: "yaci", url: indexerUrl }, mnemonic: [], issuerMnemonic: null }, provider);

    // No local evaluation: every redeemer gets an even share of the transaction's maximum budget.
    const params = await provider.fetchProtocolParameters();
    const blind = {
      async evaluateTx(tx: string) {
        const rs = deserializeTx(tx).witnessSet().redeemers()?.values() ?? [];
        const n = Math.max(rs.length, 1);
        const budget = { mem: Math.floor((Number(params.maxTxExMem) * 0.9) / n), steps: Math.floor((Number(params.maxTxExSteps) * 0.9) / n) };
        return rs.map((r) => ({ tag: TAGS[r.tag()]!, index: Number(r.index()), budget }));
      },
    };
    const unchecked = (s: Stocky) => {
      (s as unknown as { builder: TxBuilder }).builder = new TxBuilder({ network, provider, evaluator: blind } as never);
      return s;
    };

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
    const send = async (s: Stocky, label: string, built: BuiltTx | Promise<BuiltTx>) => {
      const hash = await s.send(await built);
      await waitTx(provider, hash, undefined, 120_000);
      log(label, hash.slice(0, 12));
      return hash;
    };
    const parts = (s: Stocky, label: string, p: Promise<unknown> | unknown, canSelect?: (u: OutRef) => boolean) =>
      send(s, label, (async () => s.build(label, (await p) as never, canSelect))());

    /** The node refuses the transaction for a script failure, and `state` reads the same before and after. */
    const rows: [string, string, string][] = [];
    const rejects = async (threat: string, what: string, s: Stocky, built: Promise<BuiltTx>, state: () => Promise<unknown>) => {
      const before = await state();
      const b = await built;
      const reason = await s.send(b).then(() => "accepted", (e: unknown) => (e instanceof Error ? e.message : String(e)));
      expect(reason, `${threat}: ${what}`).not.toBe("accepted");
      expect(reason).toMatch(SCRIPT_FAILURE);
      expect(await state()).toEqual(before);
      rows.push([threat, what, "rejected"]);
      log("rejected:", what);
    };
    const accepts = async (what: string, s: Stocky, built: Promise<BuiltTx>) => {
      await send(s, `control ${what}`, built);
      rows.push(["control", what, "accepted"]);
    };

    // ---- the protocol from an empty chain, as lending.integration.test.ts
    for (const [label, p] of setup.coreSteps(S(), op.keyHash)) await parts(S(), label, p(), setup.coreReserved(dep.core));
    await send(S(), "faucet-usdrf", S().mintUsdrf(1_000_000n * USD));
    const [oracleSeed, settingsSeed, poolSeed] = await setup.seeds(opW, 3);
    dep.oracle = { key: op.keyHash, seed: oracleSeed! };
    dep.issuer = { key: is.keyHash, settings: { seed: (await setup.seeds(isW, 1))[0]!, key: is.keyHash, applyDelay: 1000 } };
    dep.market = { seed: poolSeed!, settings: { seed: settingsSeed!, key: op.keyHash, applyDelay: 1000 }, treasury: op.address };
    const keep = besides(oracleSeed!, settingsSeed!, poolSeed!);
    const opCred = { kind: "key" as const, hash: op.keyHash }, isCred = { kind: "key" as const, hash: is.keyHash };
    await parts(I(), "issuer-launch", setup.launchIssuerParts(I(), { holders: [isCred, opCred, { kind: "script", hash: S().market.hash }] }), besides(dep.issuer.settings.seed));
    await parts(I(), "token-stakes", setup.registerRwaParts(I()));
    await parts(I(), "token-register", setup.insertNodeParts(I()));
    await parts(I(), "token-mint", setup.mintCollateralParts(I(), opCred, 200n * USD));
    await parts(S(), "oracle-launch", setup.launchOracleParts(S(), setup.priceFrom(2000, 1_000_000n)), besides(settingsSeed!, poolSeed!));
    const settings = {
      rateBpsYear: 800n, feeBps: 1000n, maxLtvBps: 7000n, liquidationThresholdBps: 8000n, liquidationBonusBps: 500n, liquidationFeeBps: 100n,
      oraclePolicy: S().w.oracle!.policy, oracleName: S().w.oracle!.unit.slice(56), oracleScale: 1_000_000n, oracleMaxAgeMs: 3_600_000n, graceMs: 604_800_000n,
    };
    await parts(S(), "market-launch", setup.launchMarketParts(S(), settings), besides(poolSeed!));
    const ref = await parts(S(), "market-ref-script", setup.marketRefScriptParts(S()), keep);
    dep.market.refScript = { txHash: ref, outputIndex: (await provider.fetchUTxOs(ref)).find((u) => u.output.scriptRef)!.input.outputIndex };
    await parts(S(), "market-create", setup.createMarketParts(S(), 100n * USD), keep);
    await send(S(), "deposit", S().deposit(100_000n * USD));

    const pool = async () => (await S().readPool()).utxo.input;
    const lineAt = async (id: string) => (await S().lines()).find((l) => l.datum.id === id)!;
    const opened = async (label: string, collateral: bigint, termMs?: bigint) => {
      const hash = await send(S(), label, S().openLine({ collateralQty: collateral * USD, creditLimit: 15_000n * USD, cards: [{ holder: opCred, limit: 20_000n * USD }], termMs }));
      return (await S().lines()).find((l) => l.ref.startsWith(`${hash}#`))!.datum.id;
    };

    // ---- 1. Withdraw that burns one share fewer than it is paid for
    await rejects("pool", "Withdraw that burns one share fewer than the USDrf it takes", S(), (async () => {
      const s = unchecked(S()) as unknown as { mintMarket: (a: Record<string, bigint>) => unknown } & Stocky;
      const mint = s.mintMarket.bind(s);
      s.mintMarket = (a) => mint(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v < 0n ? v + 1n : v])));
      return s.withdraw(100n * USD);
    })(), pool);
    await accepts("Withdraw that burns every share it is paid for", S(), unchecked(S()).withdraw(100n * USD));

    // ---- 2. A spend within the due date (past it, Spend fails on chain: Aiken test spend_after_the_due_date)
    const main = await opened("line-open", 10n);
    await accepts("Spend within the due date", S(), unchecked(S()).spend((await lineAt(main)).utxo.input, 0, 10_000n * USD));

    // ---- 3. ManageLine that pushes the due date a year out
    const year = 365n * 86_400_000n;
    await rejects("due", "ManageLine that moves the due date a year later", S(),
      unchecked(S()).manageLine((await lineAt(main)).utxo.input, { due: (await lineAt(main)).datum.due + year } as never), async () => (await lineAt(main)).ref);
    await accepts("ManageLine that lowers the credit limit", S(), unchecked(S()).manageLine((await lineAt(main)).utxo.input, { creditLimit: 14_000n * USD }));

    // ---- 4. Close of a line that still owes (the builder is told the debt is zero)
    await rejects("collateral", "Close a line that still owes, taking its collateral home", S(), (async () => {
      const s = unchecked(S()) as unknown as { lineWithVaults: (r: OutRef) => Promise<{ l: { datum: { debtNorm: bigint } } }> } & Stocky;
      const read = s.lineWithVaults.bind(s);
      s.lineWithVaults = async (r) => { const x = await read(r); return { ...x, l: { ...x.l, datum: { ...x.l.datum, debtNorm: 0n } } }; };
      return s.closeLine((await lineAt(main)).utxo.input);
    })(), async () => (await lineAt(main)).ref);

    /** A Stocky whose client-side checks see `factor` times the published price; the chain sees the real one. */
    const seeing = (s: Stocky, num: bigint, den: bigint) => {
      const x = unchecked(s) as unknown as { priced: (u: number) => Promise<{ price: bigint }> } & Stocky;
      const priced = x.priced.bind(x);
      x.priced = async (u) => { const r = await priced(u); return { ...r, price: (r.price * num) / den }; };
      return x as Stocky;
    };

    // ---- 4b. Take collateral out until the line can no longer carry its debt (the builder is told the price doubled)
    await rejects("collateral", "Withdraw collateral leaving the line over its maximum LTV", S(),
      seeing(S(), 2n, 1n).withdrawCollateral((await lineAt(main)).utxo.input, 4n * USD), async () => (await lineAt(main)).ref);

    // ---- 4c. Spend past the maximum LTV (the builder is told the price doubled)
    const thin = await opened("line-open-thin", 10n);
    await rejects("ltv", "Spend that takes the line over its maximum LTV", S(),
      seeing(S(), 2n, 1n).spend((await lineAt(thin)).utxo.input, 0, 14_500n * USD), async () => (await lineAt(thin)).ref);

    await send(I(), "faucet-usdrf-issuer", I().mintUsdrf(200_000n * USD));
    // ---- 5. Buyback of a healthy line before its due date (the builder is told the price halved)
    await rejects("buyback", "Issuer buys back a healthy line that is not in default", I(), (async () => {
      const s = unchecked(I()) as unknown as { priced: (u: number) => Promise<{ price: bigint }> } & Stocky;
      const priced = s.priced.bind(s);
      s.priced = async (u) => { const r = await priced(u); return { ...r, price: r.price / 2n }; };
      return s.liquidate((await lineAt(main)).utxo.input);
    })(), async () => (await lineAt(main)).ref);

    // ---- 6. Liquidation by anyone but the issuer, once the line is underwater
    await parts(S(), "oracle-publish", setup.publishPriceParts(S(), setup.priceFrom(1200, 1_000_000n)));
    expect((await S().marketView()).lines.find((l) => l.datum.id === main)!.liquidatable).toBe(true);
    await rejects("buyback", "Operator liquidates an underwater line instead of the issuer", S(), (async () => {
      const s = unchecked(S());
      (s.market as { buyer: string }).buyer = op.keyHash;
      return s.liquidate((await lineAt(main)).utxo.input);
    })(), async () => (await lineAt(main)).ref);
    (S().market as { buyer: string }).buyer = is.keyHash; // in case the derived market is shared between instances

    // ---- 6b. Buyback that pays the pool one USDrf short of the debt plus Lintel's fee
    await rejects("buyback", "Issuer buys back paying the pool one USDrf short", I(), (async () => {
      const s = unchecked(I()) as unknown as { poolParts: (p: unknown, d: bigint, x: unknown) => unknown } & Stocky;
      const parts = s.poolParts.bind(s);
      s.poolParts = (p, d, x) => parts(p, d > 0n ? d - USD : d, x);
      return s.liquidate((await lineAt(main)).utxo.input);
    })(), async () => (await lineAt(main)).ref);

    // ---- 6c. Buyback priced 10% under the feed, so the issuer takes more collateral than debt + discount + fee
    await rejects("buyback", "Issuer buys back at a price 10% under the feed to take more collateral", I(),
      (async () => seeing(I(), 9n, 10n).liquidate((await lineAt(main)).utxo.input))(), async () => (await lineAt(main)).ref);
    await accepts("Issuer buys back the underwater line", I(), unchecked(I()).liquidate((await lineAt(main)).utxo.input));

    // ---- 7. lXAU sent to a key the issuer never enabled (CIP-113 transfer rules)
    const stranger = { kind: "key" as const, hash: "be".repeat(28) };
    const held = async () => (await S().collateralOf(opCred)).qty;
    await rejects("kyc", "Transfer lXAU to a key the issuer has not enabled", S(), unchecked(S()).transferCollateral(stranger, 1n * USD), held);
    await accepts("Transfer lXAU to an enabled holder", S(), unchecked(S()).transferCollateral(isCred, 1n * USD));

    console.log(["| Threat | Attack | Result |", "|---|---|---|", ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n"));
  }, 1_200_000);
});
