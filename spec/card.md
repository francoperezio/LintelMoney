# Family card: a credit line on CIP-113 collateral for migrants, spent by cards

**Status: proposal, 2026-12-12. It takes priority over every other document in this folder.** Where `lending.md` (and `pledge.md` and `rates.md` on `main`) disagree with it, this document wins. They stay as history.

A Latin American migrant working in Australia locks part of their savings, held as a CIP-113 token, and gets a USDrf credit line. On that line they issue cards to their family back home, and one to themselves for travelling. Each card has its own monthly limit. A card holder pays by signing a payment; the debt grows only by what was spent and accrues interest until the migrant repays. The family spends without a remittance being sent, the savings stay invested, and the collateral is sold only if its value falls below the liquidation threshold.

## Part 1: the product

### Who it is for

**Middle-class Latin Americans who go to work in Australia** (Argentines, Chileans, Colombians and others, often on a working holiday or student visa) and keep a family at home. What we assume about them, to be checked with interviews:

- **They earn in AUD and manage to save.** Part of the savings goes into something in dollars or gold, and today sits idle or in a bank account.
- **They support someone at home**, sending money every month and paying for every transfer. The World Bank's average cost of a remittance is around 6% of the amount (to confirm against *Remittance Prices Worldwide* before quoting). With a card the family spends directly against the line: nothing is sent, and the migrant sees and limits every payment.
- **They have no Australian credit history.** A bank there does not lend to someone on a temporary visa who arrived a year ago. A line backed by collateral needs no credit score.
- **They travel.** Around Australia and South-East Asia while they are there, and home at the end. Their own card spends in every place they go, in dollars.
- **Many go back after one to three years.** The line and the savings go with them: nothing is tied to an Australian bank account.

The line is in dollars, which suits families in countries with a weak currency: they think in dollars already.

[INPUT] Whether a later segment uses a family asset in the country of origin, tokenized, as collateral.

### In one example

Rosa is from Rosario and works in Sydney. Her mother and her brother live in Rosario. She has saved 12 `lXAU` (a token tracking gold, 2,000 USDrf each). Today she sends money home every month and loses part of it in fees.

1. She asks for a 1,000 USDrf line. The app answers: lock 1 lXAU. At that size the line can be fully used and gold can fall 37.5% before anything is sold; the cards stop working at a 28.6% fall, and Rosa is notified then.
2. She signs once. The lXAU moves into the line's vault. Debt is zero.
3. She issues three cards: her mother (500 a month), her brother (200 a month) and herself (300 a month, for a trip to Bali). The family's cards live in the app on their phones; they do not install a wallet.
4. Her mother pays 35 USDrf at the pharmacy with a local QR. Her phone signs; 35 USDrf leave the market's pool and reach the local payment partner, which pays the pharmacy in pesos. The debt is 35.
5. At the end of the month Rosa sees one statement per card and repays from her AUD salary, through an on-ramp. The line stays open with the same collateral, and her gold stays hers.
6. If gold falls far enough, the cards stop and Rosa is told to add collateral or repay. If it keeps falling past the threshold, or the line is still owed a grace period after its due date, the issuer buys the collateral back at its buyback discount: the pool is paid, Lintel takes its fee, and Rosa keeps the rest of the token.

### What the product depends on

| Dependency | Why | Status |
|---|---|---|
| A local payment partner per country | The family pays with local rails (QR in Argentina, PIX in Brazil, cards). `Spend` pays USDrf to the partner's address; the partner pays the shop in local currency | [INPUT] first country and partner |
| A key per family member held by the app | Family members do not install a wallet. The card's `holder` is a key the app keeps on their phone | [INPUT] how the key is created, backed up and replaced on a lost phone |
| An AUD on-ramp | The owner earns in AUD and repays in USDrf | [INPUT] partner |
| Notifications to the owner | The owner lives far from the card holders and must act on a price drop or a spend they did not expect | Off-chain, read from the chain |

### Who does what

| Actor | Who | Does |
|---|---|---|
| Line owner | The migrant: a holder of the collateral token, enabled by its issuer | Opens the line, issues and changes cards, adds or takes collateral, repays, closes |
| Card holder | A family member, through a key the app keeps on their phone (any key or script works on-chain) | Spends up to the card's limit. Never touches the collateral, so needs no KYC from the token's issuer |
| Payer | Anyone, normally the owner | Repays |
| Provider | Anyone with USDrf | Deposits into the market's pool and earns the interest the lines pay |
| Operator | Us | Creates each market, runs its settings (rate, risk, oracle), publishes the mock price |
| Token issuer (buyer) | Whoever already issued the collateral token, named as `buyer` in the market's config. Needs USDrf and must be an enabled holder | The only one who liquidates: a line past the threshold, or past its due date plus the grace with debt left. Their token must let the market script hold it |

