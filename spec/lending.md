# Stocky lending protocol

A USDrf lending market on Cardano with CIP-113 tokenized real-world assets as collateral. Each lender opens their own pool and sets its rate and term; a borrower locks collateral tokens in a loan and draws USDrf from one pool; payments go straight to the lender. The pool shape follows FluidTokens' lending v4; the code is written on ContractsLibrary.

A proposal to keep the collateral at its owner's address as a pledge instead of moving it to the market is in [`pledge.md`](pledge.md).

A proposal for agents that set pool rates and bid them down for each borrower is in [`rates.md`](rates.md).

This is the statement of intent the validators in `on-chain/` are reviewed against. Validators: `on-chain/validators/market.ak`, `rwa.ak`, `test_token.ak`. Types and formulas: `on-chain/lib/stocky/`.

## The protocol

### Actors

Names follow the diagram.

| Actor | In the diagram | Who | Signs |
|---|---|---|---|
| Issuer | Emisor | The key that issues the collateral token and runs the issuer Settings instance: enabled holders and price | Token registration and minting, propose and apply on the issuer settings |
| Operator | Nosotros | The key that launches the market and runs the market Settings instance | Deploy, propose and apply on the market settings |
| Lender | Prestamistas | Anyone with USDrf. Owns one or more pools and sets their rate and term. | Open and manage their pools |
| Borrower | Dueño | A holder the issuer enabled, with collateral tokens | Borrow, add collateral |
| Payer | Dueño | Anyone (normally the borrower) | Pay |
| Caller | Nosotros | Anyone | Margin call |
| Liquidator | Mercado | A key in the market's `liquidators` list, which the issuer also enabled as holder, with USDrf | Liquidate |
| RealFi | RealFi | Issues USDrf. Takes no part in any Stocky transaction. | nothing |

### Assets

| Asset | What | On preprod and the devnet |
|---|---|---|
| USDrf | The dollar that is lent. A plain native token. | On preprod and the devnet: asset name `USDrf`, 6 decimals, minted by the `test_token` policy (anyone can mint). On mainnet it would be RealFi's policy with asset name `USDr`; only the market configuration changes. |
| Collateral token | A fraction of a real asset, CIP-113, held only by enabled holders | `STKY-APT`, 6 decimals, issued through our `rwa` module on the CIP-113 core |
| Pool NFT | Identifies one lender's pool UTxO | Market policy. Asset name is the pool id: `blake2b_256` of the serialized reference of the first input of the Open transaction |
| Loan NFT | Proves a loan UTxO was created by a valid Borrow | Market policy. Asset name is the loan id (32 bytes) |
| Settings NFTs | Identify the issuer settings and the market settings UTxOs | Minted by the ContractsLibrary Settings validator, name `settings` (`73657474696e6773`) |

There is no share token. A pool has one owner, who adds and takes USDrf directly.

### The collateral token module (`rwa`)

Three withdraw-zero scripts, each with `publish` = `accept_registration`.

| Script | Parameters | Rule |
|---|---|---|
| `rwa_issuance` | `issuer: VerificationKeyHash` | The issuer signed. It runs on registration, on registry-node updates and on every mint and burn. |
| `rwa_transfer` | `issuer_settings: PolicyId`, `plb: ScriptHash`, `token_policy: PolicyId` | Reads `IssuerAttestation` from a reference input. Every output at the PLB that holds `token_policy` has an inline stake credential that is in `holders`. |
| `rwa_third_party` | none | Always fails. Nobody can seize or freeze this token. |

Registry node: unfracking hook unset (`empty_vkey`), `global_state_cs` set to the issuer settings policy id.

Senders are not checked: a holder the issuer removed can still send to an enabled holder, which is the way out.

### Issuer settings: KYC and price

One ContractsLibrary Settings instance run by the issuer. `current` is an `IssuerAttestation`:

| Field | Type | Meaning | Demo value |
|---|---|---|---|
| `holders` | `List<Credential>` | Credentials that may own the token: wallets after KYC, and scripts such as the market | issuer, borrower, liquidator, the market script |
| `price_num`, `price_den` | `Int`, `Int` | USDrf base units per collateral base unit | 1 / 1 |
| `valuation_ref` | `ByteArray` | SHA-256 of the appraisal document behind the price | hash of a sample PDF |
| `price_valid_until` | `Int` | POSIX ms after which the price is stale | 35 days after it is set |

