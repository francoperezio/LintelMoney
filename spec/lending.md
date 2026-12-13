# Stocky lending protocol

Isolated lending markets on Cardano, one per collateral token. The operator opens each market; providers deposit USDrf into the market's single shared pool and receive the market's share token. An owner locks the collateral (a CIP-113 token held only by holders its issuer enabled) in a **vault** and opens a **credit line** on it, with a list of cards: each card names a holder and a limit per period. A card holder draws USDrf from the pool with **Spend**; the line's debt grows only by what was spent and accrues interest on a borrow index at the market's rate. Each line has a due date, set at opening: the debt must be zero by then. Past the liquidation threshold, or past the due date plus a grace period with debt left, the issuer buys the collateral back: it pays the debt and Lintel's fee and takes collateral worth the debt plus its buyback discount and the fee; the owner keeps the rest.

The product calls each card an **allowance** (a monthly spending limit the owner gives a family member). This document names the datum fields as the code does (`cards`, `Card`). The product narrative, the demo story, the open decisions and the measured execution units are in [`card.md`](card.md).

This is the statement of intent the validators are reviewed against. Validators: `on-chain/validators/market.ak`, `rwa.ak`, `mock_oracle.ak`, `test_token.ak`. Types and formulas: `on-chain/lib/stocky/types.ak`, `math.ak`. The off-chain library repeats every formula in `off-chain/src/quote.ts`, tested on the same cases in `quote.test.ts`.

## Actors

| Actor | Who | Signs |
|---|---|---|
| Operator | Us. Opens markets, runs each market's Settings instance (rate, risk, oracle), publishes the mock oracle feed | Market launch and creation, propose and apply on the market settings, mock feed updates |
| Issuer | Issues the collateral token and decides, with KYC, who may hold it. Runs the issuer Settings instance (holders only) | Token registration and minting, propose and apply on the issuer settings |
| Provider | Anyone with USDrf | Deposit, Withdraw |
| Line owner | A holder the issuer enabled, with the collateral | OpenLine, ManageLine, WithdrawCollateral, CloseLine |
| Card holder | Any key or script the owner names on a card. Never touches the collateral, so needs no KYC | Spend |
| Payer | Anyone (normally the owner) | Repay, AddCollateral |
| Buyer | The issuer, named in the market's config: the only one who may liquidate. Needs USDrf and must be an enabled holder | Liquidate |
| Keeper | Anyone | Sync the rate, collect the reserve to the treasury |
| RealFi | Issues USDrf. Takes no part in any Stocky transaction | nothing |

## Assets

| Asset | What | On preprod and the devnet |
|---|---|---|
| USDrf | The dollar that is lent. A plain native token | Asset name `USDrf`, 6 decimals, minted by the `test_token` policy (anyone can mint). On mainnet RealFi's policy with asset name `USDr`; only the market configuration changes |
| Collateral | A CIP-113 token held only by enabled holders | `lXAU`, a test token tracking gold, 6 decimals, issued through our `rwa` module on the CIP-113 core |
| Pool NFT | Identifies the market's one pool UTxO | Market policy, asset name `pool` |
| Share token | A provider's claim on the pool | Market policy, asset name `share`, 6 decimals |
| Line NFT | Proves a line UTxO was created by a valid OpenLine | Market policy, asset name the line id (32 bytes) |
| Settings NFTs | Identify the issuer and market settings UTxOs | ContractsLibrary Settings, name `settings` |
| Oracle feed NFT | Identifies the price feed UTxO | Mock: `mock_oracle` policy, name `OracleFeed`. Real feed: whatever the operator names in the settings |

The vault carries no NFT: its authenticity comes from the rules below (its address and its datum, the id of a line spent with it).

## The collateral token module (`rwa`)

Three withdraw-zero scripts, each with `publish` = ContractsLibrary `accept_registration`.

| Script | Parameters | Rule |
|---|---|---|
| `rwa_issuance` | `issuer: VerificationKeyHash`, `asset: ByteArray` (one CIP-113 policy per asset for one issuer; see *Assets of the issuer*) | The issuer signed. Runs on registration, registry-node updates and every mint and burn |
| `rwa_transfer` | `issuer_settings: PolicyId`, `plb: ScriptHash`, `token_policy: PolicyId` | Reads `IssuerKyc` from a reference input. Every output at the PLB that holds `token_policy` has an inline stake credential in `holders` |
| `rwa_third_party` | none | Always fails. Nobody can seize or freeze the token |

The issuer settings' `current` is `IssuerKyc { holders: List<Credential> }`. The market script must be in `holders`: every vault is owned by it. Senders are not checked: a holder the issuer removed can still send to an enabled holder.

### Assets of the issuer

