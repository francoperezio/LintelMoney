# Stocky lending protocol

Isolated lending markets on Cardano, one per synthetic asset. The operator opens each market; outside providers deposit USDrf into the market's single shared pool and receive the market's share token; borrowers lock the synthetic (a CIP-113 token held only by holders the issuer enabled) and borrow USDrf against it, priced by an oracle feed. Loans have no due date: they accrue interest on a borrow index at the market's rate, which the operator sets, and close by repayment or by liquidation once the debt passes the liquidation threshold.

This is the statement of intent the validators in `on-chain/` are reviewed against. Validators: `on-chain/validators/market.ak`, `rwa.ak`, `mock_oracle.ak`, `test_token.ak`. Types and formulas: `on-chain/lib/stocky/`. The off-chain library repeats every formula in `off-chain/src/quote.ts`, tested on the same cases.

The design source is the redesign of 2026-12-11 (one market per synthetic, created by the operator, Morpho Blue's isolation with an Aave/Compound borrow index). What it replaced: one pool per lender with its own rate and term (the shape of FluidTokens v4), loans with a due date, a margin call with a grace period, and a price published by the issuer.

## Actors

| Actor | Who | Signs |
|---|---|---|
| Operator | Us. Opens markets, runs each market's Settings instance (rate, risk, oracle), publishes the mock oracle feed | Market launch and creation, propose and apply on the market settings, mock feed updates |
| Issuer | Issues the synthetic and decides, with KYC, who may hold it. Runs the issuer Settings instance (holders only) | Token registration and minting, propose and apply on the issuer settings |
| Provider | Anyone with USDrf | Deposit, withdraw |
| Borrower | A holder the issuer enabled, with the synthetic | Borrow, withdraw collateral |
| Payer | Anyone (normally the borrower) | Repay, add collateral |
| Liquidator | Anyone with USDrf. The collateral can only land with a holder the issuer enabled, so in practice a KYC'd buyer | Liquidate |
| Keeper | Anyone | Sync the rate, collect the reserve to the treasury |
| RealFi | Issues USDrf. Takes no part in any Stocky transaction | nothing |

## Assets

| Asset | What | On preprod and the devnet |
|---|---|---|
| USDrf | The dollar that is lent. A plain native token | Asset name `USDrf`, 6 decimals, minted by the `test_token` policy (anyone can mint). On mainnet RealFi's policy with asset name `USDr`; only the market configuration changes |
| Collateral | A synthetic asset, CIP-113, held only by enabled holders | `tXAU`, a test synthetic tracking gold, 6 decimals, issued through our `rwa` module on the CIP-113 core |
| Pool NFT | Identifies the market's one pool UTxO | Market policy, asset name `pool` |
| Share token | A provider's claim on the pool | Market policy, asset name `share`, 6 decimals (one share was worth one USDrf at creation) |
| Loan NFT | Proves a loan UTxO was created by a valid Borrow | Market policy, asset name the loan id (32 bytes) |
| Settings NFTs | Identify the issuer and market settings UTxOs | ContractsLibrary Settings, name `settings` |
| Oracle feed NFT | Identifies the price feed UTxO | Mock: `mock_oracle` policy, name `OracleFeed`. Real feed: whatever the operator names in the settings |

## The collateral token module (`rwa`)

Three withdraw-zero scripts, each with `publish` = ContractsLibrary `accept_registration`.

| Script | Parameters | Rule |
|---|---|---|
| `rwa_issuance` | `issuer: VerificationKeyHash`, `asset: ByteArray` (the synthetic's name, so one issuer gets one CIP-113 policy per synthetic) | The issuer signed. Runs on registration, registry-node updates and every mint and burn |
| `rwa_transfer` | `issuer_settings: PolicyId`, `plb: ScriptHash`, `token_policy: PolicyId` | Reads `IssuerKyc` from a reference input. Every output at the PLB that holds `token_policy` has an inline stake credential in `holders` |
| `rwa_third_party` | none | Always fails. Nobody can seize or freeze the token |

Registry node: unfracking hook unset, `global_state_cs` set to the issuer settings policy. Senders are not checked: a holder the issuer removed can still send to an enabled holder.

### Issuer settings: KYC only

One ContractsLibrary Settings instance run by the issuer. `current` is:

```aiken
pub type IssuerKyc {
  holders: List<Credential>,
}
```

The market script must be in `holders`: every loan is owned by it. The price no longer comes from the issuer.

## Price: the oracle feed

The market reads the collateral's price from a reference input that holds the feed NFT named in the market settings. Its inline datum is in **Charli3's push-oracle format** (Charli3 "Datum Standard", and `lib/oracle_datum.ak` of `Charli3-Official/oracle-integration-aiken` at `c81a331`):

```aiken
pub type OracleDatum {
  price_data: PriceData,
}

pub type PriceData {
  SharedData
  ExtendedData
  GenericData { price_map: Pairs<Int, Int> }
}
```

CBOR: `121([_ 123([_ {_ 0: price, 1: created_ms, 2: expiry_ms }])])`. Keys 0, 1 and 2 are read; any other key is ignored.

**Why Charli3's format.** It is checked with no extra machinery: one reference input identified by an NFT, one constructor, three integers. Orcfax's on-chain format needs a fact-statement pointer, a second reference input and a check of the fact-statement policy. Charli3 announced it no longer operates feeds, so the real feed for each synthetic is `[INPUT]`: Twin's own feed, an Orcfax feed (a new reader), or a Charli3-format feed run by someone else (configuration only).

**Units.** `price` is USDrf base units per collateral base unit, times `oracle_scale`. With both tokens at 6 decimals and Charli3's usual 6 decimals of precision, `oracle_scale = 1_000_000` and `price = 2_000_000_000` means 2,000 USDrf per tXAU.

**Fresh.** `price > 0`, `upper <= expiry` and `upper - created <= oracle_max_age_ms`, where `upper` is the upper bound of the validity range.

**The mock feed** (`mock_oracle.ak`, parameters `owner: VerificationKeyHash` and `seed: OutputReference`). `mint`: the seed is spent and exactly one `OracleFeed` is minted, or the owner signed and only burns. `spend`: the owner signed. The operator publishes it from a public price API (`oracle-publish` in the CLI, CoinGecko's PAX Gold price) with `expiry = created + oracle_max_age_ms`. Moving to a real feed is a market-settings change of `oracle_policy`, `oracle_name`, `oracle_scale` and `oracle_max_age_ms`, through propose and apply. No code changes.

## Market configuration and settings

A market is one `market` script. Its parameter fixes what never changes:

```aiken
pub type MarketConfig {
  seed: OutputReference,
  market_settings: PolicyId,
  plb: ScriptHash,
  collateral: (PolicyId, AssetName),
  stable: (PolicyId, AssetName),
  treasury: Address,
}
```

`seed` is spent by Create, so a market has exactly one pool, and both `seed` and `market_settings` come from one-shot seeds, so two markets never share a script hash. Only the holder of the seed (the operator) can create a market.

The market Settings instance, run by the operator, holds what can change. `current` is:

```aiken
pub type MarketSettings {
  rate_bps_year: Int,
  fee_bps: Int,
  max_ltv_bps: Int,
  liquidation_threshold_bps: Int,
  liquidation_discount_bps: Int,
  oracle_policy: PolicyId,
  oracle_name: AssetName,
  oracle_scale: Int,
  oracle_max_age_ms: Int,
}
```

| Field | Meaning | Demo value |
|---|---|---|
| `rate_bps_year` | Borrow rate, simple per year, compounded at every pool transaction | 800 (8%) |
| `fee_bps` | Share of the accrued interest that goes to the reserve | 1000 (10%) |
| `max_ltv_bps` | Borrow limit: most the debt may be against the collateral value when borrowing or withdrawing collateral | 7000 |
| `liquidation_threshold_bps` | Above it anyone may liquidate | 8000 |
| `liquidation_discount_bps` | Discount the liquidator gets on the collateral | 500 |
| `oracle_policy`, `oracle_name` | The feed NFT | the mock feed |
| `oracle_scale` | Divisor of the feed's price | 1,000,000 |
| `oracle_max_age_ms` | Oldest price accepted | 1 hour on preprod |

Real values per market: `[INPUT]`.

**Usable** only if `0 <= rate_bps_year <= 100_000`, `0 <= fee_bps <= 10_000`, `0 < max_ltv_bps < liquidation_threshold_bps <= 10_000`, `0 <= liquidation_discount_bps < 10_000`, `oracle_scale > 0`, `oracle_max_age_ms > 0`. The validator checks this every time it reads the settings. Every change waits the instance's `apply_delay`.

## State

**The pool.** One UTxO per market at `Address(Script(market), None)`, holding lovelace (fixed at creation), the pool NFT and the cash in USDrf.

```aiken
pub type PoolDatum {
  total_shares: Int,
  borrowed_norm: Int,
  index: Int,
  last_accrual: Int,
  reserve: Int,
  rate_bps_year: Int,
  fee_bps: Int,
}
```

| Field | Meaning |
|---|---|
| `total_shares` | Shares in circulation plus the seed shares, which have no token and are never withdrawn |
| `borrowed_norm` | Sum of every open loan's `debt_norm` |
| `index` | Borrow index, `RAY = 10^18` at creation, never decreasing |
| `last_accrual` | POSIX ms the index was last moved to |
| `reserve` | USDrf of the pool that belongs to the treasury: the fee on interest, minus bad debt it absorbed, minus what was collected |
| `rate_bps_year`, `fee_bps` | The settings' values as of the last transaction that read them. Accrual uses these |

`cash` is the USDrf in the pool UTxO's value, never a datum field.

**A loan.** One UTxO at `Address(Script(plb), Some(Inline(Script(market))))`: the PLB address with the market as CIP-113 owner. It holds the collateral, one loan NFT and lovelace.

```aiken
pub type LoanDatum {
  id: ByteArray,
  borrower: Address,
  owner: Credential,
  debt_norm: Int,
  collateral_qty: Int,
  lovelace: Int,
}
```

`borrower` receives a liquidation's surplus. `owner` authorizes withdrawing collateral (`is_authorized`) and owns the collateral again when the loan is repaid. `debt_norm` is the debt divided by the index; the debt now is `debt_of(debt_norm, index now)`. The loan id is `blake2b_256` of the serialized reference of the pool input the Borrow spent.

## Formulas

All integer arithmetic; `off-chain/src/quote.ts` uses the same formulas with `bigint`. `BPS = 10_000`, `YEAR_MS = 31_536_000_000`, `RAY = 10^18`. Rounding always favors the pool: debts round up, credit to a payer rounds down, shares minted and USDrf paid out round down.

| Name | Formula | Rounding |
|---|---|---|
| `accrue(pool, t)` | If `t <= last_accrual`, unchanged. Else `growth = ceil(index * rate_bps_year * (t - last_accrual) / (BPS * YEAR_MS))`, `index' = index + growth`, `interest = floor(borrowed_norm * index' / RAY) - floor(borrowed_norm * index / RAY)`, `reserve' = reserve + floor(interest * fee_bps / BPS)`, `last_accrual' = t` | index up, fee down |
| `debt_of(norm, index)` | `ceil(norm * index / RAY)` | up |
| `norm_of_borrow(amount, index)` | `ceil(amount * RAY / index)` | up |
| `norm_of_repay(amount, index)` | `floor(amount * RAY / index)` | down |
| `assets_up`, `assets_down` | `cash + ceil(borrowed_norm * index / RAY) - reserve`, and the same with `floor` | |
| `shares_for(amount)` | `floor(amount * total_shares / assets_up)` | down |
| `withdrawal_for(shares)` | `floor(shares * assets_down / total_shares)` | down |
| Borrowable | `debt * BPS * oracle_scale <= collateral_qty * price * max_ltv_bps` | |
| Liquidatable | `debt * BPS * oracle_scale > collateral_qty * price * liquidation_threshold_bps` | |
| `sale` | `floor(collateral_qty * price * (BPS - liquidation_discount_bps) / (oracle_scale * BPS))` | down |
| Liquidation split | `to_pool = min(sale, debt)`, `surplus = sale - to_pool`, `shortfall = debt - to_pool`, `reserve' = max(0, reserve - shortfall)` | |
| Share value (off-chain) | `assets_down / total_shares` | |
| Supply APY (off-chain) | `rate_bps_year * utilization * (BPS - fee_bps) / BPS`, `utilization = borrowed / (cash + borrowed)` | |

The time `t` of every accrual is the **lower** bound of the validity range, so nobody pays interest in advance; freshness of the price is checked against the **upper** bound.

### Demo values

Checked by `math.ak` and `quote.test.ts`. tXAU at 2,000 USDrf, the demo settings.

| Step | Result |
|---|---|
| The operator creates the market with a 100 USDrf seed | 100 cash, 100 seed shares, index `RAY` |
| A provider deposits 100,000 USDrf | 100,000 shares minted; 100,100 cash |
| A borrower locks 50 tXAU (value 100,000) and borrows 60,000 | `debt_norm` 60,000; under the 70,000 limit; cash 40,100 |
| One year later, at 8% | index 1.08 `RAY`, debt 64,800; interest 4,800, reserve 480; share value (40,100 + 64,800 - 480) / 100,100 = 1.043157 |
| The operator raises the rate to 12% and syncs | the first year stays at 8%; from the sync, 12% |
| The price drops to 1,600 | value 80,000, threshold 64,000 < 64,800: liquidatable |
| Liquidation at 1,600 | the liquidator pays 76,000 for the 50 tXAU; 64,800 to the pool, 11,200 to the borrower |
| Liquidation at 1,200 instead | sale 57,000 to the pool, shortfall 7,800: the reserve (480) goes to 0, providers lose the rest |

## The validator

`validator market(cfg: MarketConfig)`, one script hash for four purposes:

| Handler | Rule |
|---|---|
| `withdraw` | Every rule below. Redeemer: `Action`. Runs once per transaction, so a transaction does exactly one action |
| `spend` (the pool) | The transaction has a withdrawal of the market's credential |
| `mint` | Same |
| `publish` | `accept_registration`. No delegation: the reward account stays at zero |

```aiken
pub type Action {
  Create { pool_out_ix: Int }
  Deposit { amount: Int, pool_out_ix: Int }
  Withdraw { shares: Int, pool_out_ix: Int }
  Borrow { amount: Int, pool_out_ix: Int, loan_out_ix: Int }
  Repay { amount: Int, pool_out_ix: Int, loan_out_ix: Int }
  AddCollateral { loan_out_ix: Int }
  WithdrawCollateral { qty: Int, loan_out_ix: Int }
  Liquidate { pool_out_ix: Int, borrower_out_ix: Int }
  Sync { pool_out_ix: Int }
  Collect { amount: Int, pool_out_ix: Int, treasury_out_ix: Int }
}
```

### Rules for every action

1. A pool input is an input whose payment credential is the market. There is at most one, it holds the pool NFT, and it is present exactly in the actions that list it below.
2. A loan input is an input at the loan address. There is at most one; it holds exactly one loan NFT whose name is its datum `id`; it is present exactly in the actions that list it.
3. The mint under the market policy is exactly what the action states, and nothing when it states none.
4. The **next pool** (the output at `pool_out_ix`) is at the pool input's address, its value is the pool input's value plus the action's cash change in USDrf and nothing else, it has no reference script, and its inline datum equals the one the action computes.
5. A **loan output** is at the loan address, holds only lovelace, the collateral and its loan NFT, at least the datum's `lovelace`, has an inline `LoanDatum` whose `collateral_qty` equals the collateral it holds, and no reference script.
6. Every action that touches the pool first accrues it to `lower`: `p = accrue(pool, lower)`. The validity range is finite on both sides and at most 10 minutes wide wherever time is read.
7. Where the price is read, the settings are read and usable, and the oracle is fresh (see "Price").
8. Actions that read the settings (Create, Borrow, Liquidate, Sync) set the next pool's `rate_bps_year` and `fee_bps` to the settings'; the others keep them.

### Actions

| Action | Pool | Loan | Settings, price | Mint |
|---|---|---|---|---|
| Create | none in, one out | none | settings | `pool` +1 |
| Deposit | spent | none | none | `share` +minted |
| Withdraw | spent | none | none | `share` -shares |
| Borrow | spent | none in, one out | settings, price | loan id +1 |
| Repay | spent | spent | none | loan id -1 on the last payment |
| AddCollateral | none | spent | none | none |
| WithdrawCollateral | reference input | spent | settings, price | none |
| Liquidate | spent | spent | settings, price | loan id -1 |
| Sync | spent | none | settings | none |
| Collect | spent | none | none | none |

**Create.** `cfg.seed` is spent. The settings are read and usable. The output at `pool_out_ix` is at `Address(Script(market), None)`, holds only lovelace, the pool NFT and `cash > 0` USDrf, has no reference script, and its datum is `{ total_shares: cash, borrowed_norm: 0, index: RAY, last_accrual: lower, reserve: 0, rate_bps_year, fee_bps }` from the settings. No share token is minted: the seed's shares belong to nobody, which is the first-deposit defense.

**Deposit.** `amount > 0`. `minted = shares_for(amount)` over `p`, and `minted > 0`. The next pool has `cash + amount` and `p` with `total_shares + minted`. The shares go wherever the depositor sends them.

**Withdraw.** `shares > 0`. `paid = withdrawal_for(shares)` over `p`, `0 < paid <= cash`. The next pool has `cash - paid` and `p` with `total_shares - shares`. The burn is the authorization; the USDrf goes wherever the burner sends it.

**Borrow.** `0 < amount <= cash`. `norm = norm_of_borrow(amount, p.index)`. The output at `loan_out_ix` is a loan output with `id = id_of(pool input reference)`, `debt_norm == norm`, `collateral_qty > 0` and `lovelace` equal to its lovelace. Borrowable at `debt_of(norm, p.index)`. The next pool has `cash - amount` and `p` with `borrowed_norm + norm`, rate and fee synced. The borrower's consent is the CIP-113 spend of their collateral (they sign as its owner); KYC is the token's: `rwa_transfer` requires the market in `holders`.

**Repay.** `debt = debt_of(loan.debt_norm, p.index)`, `0 < amount <= debt`.
- `amount == debt`: the loan NFT is burned, `reduce = loan.debt_norm`, and the output at `loan_out_ix` is at `Address(Script(plb), Some(Inline(loan.owner)))` with at least `collateral_qty` of collateral, at least `lovelace`, and the loan id as inline datum.
- `amount < debt`: nothing is minted, `reduce = norm_of_repay(amount, p.index) > 0`, and the output at `loan_out_ix` is a loan output with the same datum except `debt_norm - reduce`.

The next pool has `cash + amount` and `p` with `borrowed_norm - reduce`. Repay reads no settings and no price.

**AddCollateral.** Nothing is minted. The output at `loan_out_ix` is a loan output with the same datum except `collateral_qty`, which is higher. Reads nothing else.

**WithdrawCollateral.** The loan's `owner` is authorized (`is_authorized`: a key signs, a script withdraws zero). `qty > 0`. The pool is a **reference input**, found by its NFT, and accrued to `lower` without being spent. The output at `loan_out_ix` is a loan output with the same datum except `collateral_qty - qty > 0`. Borrowable after, at `debt_of(debt_norm, p.index)`. To take all the collateral, repay.

**Liquidate.** `debt = debt_of(loan.debt_norm, p.index)`. Liquidatable at the current price. The loan NFT is burned. The output at `borrower_out_ix` goes to `loan.borrower`, carries the loan id as inline datum, at least `lovelace` and at least `surplus` USDrf, and `borrower_out_ix != pool_out_ix`. The next pool has `cash + to_pool` and `p` with `borrowed_norm - loan.debt_norm`, `reserve'` by the split, rate and fee synced. The collateral goes wherever the liquidator sends it, which the token limits to enabled holders.

**Sync.** Nothing is minted. The next pool has the same cash and `p` with rate and fee synced. Anyone may send it; the operator sends one right after applying a rate change.

**Collect.** `0 < amount <= p.reserve` and `amount <= cash`. The output at `treasury_out_ix` goes to `cfg.treasury` with at least `amount` USDrf. The next pool has `cash - amount` and `p` with `reserve - amount`. Anyone may send it: the destination is fixed.

## Transactions

| Transaction | Signed by | Spends | Reference inputs | Checked by |
|---|---|---|---|---|
| Deploy the CIP-113 core | Operator | Seed UTxOs | none | CIP-113 core |
| Launch issuer settings | Issuer | Seed | none | ContractsLibrary Settings |
| Register and mint the synthetic | Issuer | Registry node | protocol params | CIP-113 core, `rwa_issuance` |
| Enable a holder (propose, apply) | Issuer | Issuer settings | none | ContractsLibrary Settings |
| Launch the mock feed | Operator | Feed seed | none | `mock_oracle` |
| Publish a price | Operator | Feed UTxO | none | `mock_oracle` |
| Launch market settings, register the market credential | Operator | Settings seed | none | ContractsLibrary Settings |
| Create the market | Operator | Market seed, USDrf | market settings | `market` |
| Change rate or risk (propose, apply), then Sync | Operator, then anyone | Market settings, then the pool | market settings | ContractsLibrary Settings, `market` |
| Deposit, Withdraw | Provider | The pool | none | `market` |
| Borrow | Borrower | The pool, the borrower's collateral | market settings, oracle, issuer settings, protocol params, registry node | `market`, CIP-113 core, `rwa_transfer` |
| Repay | Anyone | The pool, the loan | issuer settings, protocol params, registry nodes | `market`, CIP-113 core, `rwa_transfer` |
| Add collateral | Anyone with collateral | The loan, the adder's collateral | issuer settings, protocol params, registry nodes | `market`, CIP-113 core, `rwa_transfer` |
| Withdraw collateral | Loan owner | The loan | the pool, market settings, oracle, issuer settings, protocol params, registry nodes | `market`, CIP-113 core, `rwa_transfer` |
| Liquidate | Anyone with USDrf | The pool, the loan | market settings, oracle, issuer settings, protocol params, registry nodes | `market`, CIP-113 core, `rwa_transfer` |
| Sync, Collect | Anyone | The pool | market settings (Sync) | `market` |

The issuer settings are a reference input wherever the collateral moves, because `rwa_transfer` reads the holders. Every builder adds transaction metadata label 674, `["stocky", "<action>"]`, a hint for people that no validator checks.

## Invariants

- I1. A market has one pool: the pool NFT is minted once, by the Create that spends `cfg.seed`, and every action that spends the pool sends the NFT on to the same address.
- I2. The pool's value is its creation lovelace, the pool NFT and its cash, nothing else; nobody can add or remove USDrf except through an action's exact cash change, so there are no donations to inflate the share price.
- I3. `borrowed_norm` equals the sum of `debt_norm` of the open loans.
- I4. `index` and `last_accrual` never decrease. Interest accrued at one rate stays when the rate changes.
- I5. Share tokens in circulation plus the seed shares equal `total_shares`. The seed shares have no token and can never be withdrawn.
- I6. A deposit never mints more shares than its USDrf buys, and a withdrawal never pays more than the shares are worth, both rounded against the actor.
- I7. A loan UTxO with a loan NFT exists only if a Borrow passed every rule, and the NFT is burned when the loan closes.
- I8. At creation and after every collateral withdrawal a loan is borrowable at a fresh price.
- I9. A loan is liquidated only when it is liquidatable at a fresh price, and the pool receives the whole sale up to the debt.
- I10. Collateral leaves a loan in three ways: to its owner on full repayment, to wherever its authorized owner sends it while the loan stays borrowable, or to a liquidator who paid the pool.
- I11. Repay and AddCollateral read no settings and no price.
- I12. One action per transaction, at most one pool input and one loan input, so one output cannot satisfy two loans.
- I13. A pool or loan UTxO holds only its own assets.
- I14. The collateral never sits outside the PLB, nor with a holder the issuer has not enabled (CIP-113 core and `rwa_transfer`).
- I15. The treasury receives only what is in the reserve, and the reserve absorbs bad debt before the providers do.

## Threat model and assumptions

- **The operator is trusted** for the rate, the risk numbers and the choice of oracle. Every change waits the settings' `apply_delay`, on-chain and visible. A rate change counts from the first transaction that reads the settings after it is applied (a Sync sent right after); the interval in between is billed at the old rate.
- **The oracle is trusted.** A wrong or stale price lets someone borrow too much or liquidate a healthy loan. Stale prices are refused (`oracle_max_age_ms`, the feed's expiry). The mock feed is published by the operator, so in the demo the operator is also the price source. A synthetic can lose its peg to what it tracks; the feed prices the asset, not the token.
- **A stale price blocks** Borrow, WithdrawCollateral and Liquidate. Repay and AddCollateral still work. If the feed stops for long, unhealthy loans cannot be liquidated and bad debt can grow.
- **Bad debt is shared** by every provider of the market, after the reserve. Markets are isolated: one synthetic's bad debt never touches another market.
- **Contention.** Every Deposit, Withdraw, Borrow, Repay, Liquidate, Sync and Collect spends the one pool UTxO, so two in one block collide and one retries. AddCollateral and WithdrawCollateral do not spend the pool.
- **No batcher in this version.** Each action is a pure transition of `PoolDatum` (`math.ak`), so a later `Batch` action can fold the same transitions over a list of request UTxOs; it changes the script hash, so it ships as a new market.
- **The issuer can stop movements.** Removing the market from `holders` blocks Borrow, partial Repay, AddCollateral and WithdrawCollateral, since each sends collateral to the market. A full Repay and a Liquidate still work. Removing a borrower blocks the return of their collateral; the loan then ends in a liquidation and the borrower gets the surplus in USDrf.
- **Liquidators must be enabled holders.** Anyone may liquidate, but the collateral can only land with a holder the issuer enabled. If no enabled holder has USDrf, nothing can be liquidated.
- **Nobody can seize.** `rwa_third_party` always fails.
- **The share price can only fall through bad debt.** Rounding favors the pool by at most one base unit per operation.
- **If the operator closes the market settings,** Create, Borrow, WithdrawCollateral, Liquidate and Sync stop. Deposit, Withdraw, Repay, AddCollateral and Collect still work.
- **Weekend prices.** A stock synthetic has no fresh price while its market is closed: with the age limit, Borrow and Liquidate stop until it reopens. Whether to borrow on the last close with a lower limit is `[INPUT]`.
- **Market identity** is the `market` script hash. Anyone can launch a look-alike; the frontend lists only the markets in `deployments/`.
- **The CIP-113 core on preprod is our own deployment**, its upgrade multisig the operator key.
- **Test tokens.** Anyone can mint the preprod USDrf.
- ContractsLibrary v0.2.0 is not audited. CIP-113 is not final.

## Why the loan looks the way it does: CIP-113

Read on 2026-12-10 from `cardano-foundation/cip113-programmable-tokens`, `documentation/08-INTEGRATION-GUIDES.md` and `09-DEVELOPING-MODULES.md`. The CIP is an open pull request (`cardano-foundation/CIPs#444`), so the core can change.

- **Where a programmable token lives.** Always at an address whose payment credential is the core script `programmable_logic_base` (PLB) and whose stake credential is the **owner**. A key owner authorizes by signing; a script owner by a withdraw-zero of that script in the same transaction.
- **A lending protocol is a script owner.** The market script goes in the stake slot of the loan UTxO. It needs a `withdraw` handler, a `publish` handler that accepts registration, and its stake address registered before it holds anything.
- **One withdrawal authorizes every PLB input the script owns in that transaction.**
- **Every move of the collateral is a CIP-113 transfer:** four zero withdrawals (`programmable_logic_global`, `transfer`, the token's transfer logic, the market), the protocol-params UTxO and the registry node as reference inputs, and a `BaseSpendRedeemer { params_idx, wdrl_idx }` per PLB input, with indexes computed over the finished transaction.
- **PLB output shape.** An inline stake credential, an inline datum or none, no reference script, the datum at most 1024 bytes.
- **Mixed assets.** The core `transfer` asks one proof per policy found in the PLB inputs, in ascending policy order: `TokenExists` for the collateral, `TokenDoesNotExist` with its covering node for the market policy (the loan NFT). Borrow, where the NFT is only minted, carries `[TokenExists]` alone.
- **Third-party actions do not ask the owner,** so the module's third-party logic always fails.

## Audit: what is on-chain and what is not

| Data | Where |
|---|---|
| Enabled holders, current and pending | Issuer settings UTxO |
| Rate, risk numbers and oracle, current and pending | Market settings UTxO |
| Price, time and expiry | Feed UTxO |
| Cash, shares, borrowed, index, reserve | The pool UTxO |
| Open loans: owner, normalized debt, collateral | UTxOs at the loan address |
| Every deposit, withdrawal, loan, payment and liquidation | Transactions that spent the pool or a loan, with the `market` withdrawal redeemer |
| Who the people behind the keys are (KYC), how RealFi backs USDrf, the synthetic's legal backing | Off-chain |
| Provider key, model key, mnemonics | `.env.local`, never committed |