The issuer "signs" a price or a KYC decision by signing the Settings transaction that publishes it. Usable only if `price_num > 0` and `price_den > 0`.

### Market configuration and settings

A market is one `market` script. Its parameter fixes what must never change:

```aiken
pub type MarketConfig {
  market_settings: PolicyId,
  issuer_settings: PolicyId,
  plb: ScriptHash,
  collateral: (PolicyId, AssetName),
  stable: (PolicyId, AssetName),
  treasury: Address,
}
```

Both settings policies come from one-shot seeds, so two markets never share a script hash.

The market Settings instance, run by the operator, holds what can change. `current` is a `MarketSettings`:

| Field | Type | Meaning | Demo value |
|---|---|---|---|
| `max_ltv_bps` | `Int` | Most the debt may be against the collateral value. The same number sets the borrow limit and the margin call. | 7000 |
| `fee_bps` | `Int` | Our share of each interest payment | 1000 |
| `liquidation_discount_bps` | `Int` | Discount the liquidator gets | 1000 |
| `grace_ms` | `Int` | Time a called borrower has to cure | 72 hours (2 minutes on the devnet) |
| `max_term_ms` | `Int` | Longest loan any pool may offer | 365 days |
| `liquidators` | `List<VerificationKeyHash>` | Keys that may liquidate | the operator's key |

Usable only if `0 < max_ltv_bps <= 10000`, `0 <= fee_bps <= 10000`, `0 <= liquidation_discount_bps < 10000`, `grace_ms > 0`, `max_term_ms > 0`. The validator checks this every time it reads the settings.

The rate is not here: each lender sets it on their own pool.

### Pools: the shape of FluidTokens v4

Each lender opens their own pool, as in the "static lending pools" of FluidTokens' lending v4 (`FluidTokens/ft-cardano-loans-v4`, read 2026-12-10): one UTxO owned by one lender, which many borrowers draw from until it is empty. The repo has no licence, so no code is copied; we take the shape and write it on ContractsLibrary.

| Taken from FluidTokens v4 | How it lands here |
|---|---|
| One pool per lender, spent by many borrowers | A pool UTxO at the `market` script with the lender as `owner` |
| Pools and loans identified by a unique NFT | Pool NFT and loan NFT under the market policy |
| The lender sets the terms of the pool | `rate_bps_year` and `max_term_ms` in the pool datum |
| Repayments go straight to an address the lender names, with a datum | `repay_to` in the pool datum, copied into each loan. Paying and liquidating never spend a pool. |
| A lender can be a wallet, a multisig or a script | `owner: Credential` checked with ContractsLibrary `is_authorized` |
| CIP-113 principal or collateral next to native tokens | Collateral at the PLB, USDrf native, in the same transactions |