One issuer issues any number of assets with these three scripts, all on the one `IssuerKyc` list: every asset's `rwa_transfer` reads the same issuer settings. No validator changes for this; the off-chain library derives and finds them.

- **Parameter.** The deployment's collateral (`lXAU`) has `asset` = its asset name. Every asset created later has `asset` = one byte of decimals, then the asset name (`assetParam` in `lending.ts`; ticker 1 to 31 printable ASCII bytes, decimals 0 to 18). Decimals and name are bound into the policy hash.
- **Create.** Two issuer-signed transactions: register the new `rwa_issuance` and `rwa_transfer` stake credentials (`rwa_third_party` has no parameters and is already registered), then insert the asset's registry node (`globalStateCs` = the issuer settings policy) and, in the same transaction, a **catalog record**: an output at the core's always-fail script staked to the issuer settings policy (`issuer.catalog`), inline datum = the `asset` parameter. Nothing can spend it.
- **Discovery.** `Stocky.assets()` reads the catalog address, derives each record's policy from (issuer key, record) and keeps it only if the registry has a node with that key. Only the issuer can register a policy of its `rwa_issuance`, so a record posted by anyone else derives to an unregistered policy and is dropped; a record cannot lie about decimals, since they are part of the derivation. The collateral comes from the deployment file and is always listed first.
- **Supply** is read from the provider's per-policy asset list (Blockfrost `assets/policy`); when the provider has none, it shows as unknown.
- **Mint and transfer** are the collateral's builders with the asset as an argument: `mintCollateralParts(s, owner, qty, asset)` and `transferCollateral(to, qty, asset)`, which runs that asset's `rwa_transfer`. An asset backs lines only in its own market (see *Markets of a deployment*).

## Price: the oracle feed

The market reads the collateral's price from a reference input that holds the feed NFT named in the market settings. Its inline datum is in Charli3's push-oracle format (`lib/oracle_datum.ak` of `Charli3-Official/oracle-integration-aiken` at `c81a331`): `OracleDatum { price_data: GenericData { price_map } }`, CBOR `121([_ 123([_ {_ 0: price, 1: created_ms, 2: expiry_ms }])])`. Keys 0, 1 and 2 are read; any other key is ignored.

- **Units.** `price` is USDrf base units per collateral base unit, times `oracle_scale`. With both tokens at 6 decimals and `oracle_scale = 1_000_000`, `price = 2_000_000_000` is 2,000 USDrf per lXAU.
- **Fresh.** `price > 0`, `upper <= expiry` and `upper - created <= oracle_max_age_ms`, where `upper` is the upper bound of the validity range.
- **The mock feed** (`mock_oracle`, parameters `owner: VerificationKeyHash`, `seed: OutputReference`). `mint`: the seed is spent and exactly one `OracleFeed` is minted, or the owner signed and only burns. `spend`: the owner signed. The operator publishes it from CoinGecko's PAX Gold price (`oracle-publish` in the CLI). Moving to a real feed is a market-settings change of `oracle_policy`, `oracle_name`, `oracle_scale` and `oracle_max_age_ms`. The real feed is `[INPUT]`.

## Market configuration and settings

A market is one `market` script, parameterized by what never changes:

```aiken
pub type MarketConfig {
  seed: OutputReference,
  market_settings: PolicyId,
  plb: ScriptHash,
  collateral: (PolicyId, AssetName),
  stable: (PolicyId, AssetName),
  treasury: Address,
  buyer: Credential,   // the issuer: the only one who may liquidate
}
```

`seed` is spent by Create, so a market has exactly one pool; both seeds are one-shot, so two markets never share a script hash.

### Markets of a deployment

One market per collateral token, isolated: its own pool, share token, settings instance and feed. `collateral` is a parameter of `market`, so a second collateral is a second `market` script and needs no validator change. All markets share the core, the issuer (one holder list: each `market` script must be enabled as a holder before lines can lock its collateral) and USDrf.

`deployments/<network>.json` keeps the first market (lXAU) at the top level, as before, so its hashes never change. Every later market is an entry of `markets`, with the same keys as the top level for what differs:

```json
"markets": [{
  "collateral": { "name": "lXAG", "ticker": "lXAG", "decimals": 6, "param": "0674584147" },
  "oracle": { "key": "…", "seed": { "txHash": "…", "outputIndex": 0 } },
  "market": { "seed": …, "settings": { "seed": …, "key": "…", "applyDelay": 60000 }, "treasury": "…", "refScript": … },
  "txs": { "oracle-launch": "…", "market-create": "…" },
  "summary": { "market": "…", "poolAddress": "…" }
}]
```