### The plan: which assets to lock

The owner states the line they want. The app reads the wallet and, for every collateral token it holds that has a market, answers how much to lock, what the line costs and at what prices it stops and sells. It recommends the cheapest market where the wallet holds enough; the owner picks.

| Output | Formula |
|---|---|
| Quantity to lock | `ceil(line * BPS * oracle_scale / (price * target_ltv_bps))` |
| Stop price (cards stop at full use) | `line * BPS * oracle_scale / (qty * max_ltv_bps)` |
| Liquidation price (at full use) | `line * BPS * oracle_scale / (qty * liquidation_threshold_bps)` |
| Cost at full use | `line * rate_bps_year / BPS` a year |

`target_ltv_bps` is off-chain, chosen by the owner as a safety margin (default 5000, half the collateral value). The chain enforces only `max_ltv_bps` and the threshold.

### What the owner and the members see

- **User screen, owner part** (`/app/user`, shown when the wallet owns a line): the plan; the line (collateral, debt, available, stop and liquidation prices); the cards (holder, limit, spent this period, frozen); repay; add or take collateral; close.
- **User screen, member part** (`/app/user`, shown when the wallet holds a card; the copy says "allowance", never "card"): what this card can spend now, pay by scanning a local QR (through the payment partner), and its own movements. Built for a phone and for someone who has never used a wallet.
- **Provider screen**: unchanged from `synthetic-markets` (deposit, withdraw, share value, APY).
- **Admin screen**: settings, mock price, reserve, and the lines the issuer may buy back, read only. Liquidations are the issuer's, on `/app/issuer/buyback`.

The statement of a card is the list of `Spend` transactions that name it, read from the chain. Nothing is stored off-chain.

### Choices, each with the alternative considered