Left out: lender and borrower bonds, installment schedules, borrowing from several pools in one transaction, dynamic pools, dutch auctions, compounding bots, pools gated by a KYC token (the collateral's transfer rule already is our KYC).

### State

Two kinds of UTxO.

**A pool.** One UTxO per lender, whose payment credential is the `market` script. The stake credential is the lender's choice, so idle ADA can be delegated. It holds the pool NFT, USDrf and lovelace.

```aiken
pub type PoolDatum {
  owner: Credential,
  repay_to: Address,
  rate_bps_year: Int,
  max_term_ms: Int,
}
```

`owner` authorizes every change to the pool. `repay_to` receives every payment and every liquidation proceeds of the loans the pool funded. Usable only if `rate_bps_year >= 0` and `max_term_ms > 0`.

**A loan.** One UTxO at `Address(Script(plb), Some(Inline(Script(market))))`: the PLB address with the market as owner. It holds the collateral, one loan NFT and lovelace.

```aiken
pub type LoanDatum {
  id: ByteArray,
  borrower: Address,
  borrower_owner: Credential,
  lender: Address,
  principal_left: Int,
  interest_left: Int,
  due: Int,
  collateral_qty: Int,
  fee_bps: Int,
  lovelace: Int,
  call_deadline: Option<Int>,
}
```

`borrower` receives the USDrf surplus of a liquidation. `borrower_owner` is the credential that owns the collateral again when the loan closes. `lender` is the pool's `repay_to` at origination, so the lender is paid even after the pool is closed. `fee_bps` is copied from the settings at origination, so paying never reads the settings. The loan id is `blake2b_256` of the serialized reference of the pool input that the Borrow transaction spent.

### The validator

`validator market(cfg: MarketConfig)`, one script hash for four purposes:

| Handler | Rule |
|---|---|
| `withdraw` | Every rule of this section. Redeemer: `Action`. Runs once per transaction. |
| `spend` (a pool UTxO) | The transaction has a withdrawal of the market's own credential. |
| `mint` | Same. |
| `publish` | `accept_registration`. Registration only: no delegation, so the reward account stays at zero. |

```aiken
pub type Action {
  Open { pool_out_ix: Int }
  Manage { pool_out_ix: Option<Int> }
  Borrow { amount: Int, term_ms: Int, pool_out_ix: Int, loan_out_ix: Int }
  Pay { amount: Int, next_out_ix: Int, lender_out_ix: Int, treasury_out_ix: Int }
  AddCollateral { loan_out_ix: Int }
  Call { loan_out_ix: Int }
  Liquidate { lender_out_ix: Int, treasury_out_ix: Int, borrower_out_ix: Int }
}
```

**Rules for every action.**

1. A pool input is an input whose payment credential is the market. `Manage` and `Borrow` have exactly one, and it holds a pool NFT. Every other action has none.
2. A loan input is an input at the PLB whose stake credential is the market. Each one holds exactly one loan NFT, and its datum `id` is that NFT's name. `Pay`, `AddCollateral`, `Call` and `Liquidate` have exactly one. Every other action has none.
3. The mint under the market policy is exactly what the action states, and nothing when it states none.
4. A **pool output** has the market as payment credential, holds only lovelace, its pool NFT and USDrf, an inline usable `PoolDatum` and no reference script.
5. A **loan output** is at the loan address above, holds only lovelace, the collateral token and one loan NFT, at least `lovelace` of the datum, an inline `LoanDatum` and no reference script.
6. Outputs to the lender, the treasury and the borrower carry the loan id as inline datum. When an action names two or three of them, their indexes differ.
7. Where time is read, the validity range is finite on both sides and at most 10 minutes wide. `lower` and `upper` are its bounds.

### Formulas

All integer arithmetic. The off-chain library uses the same formulas with `bigint`. `YEAR_MS = 31,536,000,000`.

| Name | Formula |
|---|---|
| `interest` | `(amount * rate_bps_year * term_ms + 10000 * YEAR_MS - 1) / (10000 * YEAR_MS)` (rounded up), with the pool's rate |
| `debt` | `principal_left + interest_left` |
| Healthy | `debt * price_den * 10000 <= collateral_qty * price_num * max_ltv_bps` |
| Price fresh | `upper <= price_valid_until` |
| Payment split | `interest_part = min(amount, interest_left)`, `principal_part = amount - interest_part` |
| `fee` | `interest_part * fee_bps / 10000` (rounded down) |
| `sale` | `collateral_qty * price_num * (10000 - liquidation_discount_bps) / (price_den * 10000)` (rounded down) |
| Liquidation split | `to_lender = min(sale, debt)`, `principal_part = min(to_lender, principal_left)`, `interest_part = to_lender - principal_part`, `surplus = sale - to_lender` |

With the demo values, checked on 2026-12-10:

| Step | Result |
|---|---|
| A lender opens a pool with 100,000 USDrf at 12% a year, 365 days at most | one pool NFT, 100,000 USDrf in the pool |
| 100,000 `STKY-APT` at price 1, loan of 66,000 USDrf for 180 days from that pool | interest 3,905.753425, debt 69,905.753425, under the 70,000 limit; 34,000 USDrf stay in the pool |
| The debt is paid in full | fee 390.575342 to the treasury, 69,515.178083 to the lender's `repay_to` |
| Instead, the price drops to 0.9 | value 90,000, limit 63,000: the loan can be called |
| Liquidation at 0.9 | the liquidator pays 81,000: the lender gets 69,515.178083, the treasury 390.575342, the borrower 11,094.246575 |
| Liquidation at 0.6 | the liquidator pays 54,000, all of it principal, to the lender, who loses 12,000 |

### Transactions

| Transaction | Diagram step | Signed by | Spends | Reference inputs | Checked by |
|---|---|---|---|---|---|
| Deploy core | (setup) | Operator | Seed UTxOs | none | CIP-113 core |
| Launch issuer settings | (setup) | Issuer | Seed UTxO | none | ContractsLibrary Settings |
| Register and mint the collateral token | (setup) | Issuer | Registry node | protocol params | CIP-113 core, `rwa_issuance` |
| Propose, apply issuer settings | 5 to 8, 14 | Issuer | Issuer settings UTxO | none | ContractsLibrary Settings |
| Launch market settings, register the market credential | (setup) | Operator | Seed UTxO | none | ContractsLibrary Settings |
| Open a pool | 3 | Lender | Any UTxO of the lender | none | `market` |
| Manage a pool: add, take, change terms, close | 3 | Pool owner | The pool | none | `market` |
| Borrow | 10, 11 | Borrower | A pool, borrower's collateral | both settings, protocol params, registry node | `market`, CIP-113 core, `rwa_transfer` |
| Pay | 15, 16, 17, 18, 19 | Anyone | Loan | protocol params, registry nodes, issuer settings | `market`, CIP-113 core, `rwa_transfer` |
| Add collateral | 21 | Anyone with collateral | Loan, the adder's collateral | protocol params, registry nodes, issuer settings | `market`, CIP-113 core, `rwa_transfer` |
| Call | 20 | Anyone | Loan | both settings, protocol params, registry nodes | `market`, CIP-113 core, `rwa_transfer` |
| Liquidate | 22 to 25 | Liquidator | Loan | both settings, protocol params, registry nodes | `market`, CIP-113 core, `rwa_transfer` |

The issuer settings appear as a reference input in every transaction that moves the collateral because `rwa_transfer` reads the holders. `market` itself reads them only where the rules below say so.

**Open.** No pool input and no loan input. Exactly one pool NFT is minted, named with the pool id. The output at `pool_out_ix` is a pool output holding that NFT. Anyone can open a pool; its owner is whoever the datum names.

**Manage.** The pool owner is authorized: `is_authorized(owner, extra_signatories, withdrawals)`, so a key signs and a script owner withdraws zero.

- `pool_out_ix == Some(ix)`: nothing is minted. The output at `ix` is a pool output at the pool input's address, holding the same pool NFT. The USDrf, the lovelace and every datum field may change. This is add, take and change terms.
- `pool_out_ix == None`: the pool NFT is burned and nothing else is minted. This closes the pool.

Closing or changing a pool does not touch its open loans: each carries its own terms and `lender`.

**Borrow.**

1. Both settings are read and usable, and the price is fresh.
2. `amount > 0` and `0 < term_ms <= min(pool max_term_ms, settings max_term_ms)`.
3. Exactly one loan NFT is minted, named with the loan id.
4. The output at `pool_out_ix` is at the pool input's address, has the same datum, and its value is the pool input's value minus `amount` USDrf.
5. The output at `loan_out_ix` is a loan output with `id` as computed, `lender` equal to the pool's `repay_to`, `principal_left == amount`, `interest_left` by the formula with the pool's rate, `due == upper + term_ms`, `collateral_qty` equal to the collateral in the output and above zero, `fee_bps` equal to the settings', `lovelace` equal to the output's lovelace and `call_deadline == None`.
6. The loan is healthy.

The borrower's consent and KYC are enforced by the token: the borrower signs as owner of the collateral, and `rwa_transfer` requires the market to be in `holders`.

**Pay.** It reads no settings unless it clears a call.

1. `0 < amount <= debt`. Split and fee by the formulas.
2. The output at `lender_out_ix` goes to `lender` and holds at least `amount - fee` of USDrf.
3. If `fee > 0`, the output at `treasury_out_ix` goes to `cfg.treasury` and holds at least `fee` of USDrf.
4. If `amount < debt`: the output at `next_out_ix` is a loan output with the same datum except `principal_left` and `interest_left`, reduced by the split, and at least the same collateral.
5. If `amount == debt`: exactly one loan NFT is burned, and the output at `next_out_ix` is at `Address(Script(plb), Some(Inline(borrower_owner)))` with at least `collateral_qty` of collateral, at least `lovelace` and the loan id as inline datum.
6. `call_deadline` stays as it was. It may become `None` when the issuer and market settings are reference inputs, the price is fresh and the loan is healthy after the payment.

**Add collateral.** The output at `loan_out_ix` is a loan output with the same datum except `collateral_qty`, which is higher than before and equal to the collateral in the output. `call_deadline` follows rule 6 of Pay.

**Call.** Both settings are read and usable, and the price is fresh. `call_deadline` is `None`. The loan is unhealthy. The output at `loan_out_ix` is a loan output with the same value and the same datum except `call_deadline == Some(upper + grace_ms)`.

**Liquidate.**

1. Both settings are read and usable. Freshness is not required, so an issuer that stops publishing cannot lock collateral forever.
2. A key in `liquidators` signed.
3. `lower > due`, or `call_deadline` is `Some(d)` with `lower > d` and the loan is unhealthy at the current price.
4. Exactly one loan NFT is burned.
5. Split and fee by the formulas. The output at `lender_out_ix` goes to `lender` with at least `to_lender - fee` of USDrf.
6. If `fee > 0`, the output at `treasury_out_ix` goes to `cfg.treasury` with at least `fee`.
7. The output at `borrower_out_ix` goes to `borrower` with at least `lovelace`, and at least `surplus` of USDrf when it is above zero.

The collateral goes wherever the liquidator sends it. Two lists apply: ours says who may liquidate, and the token only lets the collateral land with a holder the issuer enabled, which is the diagram's "only to buyers the issuer enabled".

### Invariants

- I1. A loan UTxO with a loan NFT exists only if a Borrow passed every rule, and the NFT is burned when the loan closes.
- I2. At creation the loan is healthy at a fresh issuer price.
- I3. Collateral leaves a loan in two ways: to the borrower's owner credential when the debt reaches zero, or in a liquidation that pays the lender and returns the surplus.
- I4. A liquidation needs a signer in `liquidators`, and an overdue loan or a call whose deadline passed with the loan still unhealthy.
- I5. A pool is spent only by its owner, or by a Borrow that leaves its address, its datum and every asset but the lent USDrf unchanged.
- I6. Paying needs no settings, no fresh price and no pool. A borrower can always reduce the debt while the issuer keeps the market enabled, and can always close it while the issuer keeps the borrower enabled.
- I7. One output cannot satisfy two loans: one loan per transaction, and every lender, borrower and treasury output carries the loan id.
- I8. A pool or loan UTxO holds only its own assets, so nobody can stuff it with tokens.
- I9. A loan's terms (rate, fee, lender, due date) are fixed at origination. Changing or closing the pool does not change them.
- I10. The collateral never sits outside the PLB, and never with a holder the issuer has not enabled. Enforced by the CIP-113 core and `rwa_transfer`.

### Threat model and assumptions

- **The issuer is trusted for price and KYC.** A wrong price lets a loan be called or over-borrowed. Every change is staged on-chain and waits the instance's `apply_delay`, and `valuation_ref` ties each price to a document.
- **The issuer can stop movements.** Removing the market from `holders` blocks new loans, partial payments, added collateral and calls, since each sends the collateral back to the market. A full payment and a liquidation still work. Removing a borrower blocks the return of the collateral; the loan then ends in a liquidation and the borrower receives the surplus in USDrf.
- **Nobody can seize.** `rwa_third_party` always fails. A real regulated token would allow seizure by the issuer, and a lender holding it would have to price that in.
- **The operator is trusted for the risk parameters.** Lowering `max_ltv_bps` makes loans callable. Changes wait the `apply_delay`. Rate and fee of an open loan are fixed at origination.
- **Each lender sets their own rate and term.** The operator only caps the term. A lender who changes a pool's terms changes them for new loans only.
- **If the operator closes the market settings, or the issuer closes theirs,** borrowing, calls and liquidations stop. Paying still works. Not enforced on-chain.
- **Bad debt stays with the lender who funded the loan.** If `sale < principal_left` that lender receives less. Other pools are not touched.
- **A stale price** blocks Borrow and Call, never Pay or Liquidate.
- **`repay_to` is the lender's choice.** If it is an address the lender cannot spend from, payments still succeed and the lender loses them. The frontend fills in the lender's own wallet.
- **Contention is per pool.** Two Borrows from the same pool in one block collide and one is retried. Different pools and every payment are independent.
- **Anything sent to the pool or loan address without its NFT stays there.**
- **Market identity is the `market` script hash.** Anyone can launch a look-alike. The frontend lists only the market in `deployments/`.
- **The CIP-113 core on preprod is our own deployment.** Its upgrade multisig is the operator key.
- **A liquidator must be on two lists:** `liquidators` in the market settings and `holders` in the issuer settings. If no whitelisted liquidator is enabled by the issuer, or none has USDrf, no loan can be liquidated.
- **Test tokens.** Anyone can mint the preprod USDrf. It stands in for RealFi's token and has no value.
- ContractsLibrary v0.2.0 is not audited. CIP-113 is not final.

## Why the loan looks the way it does: CIP-113

Read on 2026-12-10 from `cardano-foundation/cip113-programmable-tokens`, `documentation/08-INTEGRATION-GUIDES.md` and `09-DEVELOPING-MODULES.md`. The repo ships two audit reports of the core under `documentation/audit/`. The CIP itself is still an open pull request (`cardano-foundation/CIPs#444`), so the core can change.

- **Where a programmable token lives.** Always at an address whose payment credential is the core script `programmable_logic_base` (PLB) and whose stake credential is the **owner**. A key owner authorizes by signing. A script owner authorizes by a withdraw-zero of that script in the same transaction.
- **A lending protocol is a script owner.** Our market script goes in the stake slot of the collateral UTxO. It needs a `withdraw` handler, a `publish` handler that accepts `RegisterCredential`, and its stake address registered once before it holds anything. An unregistered credential fails in phase 1 with no validator trace.
- **One withdrawal authorizes every PLB input our script owns in that transaction.** Our handler must enumerate them.
- **Every move of the collateral is a CIP-113 transfer.** The transaction carries four zero withdrawals (`programmable_logic_global`, `transfer`, the token's transfer logic, our market script), the protocol-params UTxO and the token's registry node as reference inputs, and a `BaseSpendRedeemer { params_idx, wdrl_idx }` per PLB input. Both indexes are positions in ledger order and are computed over the finished transaction. Script credentials sort before key credentials in the withdrawal map.
- **PLB output shape.** An inline stake credential, an inline datum or none (never a datum hash), no reference script, and the datum at most `max_inline_datum_bytes` (1024 in the ContractsLibrary harness).
- **Mixed assets.** A PLB UTxO can also hold a token that is not programmable. The core `transfer` asks one proof per policy found in the PLB **inputs**, in ascending policy order: `TokenExists` for the collateral, `TokenDoesNotExist` with its covering node for any other policy. So Borrow, where the loan NFT is only minted, carries `[TokenExists]` alone. Pay, AddCollateral, Call and Liquidate spend a loan UTxO and carry both proofs, with the covering node (the registry origin node when the market hash sorts before the token policy, else the token's own node) as one more reference input. Checked on preprod on 2026-12-10.
- **Third-party actions do not ask the owner.** A token whose third-party logic allows seizure could take collateral out of a loan. Our module's third-party logic always fails.
- **A token is defined by four credentials in its registry node:** issuance logic, transfer logic, third-party logic and an optional unfracking hook, plus `global_state_cs`. The token's policy id is the hash of the core's `issuance_mint` applied to the issuance-logic credential.
- **Issuance needs two withdrawals:** the module's issuance logic and the protocol's `issuance_logic`, whose redeemer must cover the policy being minted. Registering a token and minting it are separate transactions.
- **The core must exist first.** Four genesis transactions (protocol params, registry origin, issuance template, upgrade-multisig config) and one stake registration per withdraw-zero script. No shared core on preprod was found, so we deploy our own.

## Audit: what is on-chain and what is not

| Data | Where | How an auditor reads it |
|---|---|---|
| Enabled holders, price, valuation hash, current and pending | Issuer settings UTxO datum | UTxO with that settings NFT |
| Risk parameters, current and pending | Market settings UTxO datum | UTxO with that settings NFT |
| History of every price, KYC and parameter change | Transactions that spent either settings UTxO | Transactions of the settings addresses |
| Each pool: owner, cash, rate, term, where it is repaid | The pool UTxOs and their datums | UTxOs at the market payment credential holding a pool NFT |
| Open loans with debt, due date, collateral and call deadline | UTxOs at the loan address | Address UTxOs |
| Every pool opened or changed, loan, payment, call and liquidation | Transactions that spent a pool or a loan, with the `market` withdrawal redeemer | Address transactions |
| Label of the action, for people | Transaction metadata, label 674: `["stocky", "<action>"]` | Not checked by any validator, so it is a hint, never evidence. |

| Data | Why it is off-chain |
|---|---|
| The appraisal document | Too large, and may be private. Only its hash is on-chain. |
| Who the people behind the keys are (KYC) | Personal data. The chain has credentials only. |
| The legal agreement behind the collateral and its custody | Legal documents. |
| How RealFi backs USDrf | RealFi's reserve, outside this protocol. |
| Chat messages | Kept in the browser's memory for the session and sent to the model. Not stored. |
| Provider key, model key, mnemonic | Secrets, in `.env.local`. |