`collateral.param` is the asset's `rwa_issuance` parameter (`assetParam`); without it, the bare name (lXAU). An oracle without `source` takes only fixed prices. A later market's `summary` lists only what differs from the top level's. `marketsOf(dep)` returns every market as a deployment of its own, the first first; `new Stocky({ deployment: marketsOf(dep)[i], … })` reads and builds in market `i`. The CLI picks a market with `MARKET=<ticker>` (`market-add <ticker>` lists one, `markets` reads them all) and keeps every seed of every market out of seed and coin selection.

The market Settings instance, run by the operator, holds what can change (`MarketSettings` in `types.ak`):

| Field | Meaning | Demo value |
|---|---|---|
| `rate_bps_year` | Borrow rate, simple per year, compounded at every pool transaction | 800 (8%) |
| `fee_bps` | Share of the accrued interest that goes to the reserve | 1000 (10%) |
| `max_ltv_bps` | Most the debt may be against the collateral value on Spend and WithdrawCollateral | 7000 |
| `liquidation_threshold_bps` | Above it the buyer may liquidate | 8000 |
| `liquidation_bonus_bps` | The buyback discount: what the buyer earns, on the debt | 500 |
| `liquidation_fee_bps` | Lintel's fee, on the debt, paid by the owner as part of the penalty, to the reserve | 100 |
| `oracle_policy`, `oracle_name` | The feed NFT | the mock feed |
| `oracle_scale` | Divisor of the feed's price | 1,000,000 |
| `oracle_max_age_ms` | Oldest price accepted | 96 hours (a weekend without a price; the demo operator still republishes hourly) |
| `grace_ms` | After a line's due date, how long before it may be liquidated for default | 7 days |


**Usable** only if `0 <= rate_bps_year <= 100_000`, `0 <= fee_bps <= 10_000`, `0 < max_ltv_bps < liquidation_threshold_bps <= 10_000`, `liquidation_bonus_bps >= 0`, `liquidation_fee_bps >= 0`, `liquidation_threshold_bps * (BPS + liquidation_bonus_bps + liquidation_fee_bps) < BPS * BPS` (at the threshold the collateral covers the debt, the discount and the fee), `grace_ms >= 0`, `oracle_scale > 0`, `oracle_max_age_ms > 0`. Checked every time the settings are read. Every change waits the instance's `apply_delay`.

## State

**The pool.** One UTxO per market at `Address(Script(market), None)`, holding lovelace, the pool NFT and the cash in USDrf. `cash` is the USDrf in the value, never a datum field.

```aiken
pub type PoolDatum {
  total_shares: Int,   // shares in circulation plus the seed shares, which have no token
  borrowed_norm: Int,  // sum of every open line's debt_norm
  index: Int,          // borrow index, RAY = 10^18 at creation, never decreasing
  last_accrual: Int,
  reserve: Int,        // USDrf of the pool owed to the treasury
  rate_bps_year: Int,  // the settings' rate and fee as of the last action that read them
  fee_bps: Int,
}
```

**A line.** One UTxO per line at `Address(Script(market), None)`, holding lovelace and its line NFT only.

```aiken
pub type Card {
  holder: Credential,
  limit: Int,          // USDrf base units per period
  spent: Int,          // spent in the period that started at period_start
  period_start: Int,
  frozen: Bool,
}

pub type LineDatum {
  id: ByteArray,
  owner: Credential,   // authorizes every change; owns the collateral again on close
  borrower: Address,   // receives the lovelace back from a liquidation, and the rest in USDrf if not as collateral
  debt_norm: Int,      // debt divided by the index
  collateral_qty: Int, // the collateral in the vault: the source of truth for every price check
  credit_limit: Int,   // the most the line may owe, set by the owner
  period_ms: Int,      // length of a card period (30 days by default off-chain)
  cards: List<Card>,   // at most max_cards = 8
  lovelace: Int,       // lovelace of the line and the vault at opening
  due: Int,            // POSIX ms: the debt must be zero by then; set at opening, never changed
}
```

The line id is `blake2b_256(cbor(OpenLine's first input reference))`.

**A vault.** One or more UTxOs at `Address(Script(plb), Some(Inline(Script(market))))`: the PLB address with the market as CIP-113 owner. A vault holds lovelace and the collateral; its inline datum is the line id (a bare `ByteArray`). Keeping the collateral apart from the line means Spend, Repay and ManageLine never move a CIP-113 token, and the card list never presses against the PLB's 1024-byte datum limit.

## Formulas