| Topic | Chosen | Considered and dropped |
|---|---|---|
| Base protocol | One shared pool per collateral token with a borrow index and an oracle price: the `synthetic-markets` branch | Per-lender pools with fixed terms (`main`): interest is fixed at origination for a set amount and term, and each loan names one lender, which fits neither a revolving line nor many small draws |
| When debt is created | On each payment (`Spend` draws from the pool) | Loading cards in advance from a loan: no pool contention on payments, but interest runs on money nobody spent |
| Where the card rules live | Inside the line's datum, a list of cards | One UTxO per card: payments of two members would not collide on the line, but every payment still spends the line to update the debt, so nothing is gained |
| Where the collateral sits | A vault UTxO at the CIP-113 address, owned by the market, apart from the line state | Collateral and state in one UTxO, as the loan does today: every payment would be a CIP-113 transfer (four withdrawals, registry proofs, the token's transfer logic) and the card list would press against the 1024-byte datum limit of the PLB |
| Collateral token | Any CIP-113 token whose transfer logic lets the market own it, priced by an oracle feed | Our pledge module (`pledge.md`): needs the token's own module to cooperate |
| Due dates | None. The line is open-ended, as a loan is in `synthetic-markets`; risk is the price | A monthly due date with a minimum payment, as a bank card: possible later as a rule on `Spend` |
| Where the money goes | Wherever the card holder's transaction sends it; in the app, the local payment partner | A list of approved merchants on-chain: the chain cannot tell a shop from a person |

## Part 2: the protocol

Built on `spec/lending.md` of the `synthetic-markets` branch (commit `deb5e3f`). Create, Deposit, Withdraw, Sync, Collect, the pool, the share token, the borrow index, the oracle feed, the market settings and the token module stay as they are there. The loan is replaced by a **line** and its **vault**. Borrow is removed: an owner who wants a lump sum issues a card to themselves and spends once.

### Assets

As in `synthetic-markets`, plus:

| Asset | What |
|---|---|
| Line NFT | Market policy, asset name the line id (32 bytes). Proves a line UTxO was created by `OpenLine` |

The loan NFT goes away. The vault carries no NFT: its authenticity comes from the rules below.

### State

**The line.** One UTxO per line at `Address(Script(market), None)`. It holds lovelace and its line NFT only.

```aiken
pub type Card {
  holder: Credential,
  limit: Int,
  spent: Int,
  period_start: Int,
  frozen: Bool,
}

pub type LineDatum {
  id: ByteArray,
  owner: Credential,
  borrower: Address,
  debt_norm: Int,
  collateral_qty: Int,
  credit_limit: Int,
  period_ms: Int,
  cards: List<Card>,
  lovelace: Int,
}
```

| Field | Meaning |
|---|---|
| `owner` | Authorizes every change to the line (`is_authorized`) and owns the collateral again on close |
| `borrower` | Receives the deposit in lovelace back from a liquidation, and the rest of the collateral's value in USDrf when the owner may no longer hold the token |
| `debt_norm` | Debt divided by the pool's index; the debt now is `debt_of(debt_norm, index)` |
| `collateral_qty` | The collateral in the vault. The source of truth for every price check |
| `credit_limit` | The most the line may owe, set by the owner. Lower than the LTV allows, by the owner's choice |
| `period_ms` | Length of a card period (30 days by default) |
| `cards` | At most `max_cards` (8). `limit` and `spent` are USDrf base units per period |
| `lovelace` | Lovelace the owner put in the line and the vault at opening; a liquidation returns it to `borrower` |

**The vault.** One UTxO at `Address(Script(plb), Some(Inline(Script(market))))`, the loan address of today. It holds lovelace and the collateral token, and its inline datum is the line id (a bare `ByteArray`).

A line and a pool both sit at the market's payment credential. The pool holds the NFT named `pool`; a line holds an NFT named with its id and parses as `LineDatum`.

### Actions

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

1. A **pool input** is an input at the market's payment credential holding the pool NFT. A **line input** is an input at the market's payment credential holding exactly one market token, of quantity one and a 32-byte name (so never `pool` nor `share`: a share token is a market token anyone can hold), whose inline datum parses as `LineDatum` with `id` equal to that name. Every other input at the market's payment credential fails the transaction: a UTxO sent there without a line NFT is never spendable. A **vault input** is an input at the vault address. At most one pool input and one line input.
2. Every vault input's datum is the id of the transaction's line input. A transaction without a line input has no vault input, and neither have ManageLine, Spend and Repay (their row in the table below says none): a card holder or a payer never moves collateral.
3. A **line output** for a line is at `Address(Script(market), None)`, holds only lovelace and that line's NFT, has an inline usable `LineDatum` with that `id`, and no reference script. Usable: `credit_limit >= 0`, `period_ms > 0`, at most `max_cards` cards, and every card has `limit >= 0` and `spent >= 0`. A line that continues (every action but OpenLine, CloseLine and Liquidate) keeps the line input's value exactly.
4. A **vault output** for a line is at the vault address, holds only lovelace and the collateral token, has the line id as inline datum and no reference script.
5. Rules 3, 6, 7 and 8 of `synthetic-markets` (exact mint; the pool accrued to `lower` in a validity range at most 10 minutes wide; usable settings and a fresh price where the price is read; rate and fee synced where the settings are read) apply. Accrual uses the lower bound; price freshness the upper bound.
6. `vault_in` is the collateral summed over the vault inputs. It can exceed `collateral_qty` only if someone sent collateral to a vault address with this line's id; that extra follows the vault.
7. Where a vault output continues a line (AddCollateral, WithdrawCollateral), its lovelace plus the line's is at least the line's `lovelace`, so a liquidation can always return it.

| Action | Pool | Line | Vault | Reads | Mint | Authorized by |
|---|---|---|---|---|---|---|
| OpenLine | none | out | out | nothing | line NFT +1 | `owner` |
| ManageLine | none | in, out | none | nothing | none | `owner` |
| Spend | spent | in, out | none | settings, price | none | the card's `holder` |
| Repay | spent | in, out | none | nothing | none | anyone |
| AddCollateral | none | in, out | in, out | nothing | none | anyone |
| WithdrawCollateral | reference | in, out | in, out | settings, price | none | `owner` |
| CloseLine | none | in | in | nothing | line NFT -1 | `owner` |
| Liquidate | spent | in | in | settings, price | line NFT -1 | `cfg.buyer` (the issuer) |

**OpenLine.** No pool, line or vault input. `id = blake2b_256(cbor(first input's reference))`; exactly that line NFT is minted. The output at `vault_out_ix` is a vault output with collateral above zero. The output at `line_out_ix` is a line output with `debt_norm == 0`, `collateral_qty` equal to the vault output's collateral, every card with `spent == 0` and `period_start == lower`, and `lovelace` equal to the lovelace of both outputs. `owner` is authorized. The owner's consent to move the collateral is the CIP-113 spend of it; the token's transfer logic checks the market may hold it.

**ManageLine.** Reads no time. The output at `line_out_ix` is a line output with the same value as the line input and the same datum except `credit_limit`, `period_ms` and `cards`, which the owner sets freely: add, remove, change a limit, freeze, unfreeze. Lowering `credit_limit` under the current debt is allowed; it stops spending until the debt comes down.

**Spend.**

1. Settings usable, price fresh. The pool accrued to `lower` and synced, as in Borrow today.
2. `card = cards[card_ix]`; `is_authorized(card.holder)`; `card.frozen == False`.
3. Period: if `lower >= card.period_start + period_ms`, then `spent_base = 0` and `period_start' = lower`; else `spent_base = card.spent` and `period_start' = card.period_start`.
4. `amount > 0`, `amount <= cash`, `spent_base + amount <= card.limit`.
5. `norm = norm_of_borrow(amount, index)`; `debt' = debt_of(debt_norm + norm, index)`; `debt' <= credit_limit`; borrowable at `debt'` with `collateral_qty` and the price.
6. The line output has the same value and the same datum except `debt_norm + norm` and the card at `card_ix`, which becomes `{ ..card, spent: spent_base + amount, period_start: period_start' }`.
7. The pool output has `cash - amount` and `borrowed_norm + norm`, rate and fee synced.

Where the `amount` of USDrf goes is the card holder's choice: the holder signed the transaction.

**Repay.** As Repay today, on the line: `0 < amount <= debt`, the pool gets `amount`, the line output keeps everything but `debt_norm`. Repaying the whole debt leaves the line open with `debt_norm == 0`. No settings, no price.

**AddCollateral.** The vault output holds at least `vault_in` and more than `collateral_qty`. Reads no time. The line output keeps everything but `collateral_qty`, which equals the vault output's collateral.

**WithdrawCollateral.** `qty > 0`. The vault output holds `vault_in - qty`, above zero. The line output keeps everything but `collateral_qty`, equal to the vault output's collateral. Borrowable at the current debt (index from the pool as a reference input, accrued to `lower`) with the new quantity. Collateral leaves to wherever the owner sends it, inside the CIP-113 rules.

**CloseLine.** `debt_norm == 0`. The line NFT is burned. `vault_in >= collateral_qty`, so no vault is left behind with no line to spend it. The output at `owner_out_ix` is at `Address(Script(plb), Some(Inline(owner)))` with at least `vault_in` of collateral and the line id as inline datum. Reads no time, no settings and no price.

**Liquidate.** As Liquidate in `lending.md`, on the line: `cfg.buyer` authorized the transaction; `vault_in >= collateral_qty`; liquidatable at `collateral_qty` and the price, or past `due + grace_ms` with debt left; split by `seize`: the pool gets `to_pool`, the reserve gets Lintel's fee and absorbs the shortfall, the line NFT is burned. The output at `borrower_out_ix` carries at least `lovelace` and goes to the owner's PLB address with at least `collateral_qty - taken` of the token, or, when the owner may no longer hold it, to `borrower` with that rest's value in USDrf. The taken collateral goes wherever the issuer sends it, inside the CIP-113 rules.

### Formulas

Every formula of `synthetic-markets` stands. New:

| Name | Formula |
|---|---|
| Period reset | `lower >= period_start + period_ms` |
| Card available (off-chain) | `min(limit - spent_base, credit_limit - debt, max_debt - debt, cash)`, floored at 0 |
| `max_debt` (off-chain) | `floor(collateral_qty * price * max_ltv_bps / (oracle_scale * BPS))` |
| The plan | see *The plan* above |

### Risk per market

Decided 2026-12-13, set by `market-add` (`RISK` in `off-chain/src/cli.ts`) at the redeploy. The fee is 10% everywhere. The preprod markets tXAU/tXAG/tUSTB still run the old settings until then.

| Market | Rate a year | `max_ltv_bps` | Threshold | Buyback discount | `oracle_max_age_ms` | Why |
|---|---|---|---|---|---|---|
| lXAU | 6% | 7000 | 8000 | 500 | 96 h | Moves least, most liquid |
| lXAG | 9% | 5500 | 6500 | 800 | 96 h | Moves about twice as much as gold, thin market |
| lBRKB | 7% | 6000 | 7000 | 700 | 96 h | Medium volatility, priced only in New York regular hours (09:30 to 16:00) |

None of the three has a price on weekends (metals close Friday 17:00 to Sunday 18:00 New York, lBRKB Friday 16:00 to Monday 09:30). A price stays usable 96 h, so Friday's close carries a long weekend with a holiday and allowances keep paying; the lower LTVs absorb the gap at the reopen.

### One line per asset per wallet

Decided 2026-12-13. A wallet owns at most one line per collateral asset: one line already holds up to 8 allowances, takes more collateral and changes its limit, and two lines on one asset only split the debt, the health and the liquidation price. The app enforces it (Borrow and Send offer no new line on an asset where the wallet owns one and send it to that line instead). The validator does not: it would need a registry of lines per owner in every transaction, and a second key opens a second line anyway.

### Demo values

lXAU at 2,000 USDrf; demo settings of `synthetic-markets` (8% a year, `max_ltv_bps` 7000, threshold 8000, buyback discount 500), Lintel's fee 100. To be checked in `math.ak` and `quote.test.ts`.

| Step | Result |
|---|---|
| Rosa plans a 1,000 USDrf line at a 50% target | lock 1 lXAU (value 2,000). Stop price 1,428.57, liquidation price 1,250 at full use |
| She opens it with cards mother 500, brother 200, Rosa 300, period 30 days | debt 0 |
| Her mother spends 35 | debt 35; her mother has 465 left this period |
| Her brother spends 190, then 20 more | the 20 fails: 210 is over his 200 |
| 30 days later, no other movement on the pool | debt about 226.48 (225 at 8% for 30 days) |
| Rosa repays 226.48 | debt 0, line open, each card's period restarts on its next spend |
| With 1,000 owed, lXAU falls to 1,400 | spending stops (1,000 > 1 × 1,400 × 70%); nothing is sold |
| lXAU falls to 1,240 | liquidatable (1,000 > 1,240 × 80%): the issuer pays 1,010 (the pool gets 1,000, the reserve 10) and takes 0.854838 lXAU (1,060 / 1,240); Rosa keeps 0.145162 lXAU |

### Transactions

| Transaction | Signed by | Spends | Reference inputs | Checked by |
|---|---|---|---|---|
| Open a line | Owner | The owner's collateral | protocol params, registry node, issuer settings | `market`, CIP-113 core, the token's transfer logic |
| Manage the line | Owner | Line | none | `market` |
| Spend | Card holder | Pool, line | market settings, oracle feed | `market` |
| Repay | Anyone | Pool, line | none | `market` |
| Add collateral | Anyone | Line, vault, the adder's collateral | protocol params, registry nodes, issuer settings | `market`, CIP-113 core, the token's transfer logic |
| Withdraw collateral | Owner | Line, vault | pool, market settings, oracle, protocol params, registry nodes, issuer settings | same |
| Close the line | Owner | Line, vault | protocol params, registry nodes, issuer settings | same |
| Liquidate | The issuer (buyer) | Pool, line, vault | market settings, oracle, protocol params, registry nodes, issuer settings | same |

Spend, Repay and ManageLine move no collateral, so they carry no CIP-113 machinery. Spend is the transaction that runs most, and it is the lightest.

### Invariants

- C1. A line UTxO with a line NFT exists only if an `OpenLine` passed every rule, and the NFT is burned when the line closes or is liquidated.
- C2. Debt grows only by `Spend`, signed by the holder of an unfrozen card on that line, inside that card's period limit and the line's `credit_limit`, and only while the line stays borrowable at a fresh price.
- C3. Collateral leaves a vault only to the owner after the debt is zero, to wherever the owner sends it while the line stays borrowable, or in a liquidation by the issuer, where the owner keeps what is left after the debt, the buyback discount and the fee.
- C4. Only the owner changes cards, limits and collateral withdrawals. A card holder can only spend.
- C5. Repaying needs no settings, no price and no signature.
- C6. A line or vault UTxO holds only its own assets; one action touches one line.
- C7. Rate changes apply to every line from the next pool transaction on, as for loans in `synthetic-markets`; interest already accrued stays.
- C8. The collateral never sits outside the PLB, and never with a holder its issuer has not enabled. Enforced by the CIP-113 core and the token's transfer logic.

### Threat model and assumptions

- **A lost or stolen card** spends up to its remaining period limit before the owner freezes it. The owner's `ManageLine` and the thief's `Spend` both spend the line, so whichever lands first wins; an owner who freezes first stops the card for good.
- **A card holder can be the owner.** That is how an owner draws for themselves.
- **Contention.** Every `Spend`, `Repay`, `Deposit`, `Withdraw`, `Liquidate`, `Sync` and `Collect` of a market spends its one pool UTxO: one per block per market, about one every 20 seconds for every family on that collateral. Two members of one family also collide on their line. This is the main limit of the product. A batcher (requests the operator applies in bulk, as in Liqwid) or several pool UTxOs per market lift it, and both are later work.
- **The owner pays for every card.** A member who overspends inside their limit is the owner's problem, as with a bank's extra card.
- **Price.** A stale price stops `Spend`, `WithdrawCollateral` and `Liquidate`. `Repay`, `AddCollateral`, `ManageLine` and `CloseLine` still work.
- **The token issuer** can stop the market from holding the token by removing it from their KYC list (for our `rwa` module, `holders`). Then no line opens and no collateral is added or withdrawn; spending, repaying, closing and liquidating still work, since none sends collateral to the market. Removing the owner blocks the return of the collateral on close; the line then ends in a liquidation.
- **A token whose third-party logic can seize** could take collateral out of a vault. The operator launches markets only for tokens whose third-party logic is acceptable to providers. Our `rwa` module's always fails.
- **Card holders are pseudonymous.** The chain knows credentials. Who the members are is the owner's business.
- Everything else in the threat model of `synthetic-markets` stands: oracle risk, shared bad debt absorbed first by the reserve, the operator trusted for risk settings.

### Measured

Yaci devnet, `off-chain/src/lending.integration.test.ts`, 2026-12-12. Whole transaction, every redeemer summed (market, PLB, CIP-113 core and the token's transfer logic where collateral moves); the market script is a reference input.

| Transaction | Cards on the line | mem | steps | size (bytes) |
|---|---|---|---|---|
| Spend | 2 | 1,094,813 | 389,108,385 | 1,348 |
| Spend | 1 | 1,042,480 | 372,155,010 | 1,318 |
| OpenLine (with the CIP-113 transfer) | 2 | 1,143,871 | 427,840,783 | 6,075 |
| Liquidate (with the CIP-113 transfer) | 1 | 1,563,735 | 566,973,028 | 6,017 |
| WithdrawCollateral | 2 | 1,737,646 | 633,218,020 | 6,087 |

Spend with `max_cards` cards is not measured yet.

## Part 3: what changes in the code

Audit of branch `synthetic-markets` at `deb5e3f`, read 2026-12-12. The work happens on branch `family-card`, cut from it. `main` at `d30dea7` (per-lender pools, deployed on preprod) is not the base: its `market.ak`, `lending.ts` and frontend are replaced by the branch's.

| File | Today | Change |
|---|---|---|
| `on-chain/lib/stocky/types.ak` | `LoanDatum`; `Action` with `Borrow` | `Card`, `LineDatum`; `Action` as above. `LoanDatum` and `Borrow` go |
| `on-chain/lib/stocky/math.ak` | accrual, borrowable, liquidatable, sale, split | add `card_period(card, period_ms, lower)` and `max_cards`. The rest stands |
| `on-chain/validators/market.ak` `pool_inputs` | every input at the market's payment credential is a pool input | a pool input must also hold the pool NFT, since lines now live at that credential |
| `market.ak` `loan_inputs`, `loan_of`, `loan_output` | the loan at the PLB with its NFT and datum | `line_inputs`, `line_of`, `line_output` at the market address; `vault_inputs`, `vault_output` at the PLB with the id datum and rule 2 |
| `market.ak` `Borrow` | creates a loan with debt | `OpenLine` (no debt, no pool) and `Spend` (debt on an existing line, card rules) |
| `market.ak` `Repay` | a full repayment burns the NFT and returns the collateral | never closes; `CloseLine` does, owner-signed, at zero debt |
| `market.ak` `AddCollateral`, `WithdrawCollateral`, `Liquidate` | on the loan UTxO | on line plus vaults, `vault_in` summed |
| `market.ak` new | | `ManageLine`, `CloseLine` |
| `market.ak` tests (Borrow at `:900`, Repay at `:1260`, collateral at `:1506`, Liquidate after) | loan cases | rewritten as line cases, plus: spend over the card limit, over `credit_limit`, frozen card, wrong signer, period reset, owner-only manage, a vault of another line, a fake line without NFT, a line input counted as pool |
| `on-chain/validators/rwa.ak`, `test_token.ak`, `mock_oracle.ak` | | unchanged |
| `off-chain/src/lending.ts` | loan codecs, Borrow/Repay/collateral/Liquidate builders with the CIP-113 transfer plumbing | `LineDatum`/`Card` codecs; builders `openLine`, `manageLine`, `spend`, `repay`, `addCollateral`, `withdrawCollateral`, `closeLine`, `liquidate`; readers `lines()`, `linesOwnedBy(key)`, `cardsHeldBy(key)`. The CIP-113 plumbing is reused as is for the four actions that move collateral; `spend`, `repay`, `manageLine` skip it |
| `off-chain/src/quote.ts` | loan quote and health | `plan()`, `cardAvailable()`, `stopPrice()`, `liquidationPrice()`, with cases in `quote.test.ts` matching the demo values |
| `off-chain/src/cli.ts` | borrow, repay, collateral, liquidate | `line-open`, `line-manage`, `spend`, `repay`, `collateral-add`, `collateral-take`, `line-close`, `liquidate` |
| `off-chain/src/lending.integration.test.ts` | market round trip | open a line with two cards, spend from each, one over its limit fails, repay, close; a second line liquidated after a price drop |
| `frontend/lib/actions.ts` | views `user`, `provider`, `issuer`, `admin` | `user` keeps one screen: the owner's tasks, then the member's tasks. A member's tasks come from the lines that name the wallet on a card |
| `frontend/lib/market.ts` | loans in the snapshot | lines and their cards in the snapshot |
| `frontend/app/app/session.tsx` | borrow, repay, collateral cards | plan, open line, cards (issue, limit, freeze), spend, statement, repay, collateral, close |
| `deployments/preprod.json` | the lXAU market of the branch | a new market (the script hash changes): new seed, `Create`, reference script. Core, token, issuer settings, market settings and oracle are reused |
| `spec/lending.md` (branch) | the loan protocol | rewritten from this document when the code lands |
| `pitch/brief.md` | borrow against an apartment | the family card |

### The Assets screen (`/app/issuer`)

Added 2026-12-12. The screen manages every asset of the deployment's one issuer; the protocol side is in `spec/lending.md`, *Assets of the issuer*.

| File | Change |
|---|---|
| `off-chain/src/lending.ts` | `derive` builds `issuer.asset(param)` for any asset, `issuer.collateral` for lXAU (its hashes unchanged) and `issuer.catalog`; `assetParam`/`assetFromParam`; readers `assets()`, `supplyOf(asset)`, `heldBy(owner)`; `transferCollateral` and the CIP-113 plumbing take the asset to move |
| `off-chain/src/setup.ts` | `registerRwaParts`, `insertNodeParts` (adds the catalog record) and `mintCollateralParts` take an asset, default lXAU |
| `off-chain/src/cli.ts` | `asset-create <ticker> [decimals]`, `assets`, `asset-mint`, `asset-transfer`; the lXAU commands unchanged |
| `frontend/lib/actions.ts` | issuer tasks: Create an asset, Enable a holder (KYC), then Mint and Transfer per asset. All visible; disabled with "Connect the issuer wallet" unless the wallet's payment key is `issuer.key` |
| `frontend/lib/market.ts` | the snapshot carries the assets with supply and what the wallet holds |
| `frontend/app/app/session.tsx` | the list of assets and the holder list on top; cards for create (two signatures: scripts, then registry and record), mint, transfer |

### Several markets and the Liquidity screen (`/app/provider`)

Added 2026-12-12. One market per collateral token (lXAU, lXAG, lBRKB); the deployment shape is in `spec/lending.md`, *Markets of a deployment*. Manage market covers all of them (next section); My line sends from and repays lines on any market (see *My line: Send money*), its summary still reads the first.

| File | Change |
|---|---|
| `off-chain/src/lending.ts` | `Deployment.markets`, `collateral.param`, `marketsOf(dep)` |
| `off-chain/src/node.ts`, `cli.ts` | `MARKET=<ticker>` picks a market, `writeDeployment` folds it back; `market-add`, `markets`; seeds of every market reserved |
| `frontend/lib/market.ts` | `stockyFor(wallet, market)`; the snapshot carries `markets`: ticker, pool, the wallet's shares |
| `frontend/lib/actions.ts` | provider tasks: Get test USDrf (quiet), Deposit (primary), Withdraw. Deposit needs a pool and USDrf; withdraw needs shares of any market. With no wallet, no task at all: only Connect Lace |
| `frontend/app/app/liquidity.tsx` | the screen: title, the wallet balance with a round "+" (Get test USDrf), two pills Deposit and Withdraw (a disabled one shows its reason below), then one card per market: an illustration of the asset, ticker and name, deposit APY as the hero number, borrow rate, a thin bar with "7% lent · 560 available", and your position when you hold shares. Amounts show at most 2 decimals (`formatShort`). With no wallet the markets show read-only and the connect call to action takes the pills' place |
| `frontend/app/app/session.tsx` | Liquidity draws `liquidity.tsx` instead of the panel and task grid. Deposit and withdraw ask which market (deposit starts on the first, withdraw on the first you hold shares of) |

### Manage market (`/app/admin`)

Added 2026-12-12. Three screens, no task grid: every button sits on what it acts on and opens the existing panel below it, for that market. Reading needs no wallet. Operator actions (update price, change settings, open a market) stay visible and disabled with the reason unless the wallet's key is the market's settings key; Collect needs any wallet. Liquidations are the issuer's (`/app/issuer/buyback`); here they are only listed.

| Route | Shows | Buttons |
|---|---|---|
| `/app/admin` | One column per market: ticker and asset name, price with a fresh or stale dot and its age, lent of the pool with a thin bar, lines · rate · max LTV / liquidation threshold, and one flag (lines past or near the threshold, stale price, else all healthy) | + Open a market: creates the pool of the first market that has none |
| `/app/admin/<ticker>` | Price and its age; in the pool, lent (% of the pool), lines (past, near), deposit APY; every line of the market closest to the threshold first: owner key, collateral locked, owed, LTV bar with ticks at max LTV and the liquidation threshold; rate, fee, max LTV, threshold | Update price, Buybacks (read only: lines past the threshold or past due), Collect the fee, Change the settings |
| `/app/admin/borrowers` | Owed across markets, borrowers, at risk; one row per line owner with a chip per line (ticker, owed, LTV), riskiest owner first; each row opens the market of its riskiest line | |

A line's health is the library's: `ltvBps` and `liquidatable` from `marketView`. Past the max LTV and under the threshold is "near" (spending stops); past the threshold is "past" (can be liquidated).

| File | Change |
|---|---|
| `frontend/lib/market.ts` | each market of the snapshot carries its collateral, settings, price and lines; `scoped(s, market)` gives a panel one market's view; `marketFlag`, `byRisk`, `borrowers`, `ago`, `TICKERS` (pure, tested) |
| `frontend/lib/actions.ts` | the admin task grid goes, with "Show every line" and "Show the latest activity" |
| `frontend/app/app/manage.tsx` | the three screens; an opened panel signs on its market through `MarketIx` |
| `frontend/app/app/admin/[ticker]/page.tsx` | one static page per ticker of the deployment, plus `borrowers` |
| `frontend/app/app/session.tsx` | the price, settings, liquidate, collect and create panels read the market they were opened for; the price panel offers CoinGecko only when the feed has a source |

### My line: Send money (`/app/user`)

Added 2026-12-12. The user thinks "send money now, repay later". With no wallet the screen shows only Connect Lace. Connected, the task row is a pure function of the wallet's state (`frontend/lib/actions.ts`):

| Wallet | Tasks |
|---|---|
| No line, or only allowances on someone's line | Send money |
| Owns a line, owes nothing | Send money, Manage my line (quiet) |
| Its lines owe (summed over every market) | Send money, Repay, Manage my line |

Send money is off, with the reason, only while no market has a pool. Its panel asks the amount (USDrf) and a preprod address ("To my wallet" fills the wallet's own), then **Pay it from**: one row per source, one datum per cell, those unusable now kept visible and disabled with the reason. Order: allowances, then the wallet's lines, then one lock option per market with a pool, cheapest rate first (`sendSources` in `frontend/lib/send.ts`, tested). Every source draws exactly the amount sent.

| Source | Row shows | Signatures |
|---|---|---|
| An allowance on someone else's line | allowance and line, left this month, the owner pays the interest | 1. Send (`Spend`) |
| A line the wallet owns, with its own unfrozen allowance that fits | ticker, can be drawn, rate, owed | 1. Send |
| A line the wallet owns, without that allowance | the same, "adds you first" | 1. Add me to the line, or Raise my allowance (`ManageLine`: a new allowance for the owner's key at the line's limit, or the existing one raised to fit and unfrozen; `selfCards`) 2. Send |
| Lock an asset (one per market) | how much to lock (`planOptions`, 50% target, on the line limit), rate, what the wallet holds, where spending stops and where it is sold | 1. Open the line (`OpenLine`: the limit is the amount, or the one asked if larger, rounded up to a whole dollar plus one (`lineFor`), since with a borrow index above 1 the debt rounds up past the amount drawn; one allowance for the owner at that limit) 2. Send |

Step 2 finds the line step 1 wrote by that transaction's hash. The protocol allows no other path: `Spend` is authorized only by a card's holder, so an owner sends from their own line only through an allowance of their own.

Repay lists every owing line of the wallet, on any market, each with its repayment. Manage my line lists every line the wallet owns, on any market, with its statement, give an allowance, change allowances or the limit, lock more or take out, and close. The summary at the top of the screen is unchanged. "Open a line" and "Pay with my allowance" are no longer tasks: their flows are sources of Send money.

### Order of implementation

1. `types.ak`, `math.ak` (`card_period`), `market.ak` with every action and its tests. `aiken check` green.
2. `quote.ts` and its tests on the demo values.
3. `lending.ts` builders and readers, `cli.ts`.
4. Integration test on the devnet.
5. Deploy the market on preprod; run the CLI round trip there.
6. Frontend: family screen, card screen.
7. Benchmarks: execution units of `Spend` (the hot path) with 1 and with `max_cards` cards; of `OpenLine` and `Liquidate` with the CIP-113 transfer.

## Open decisions

- [INPUT] Base branch: build on `synthetic-markets` (recommended) and merge it into `main`, or port the line onto `main`'s per-lender pools.
- [INPUT] Collateral: `lXAU` (already issued on the branch, oracle-priced) or `STKY-APT` (issued on `main`, priced by its issuer today, which would need an oracle feed).
- [INPUT] First corridor (Australia to Argentina, Chile or Colombia), its local payment partner and the AUD on-ramp.
- [INPUT] The family member's key: created by the app, backed up how, replaced how when a phone is lost. The owner's `ManageLine` already replaces a card's `holder`.
- [INPUT] Debt on spend (recommended) or cards loaded in advance from a loan.
- [INPUT] Monthly statement with a due date and a minimum payment, or open-ended as specified.
- [INPUT] One collateral token per line (specified), or a basket of several tokens behind one line.
- [INPUT] `max_cards`: 8 until `Spend` is benchmarked.