All integer arithmetic; `quote.ts` uses the same formulas with `bigint`. `BPS = 10_000`, `YEAR_MS = 31_536_000_000`, `RAY = 10^18`. Rounding always favors the pool: debts round up, credit to a payer rounds down, shares minted and USDrf paid out round down.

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
| Defaulted | `debt > 0 && lower > due + grace_ms` | |
| `seize` | `worth = qty * price * BPS`, `with_bonus = debt * (BPS + bonus)`, `full = with_bonus + debt * fee`. If `worth >= full * scale`: `taken = floor(full * scale / (BPS * price))`, `to_pool = debt`, `fee = floor(debt * fee_bps / BPS)`. Else if `worth >= with_bonus * scale`: `taken = qty`, `to_pool = debt`, `fee = floor(qty * price / scale) - debt - floor(debt * bonus / BPS)`. Else: `taken = qty`, `to_pool = floor(worth / (scale * (BPS + bonus)))`, `fee = 0`. `shortfall = debt - to_pool`, `reserve' = max(0, reserve - shortfall) + fee` | taken down |

| `card_period(card, period_ms, lower)` | If `lower >= period_start + period_ms`, `(0, lower)`; else `(spent, period_start)` | |
| Card available (off-chain) | `min(limit - spent_base, credit_limit - debt, max_debt - debt, cash)`, floored at 0; 0 if frozen | |
| `max_debt` (off-chain) | `floor(collateral_qty * price * max_ltv_bps / (oracle_scale * BPS))` | down |
| Plan (off-chain) | quantity `ceil(line * BPS * oracle_scale / (price * target_ltv_bps))`; stop price `line * BPS * oracle_scale / (qty * max_ltv_bps)`; liquidation price the same with the threshold | |
| Share value, supply APY (off-chain) | `assets_down / total_shares`; `rate_bps_year * utilization * (BPS - fee_bps) / BPS` | |

The time `t` of every accrual is the **lower** bound of the validity range, so nobody pays interest in advance; price freshness is checked against the **upper** bound. Demo values (Rosa's line on lXAU at 2,000) are in [`card.md`](card.md#demo-values) and checked by `math.ak` and `quote.test.ts`.

## The validator

`validator market(cfg: MarketConfig)`, one script hash for four purposes:

| Handler | Rule |
|---|---|
| `withdraw` | Every rule below. Redeemer: `Action`. Runs once per transaction, so a transaction does exactly one action |
| `spend` | The transaction has a withdrawal of the spent input's payment credential (the pool and lines) |
| `mint` | The transaction has a withdrawal of the market's credential |
| `publish` | `accept_registration`. No delegation |

```aiken
pub type Action {
  Create { pool_out_ix: Int }
  Deposit { amount: Int, pool_out_ix: Int }
  Withdraw { shares: Int, pool_out_ix: Int }
  OpenLine { line_out_ix: Int, vault_out_ix: Int }
  ManageLine { line_out_ix: Int }
  Spend { card_ix: Int, amount: Int, pool_out_ix: Int, line_out_ix: Int }
  Repay { amount: Int, pool_out_ix: Int, line_out_ix: Int }
  AddCollateral { line_out_ix: Int, vault_out_ix: Int }
  WithdrawCollateral { qty: Int, line_out_ix: Int, vault_out_ix: Int }
  CloseLine { owner_out_ix: Int }
  Liquidate { pool_out_ix: Int, borrower_out_ix: Int }
  Sync { pool_out_ix: Int }
  Collect { amount: Int, pool_out_ix: Int, treasury_out_ix: Int }
}
```

### Rules for every action

1. A **pool input** is an input at the market's payment credential holding the pool NFT. Every other input at that credential is a **line input**: it holds exactly one market token, of quantity one and a 32-byte name (so never `pool` nor `share`), and its inline datum parses as `LineDatum` with `id` equal to that name, or the transaction fails. A UTxO sent to the market without a line NFT is never spendable. At most one pool input and one line input, each present exactly in the actions that list it.
2. A **vault input** is an input at the vault address. Every vault input's datum is the id of the transaction's line input. Actions without a line input, and ManageLine, Spend and Repay, have no vault input: a card holder or a payer never moves collateral.
3. A **line output** is at `Address(Script(market), None)`, holds only lovelace and its line NFT, has no reference script and an inline usable `LineDatum` with that id. Usable: `credit_limit >= 0`, `period_ms > 0`, at most `max_cards` cards, every card with `limit >= 0` and `spent >= 0`. A line that continues keeps the line input's value exactly.
4. A **vault output** is at the vault address, holds only lovelace and the collateral, has the line id as inline datum and no reference script.
5. The **next pool** (the output at `pool_out_ix`) is at the pool input's address, its value is the pool input's value plus the action's USDrf change and nothing else, no reference script, and its inline datum equals the one the action computes.
6. The mint under the market policy is exactly what the action states, and nothing when it states none.
7. Every action that reads time has a validity range finite on both sides and at most 10 minutes wide. Every action that touches the pool first accrues it to `lower`.
8. Where the price is read, the settings are read and usable and the feed is fresh. Actions that read the settings and spend the pool (Create, Spend, Liquidate, Sync) set the next pool's `rate_bps_year` and `fee_bps` to the settings'; the others keep them.
9. Where a vault output continues a line (AddCollateral, WithdrawCollateral), its lovelace plus the line's is at least the line's `lovelace`, so a liquidation can always return it. `vault_in` is the value summed over the vault inputs.

### Actions

| Action | Pool | Line | Vault | Reads | Mint | Authorized by |
|---|---|---|---|---|---|---|
| Create | out | none | none | settings | `pool` +1 | holder of `cfg.seed` |
| Deposit | spent | none | none | nothing | `share` +minted | anyone |
| Withdraw | spent | none | none | nothing | `share` -shares | the burn |
| OpenLine | none | out | out | nothing | line NFT +1 | `owner` |
| ManageLine | none | in, out | none | nothing | none | `owner` |
| Spend | spent | in, out | none | settings, price | none | the card's `holder` |
| Repay | spent | in, out | none | nothing | none | anyone |
| AddCollateral | none | in, out | out (any in) | nothing | none | anyone |
| WithdrawCollateral | reference | in, out | in, out | settings, price | none | `owner` |
| CloseLine | none | in | in | nothing | line NFT -1 | `owner` |
| Liquidate | spent | in | in | settings, price | line NFT -1 | `cfg.buyer` (the issuer) |
| Sync | spent | none | none | settings | none | anyone |
| Collect | spent | none | none | nothing | none | anyone |

**Create.** `cfg.seed` is spent. The output at `pool_out_ix` is at `Address(Script(market), None)`, holds only lovelace, the pool NFT and `cash > 0` USDrf, and its datum is `{ total_shares: cash, borrowed_norm: 0, index: RAY, last_accrual: lower, reserve: 0, rate_bps_year, fee_bps }` from the settings. No share token is minted: the seed's shares belong to nobody, which is the first-deposit defense.

**Deposit.** `amount > 0`, `minted = shares_for(amount) > 0` over the accrued pool. The next pool has `cash + amount` and `total_shares + minted`.

**Withdraw.** `shares > 0`, `paid = withdrawal_for(shares)`, `0 < paid <= cash`. The next pool has `cash - paid` and `total_shares - shares`.

**OpenLine.** Exactly the line NFT named `id` is minted. The vault output holds collateral above zero. The line output has `debt_norm == 0`, `collateral_qty` equal to the vault output's collateral, every card with `spent == 0` and `period_start == lower`, and `lovelace` equal to the lovelace of both outputs. `owner` is authorized (`is_authorized`). The owner's consent to move the collateral is the CIP-113 spend of it; `rwa_transfer` checks the market may hold it. The line output has `due > lower`.

**ManageLine.** The line output has the same value and the same datum except `credit_limit`, `period_ms` and `cards`, which the owner sets freely: add, remove, change a limit, freeze, unfreeze, replace a holder. Lowering `credit_limit` under the debt is allowed; it stops spending until the debt comes down. `due` never changes.

**Spend.** `upper <= due`.
1. Settings usable, price fresh; the pool accrued to `lower` and synced.
2. `card = cards[card_ix]`; `is_authorized(card.holder)`; not `card.frozen`.
3. `(spent_base, period_start') = card_period(card, period_ms, lower)`.
4. `amount > 0`, `amount <= cash`, `spent_base + amount <= card.limit`.
5. `norm = norm_of_borrow(amount, index)`; `debt' = debt_of(debt_norm + norm, index)`; `debt' <= credit_limit`; borrowable at `debt'` with `collateral_qty` and the price.
6. The line output keeps everything but `debt_norm + norm` and the card at `card_ix`, which becomes `{ ..card, spent: spent_base + amount, period_start: period_start' }`.
7. The next pool has `cash - amount` and `borrowed_norm + norm`.

Where the `amount` of USDrf goes is the holder's choice: the holder signed the transaction.

**Repay.** `debt = debt_of(debt_norm, index)`, `0 < amount <= debt`. `reduce = debt_norm` when `amount == debt`, else `norm_of_repay(amount, index) > 0`. The line output keeps everything but `debt_norm - reduce`; the line stays open. The next pool has `cash + amount` and `borrowed_norm - reduce`. No settings, no price, no signature.

**AddCollateral.** The vault output holds at least `vault_in` and more than `collateral_qty`. The line output keeps everything but `collateral_qty`, which equals the vault output's collateral.

**WithdrawCollateral.** `owner` authorized, `qty > 0`. The pool is a reference input, found by its NFT and accrued to `lower`. The vault output holds `vault_in - qty`, above zero. The line output keeps everything but `collateral_qty`, equal to the vault output's collateral. Borrowable at the current debt with the new quantity. To take all the collateral, close the line.

**CloseLine.** `owner` authorized, `debt_norm == 0`, the line NFT is burned, `vault_in >= collateral_qty`. The output at `owner_out_ix` is at `Address(Script(plb), Some(Inline(owner)))` with at least `vault_in` of collateral and the line id as inline datum.

**Liquidate.** `cfg.buyer` authorized the transaction; `vault_in >= collateral_qty`; liquidatable at `collateral_qty` and the price, or defaulted at `lower`; the line NFT is burned. With `seize`, the output at `borrower_out_ix` (not the pool's) carries the line id as inline datum and at least `lovelace`, and either goes to `Address(plb, Inline(owner))` with at least `collateral_qty - taken` of the collateral, or, when the owner may no longer hold it, to `borrower` with at least `floor((collateral_qty - taken) * price / oracle_scale)` USDrf. The next pool has `cash + to_pool + fee`, `borrowed_norm - debt_norm` and `reserve'`. The taken collateral goes wherever the buyer sends it, which the token limits to enabled holders.

**Sync.** The next pool has the same cash, rate and fee synced. The operator sends one right after applying a rate change.

**Collect.** `0 < amount <= reserve`, `amount <= cash`. The output at `treasury_out_ix` (not the pool's) goes to `cfg.treasury` with at least `amount` USDrf. The next pool has `cash - amount` and `reserve - amount`.

## Transactions

| Transaction | Signed by | Spends | Reference inputs | Checked by |
|---|---|---|---|---|
| Deploy the CIP-113 core | Operator | Seed UTxOs | none | CIP-113 core |
| Launch issuer settings; enable a holder (propose, apply) | Issuer | Seed; issuer settings | none | ContractsLibrary Settings |
| Register and mint the collateral | Issuer | Registry node | protocol params | CIP-113 core, `rwa_issuance` |
| Create an asset: stakes, then registry node and catalog record; mint and transfer it | Issuer | Registry node; the issuer's PLB UTxOs | protocol params, registry node, issuer settings | CIP-113 core, the asset's `rwa_issuance` and `rwa_transfer` |
| Launch the mock feed; publish a price | Operator | Feed seed; feed UTxO | none | `mock_oracle` |
| Launch market settings, register the market credential | Operator | Settings seed | none | ContractsLibrary Settings |
| Create the market | Operator | Market seed, USDrf | market settings | `market` |
| Change rate or risk (propose, apply), then Sync | Operator, then anyone | Market settings, then the pool | market settings | ContractsLibrary Settings, `market` |
| Deposit, Withdraw | Provider | The pool | none | `market` |
| Open a line | Owner | The owner's collateral | protocol params, registry node, issuer settings | `market`, CIP-113 core, `rwa_transfer` |
| Manage the line | Owner | The line | none | `market` |
| Spend | Card holder | The pool, the line | market settings, oracle feed | `market` |
| Repay | Anyone | The pool, the line | none | `market` |
| Add collateral | Anyone with collateral | The line, the adder's collateral, any vaults | protocol params, registry nodes, issuer settings | `market`, CIP-113 core, `rwa_transfer` |
| Withdraw collateral | Owner | The line, the vaults | the pool, market settings, oracle, protocol params, registry nodes, issuer settings | same |
| Close the line | Owner | The line, the vaults | protocol params, registry nodes, issuer settings | same |
| Liquidate | The issuer (buyer) | The pool, the line, the vaults | market settings, oracle, protocol params, registry nodes, issuer settings | same |
| Sync, Collect | Anyone | The pool | market settings (Sync) | `market` |

Spend, Repay and ManageLine move no collateral, so they carry no CIP-113 machinery: Spend, the transaction that runs most, is the lightest. Every builder adds transaction metadata label 674, `["stocky", "<action>"]`, a hint for people that no validator checks.

### Fee collateral and transactions in a row

This is off-chain only (`Stocky.build`, `payer` and `send` in `lending.ts`); no validator reads it.

- **One fee collateral.** Every transaction that runs a script puts up one UTxO as its (Cardano) collateral: the one the wallet sets aside (CIP-30 `getCollateral`, Lace's "Collateral" setting), else the wallet's smallest UTxO that holds ADA alone, 5 ADA or more. The builder is not left to choose or top it up. That UTxO is not selected as an input unless the rest of the wallet cannot pay. A wallet with no such UTxO gets no transaction: the build fails with "Your wallet needs 5 ADA in a clean UTxO (ADA only) as collateral. In Lace: Settings, Collateral." The Tx3 withdraw names the same UTxO; the Tx3 deposit lets the TRP pick one of 5 ADA from the wallet.
- **Transactions in a row.** A provider (and Lace) lists a wallet's UTxOs some seconds behind the chain, and may list a new transaction in one read and not in the next. A transaction built from such a read spends inputs the previous one already spent, and the node refuses it (`BadInputsUTxO`, listed after `CollateralContainsNonADA` when a collateral input is among them). So the library keeps each transaction it sends for three minutes, by change address, and builds the next ones after them (MeshJS `after`): their inputs are left alone, their change is spendable. This holds within one process (one browser tab, one server instance).

## Invariants

- I1. A market has one pool: the pool NFT is minted once, by the Create that spends `cfg.seed`, and every action that spends the pool sends it on to the same address.
- I2. The pool's value is its creation lovelace, the pool NFT and its cash; USDrf enters or leaves only by an action's exact cash change, so there are no donations to inflate the share price.
- I3. `borrowed_norm` equals the sum of `debt_norm` of the open lines.
- I4. `index` and `last_accrual` never decrease. Interest accrued at one rate stays when the rate changes; a new rate reaches every line from the next pool transaction that reads the settings.
- I5. Share tokens in circulation plus the seed shares equal `total_shares`. A deposit never mints more shares than its USDrf buys, and a withdrawal never pays more than the shares are worth.
- I6. A line UTxO with a line NFT exists only if an OpenLine passed every rule, and the NFT is burned when the line closes or is liquidated.
- I7. Debt grows only by Spend, signed by the holder of an unfrozen card on that line, inside that card's period limit and the line's `credit_limit`, and only while the line stays borrowable at a fresh price.
- I8. Only the owner changes cards, limits and the period, and withdraws collateral. A card holder can only spend.
- I9. Collateral leaves a vault only to the owner after the debt is zero, to wherever the owner sends it while the line stays borrowable, or in a liquidation by the buyer, where the owner keeps what is left after the debt, the buyback discount and the fee.
- I10. A line is liquidated only by the buyer, only when it is liquidatable at a fresh price or past its due date plus the grace, and the pool receives the debt whenever the collateral covers the debt plus the discount; the reserve absorbs a shortfall before the providers do.
- I11. Repay, AddCollateral, ManageLine and CloseLine read no settings and no price.
- I12. One action per transaction, at most one pool input and one line input; a line or vault UTxO holds only its own assets.
- I13. The collateral never sits outside the PLB, nor with a holder the issuer has not enabled (CIP-113 core and `rwa_transfer`).
- I14. The treasury receives only what is in the reserve.

## Threat model and assumptions

- **The operator is trusted** for the rate, the risk numbers and the choice of oracle. Every change waits `apply_delay`, on-chain and visible.
- **The oracle is trusted.** A wrong price lets a line spend too much or be liquidated while healthy. A stale price stops Spend, WithdrawCollateral and Liquidate; Repay, AddCollateral, ManageLine and CloseLine still work. On preprod the operator publishes the mock feed.
- **A lost or stolen card key** spends up to its remaining period limit before the owner freezes it. The owner's ManageLine and the thief's Spend both spend the line; whichever lands first wins.
- **The owner pays for every card**, and may hold a card themselves: that is how an owner draws for their own use.
- **Contention.** Every Spend, Repay, Deposit, Withdraw, Liquidate, Sync and Collect of a market spends its one pool UTxO, and two holders of one line also collide on it. A batcher or several pool UTxOs per market lift this; both change the script hash and ship as a new market.
- **Bad debt is shared** by every provider of the market, after the reserve. Markets are isolated.
- **The issuer can stop movements.** Removing the market from `holders` blocks OpenLine, AddCollateral and WithdrawCollateral; Spend, Repay, CloseLine and Liquidate still work, since none sends collateral to the market. Removing the owner blocks the return of the collateral on close; the line then ends in a liquidation, where the owner gets the rest of the collateral's value in USDrf.
- **Only the issuer buys back.** If it does not act, or has no USDrf, an unhealthy line is not liquidated and bad debt can grow. It must be an enabled holder to receive the collateral.
- **A line ends at its due date.** Spend stops after `due`; the owner repays and closes, or the issuer buys back after the grace. Lines are not renewed: a new one is opened.
- **Nobody can seize.** `rwa_third_party` always fails. A token whose third-party logic can seize could take collateral out of a vault, so the operator launches markets only for acceptable tokens.
- **If the operator closes the market settings,** Create, Spend, WithdrawCollateral, Liquidate and Sync stop.
- **Market identity** is the `market` script hash. The frontend lists only the markets in `deployments/`.
- **Test setup.** The CIP-113 core on preprod is our own deployment, its upgrade multisig the operator key. Anyone can mint the preprod USDrf. ContractsLibrary v0.2.0 is not audited; CIP-113 is not final.

## Races and time boundaries

Every rule below is read from `market.ak` and `math.ak`; the test that pins it is named.

**Time.** Every action that reads time takes it from the validity range, which must be finite on both sides and at most `max_range_ms` (10 minutes) wide. The validator never trusts a time the builder writes into a datum or redeemer.

| Boundary | Rule | Test |
|---|---|---|
| Open | `due > lower`: a line cannot open already due | `open_already_due` |
| Spend | `upper <= due`: the whole window must end by the due date, inclusive | `spend_up_to_the_due_date`, `spend_after_the_due_date` |
| Default | `lower > due + grace_ms` and debt left: the whole window must start after the grace, exclusive | `liquidate_a_healthy_line_within_the_grace`, `liquidate_a_paid_line_past_due` |
| Between due and due + grace | No Spend and no default buyback; the owner repays, adds collateral or closes. A buyback still goes through if the line is past the threshold | `liquidate_a_line_past_the_threshold` |
| Price | `upper <= expiry` and `upper - created <= oracle_max_age_ms`: the price must be fresh for the whole window | `withdraw_collateral_at_an_old_price` |
| Threshold | A line exactly at the liquidation threshold is not liquidatable | `the_liquidation_threshold_is_exclusive` |

**Races.** Each one is settled by the ledger, since both transactions spend the same UTxO and exactly one lands. The loser fails on a missing input (`BadInputsUTxO` or an unknown reference input), never on a script error, and nothing it would have changed moved.

| Race | Who wins | What the loser does |
|---|---|---|
| Owner repays while the issuer buys back the same line | Whichever lands first | If the repay landed, re-read the line: if it is healthy the buyback is refused off-chain, and on-chain if forced (`liquidate_a_healthy_line`). If the buyback landed, the line NFT is burned and there is nothing left to repay |
| A new price is published while a buyback built on the old one is in flight | The publish, which spends the feed UTxO | The buyback references a spent feed and fails; rebuild at the new price, which may make the line healthy again |
| The owner takes collateral out while the price drops | Whichever lands first | A withdrawal that lands is borrowable at the price it referenced, which was fresh; a buyback after it sees the smaller vault |
| Two pool actions (deposits, withdrawals, spends, repays) at once | The first to land | Rebuild against the new pool UTxO. This is the one-pool contention named in the threat model |
| The operator applies new settings while a spend is in flight | The spend only references the settings UTxO; applying spends it | The spend fails and is rebuilt at the new rate and risk |
| The issuer removes a holder while a transfer to them is in flight | Whichever lands first | A transfer that lands moved to a holder that was enabled at the time |

**Errors and retries.** What the app does with each failure.

| Failure | Meaning | Retry |
|---|---|---|
| Missing input or reference input | Lost a race above | Yes: re-read the chain, rebuild, and check the action still makes sense |
| Stale price | No fresh price inside `oracle_max_age_ms` | After the next publish (preprod publishes on demand through `/api/oracle`) |
| Pool short of cash | Providers withdrew or other lines spent | After deposits or repayments |
| Spend after `due` | The line reached its due date | Never on this line: repay and close, or open a new one |
| Line healthy, or still within the grace | Buyback not allowed | Only if the price falls past the threshold or the grace ends |
| Not the market's buyer | Someone other than the issuer tried to buy back | Never |
| Holder not enabled | The receiver is not on the issuer's KYC list | Only after the issuer enables them |
| Line has debt | Close refused | After repaying all of it |

## CIP-113 notes

Read on 2026-12-10 from `cardano-foundation/cip113-programmable-tokens` (the CIP is the open pull request `cardano-foundation/CIPs#444`).

- A programmable token always lives at an address whose payment credential is the core `programmable_logic_base` (PLB) and whose stake credential is the owner. A script owner authorizes by a withdraw-zero of that script, which is why `market` has a `withdraw` handler, a `publish` handler, and its stake credential registered before it holds anything.
- Every move of the collateral is a CIP-113 transfer: zero withdrawals of `programmable_logic_global`, `transfer`, the token's transfer logic and the market; the protocol-params UTxO and the registry node as reference inputs; one `BaseSpendRedeemer` per PLB input. Vaults hold only the collateral, so the core `transfer` asks a single `TokenExists` proof.
- PLB outputs carry an inline stake credential, an inline datum or none, no reference script, and a datum of at most 1024 bytes. The vault's datum is the 32-byte line id.

## Audit: what is on-chain and what is not

| Data | Where |
|---|---|
| Enabled holders; rate, risk and oracle (current and pending) | Issuer and market settings UTxOs |
| Price, time and expiry | Feed UTxO |
| Cash, shares, borrowed, index, reserve | The pool UTxO |
| Open lines: owner, debt, credit limit, cards and their spending this period | Line UTxOs at the market address |
| Collateral of each line | Vault UTxOs at the vault address |
| Every deposit, withdrawal, spend, payment and liquidation; a card's statement | Transactions that spent the pool or a line, with the `market` withdrawal redeemer |
| Who the people behind the keys are (KYC), how RealFi backs USDrf, the collateral's legal backing | Off-chain |
| Provider key, mnemonics | `.env.local`, never committed |
