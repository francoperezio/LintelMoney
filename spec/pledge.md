# Pledge mode: collateral that stays with its owner

**Status: specified, not implemented.** It extends [`lending.md`](lending.md), which stays the specification of what runs today (escrow mode). Everything in `lending.md` holds here unless this document says otherwise.

In escrow mode a Borrow moves the collateral to a UTxO owned by the `market` script. In pledge mode the collateral **stays at the borrower's own address**, marked with a datum, and the token's own rules refuse to move it without the market. It is how a securities depository records a pledge (a *caución* at Caja de Valores): the securities stay in the owner's account, blocked, and the owner keeps their income.

## Summary of the design

Two things are added, and both are ordinary pieces of Cardano:

1. **A datum**, `PledgeDatum`, on the UTxO that holds the borrower's tokens.
2. **A rule in the token's module** (`rwa`) that reads that datum and refuses to move the tokens without the pledgee.

The loan's state (debt, due date, call deadline) moves out of the collateral UTxO into a UTxO at the market, because the CIP-113 third-party path, which liquidation must use, cannot change a datum (see *Constraints of the CIP-113 core*).

| | Escrow mode (`lending.md`) | Pledge mode |
|---|---|---|
| Collateral sits at | `Address(plb, market)` | `Address(plb, borrower)` |
| Owner of record during the loan | The market | The borrower |
| Loan state and loan NFT | In the collateral UTxO | In a loan UTxO at the market |
| Partial payment, margin call | A CIP-113 transfer | No CIP-113 transfer |
| The market must be in `holders` | Yes | No |
| Works with | Any CIP-113 token | Tokens whose module implements this document |

## Constraints of the CIP-113 core

Read on 2026-12-11 from `cardano-foundation/cip113-programmable-tokens`, `documentation/03-CONTROL-SCOPE-AND-THIRD-PARTY-ACTIONS.md`. They shape every rule below.

- C1. A PLB UTxO is spent through one of two paths. The **owner path** needs the owner's authorization and runs the token's transfer logic. The **third-party path** does not consult the owner and runs the token's third-party logic.
- C2. The owner path does not pin output datums. The third-party path pairs every spent PLB input with an output that keeps its **address, datum and reference script byte for byte**, at least its lovelace, and every token of another policy unchanged.
- C3. In the third-party path the token's quantities may go up or down on each pair, and the total stays inside the paired outputs. So tokens taken from one UTxO land in **another spent PLB input that already held the token**.
- C4. One third-party transaction acts on one token policy.
- C5. The token's transfer and third-party logic can be replaced in its registry node by the token's issuance logic, which never changes.

To confirm on the devnet before building on them: that one transaction uses one path only, that a PLB UTxO left with no programmable token is spent by its owner with no proof, and C3 for a receiving UTxO that is not being seized.

## State

**The pledged UTxO.** At `Address(Script(plb), Some(Inline(owner)))`, where `owner` is the borrower's credential. It holds only lovelace and the collateral token. It is created by Borrow and does not change until it is released or enforced.

```aiken
pub type PledgeDatum {
  pledgee: Credential,
  pledge_id: ByteArray,
}
```

`pledgee` is the script whose withdrawal must be in any transaction that spends the UTxO: `Script(market)`. `pledge_id` is the loan id. This type is the public interface: any wallet or protocol reads a pledge by parsing it. A PLB UTxO is **pledged** if it holds the token and its inline datum parses as a `PledgeDatum`.

**The loan UTxO.** Payment credential `Script(market)`. It holds one loan NFT and lovelace, nothing else.

```aiken
pub type LoanDatum {
  id: ByteArray,
  borrower: Address,
  owner: Credential,
  lender: Address,
  principal_left: Int,
  interest_left: Int,
  due: Int,
  collateral_qty: Int,
  fee_bps: Int,
  lovelace: Int,
  call_deadline: Option<Int>,
  insolvency: Option<Insolvency>,
}

pub type Insolvency {
  filing_ref: ByteArray,
  hold_until: Int,
}
```

`owner` replaces `borrower_owner`: the stake credential of the pledged UTxO. `insolvency` is explained under *Liquidation duties*. A pool and a loan both sit at the market's payment credential and are told apart by their NFT and their datum; `PoolDatum` and `LoanDatum` have different shapes, so one cannot parse as the other.

## Token module (`rwa`)

### Issuer settings

`IssuerAttestation` gains:

| Field | Type | Meaning |
|---|---|---|
| `enforcer` | `Credential` | Who executes court orders: the issuer, or the PSAV it designates |
| `frozen` | `List<Credential>` | Owners whose tokens cannot move by the owner path, by court order |
| `orders` | `List<ByteArray>` | SHA-256 of each order document behind a freeze, in the order they were applied |

Freezing and unfreezing are changes to the issuer settings, staged and applied like a price or a KYC change.

### `rwa_transfer` (owner path)

Added to the holders rule:

- T1. For every PLB input that is pledged, the transaction has a withdrawal of its `pledgee`.
- T2. No PLB input that holds the token has an owner in `frozen`.

### `rwa_third_party` (third-party path)

Today it always fails. Redeemer:

```aiken
pub type ThirdPartyAction {
  Enforce
  Seize { order_ref: ByteArray }
}
```

For both: every PLB output where the token quantity went up has an owner in `holders`. The transfer logic does not run in this path, so KYC is checked here.

- **Enforce**, the pledgee collects. E1: every PLB input where the token quantity went down is pledged. E2: the transaction has a withdrawal of the `pledgee` of each of them. What the pledgee may do is the pledgee's own rule; for Stocky, Liquidate.
- **Seize**, a court order. S1: the `enforcer` authorized the transaction. S2: no PLB input where the token quantity went down is pledged. `order_ref` is the SHA-256 of the order and stays on-chain in the redeemer.

Consequences: a pledged token can be frozen and never seized, which is the priority the law gives a pledge over a later attachment (CCyC arts. 745 and 2582); and a freeze does not stop the pledgee from enforcing, because enforcement does not use the owner path.

### `rwa_issuance`

- I1. It rejects a registry-node update that changes the token's transfer logic or third-party logic credential.

Without I1 the issuer could replace the rules and release every pledge (C5). To change the rules the issuer issues a new token. To confirm: how `rwa_issuance` locates the token's registry node in the transaction.

## Market (`market`)

`MarketConfig` gains `mode: CollateralMode` (`Escrow` or `Pledge`), fixed at launch. The operator launches a `Pledge` market only for a token whose module implements this document.

```aiken
pub type Action {
  Open { pool_out_ix: Int }
  Manage { pool_out_ix: Option<Int> }
  Borrow { amount: Int, term_ms: Int, pool_out_ix: Int, loan_out_ix: Int, pledge_out_ix: Int }
  Pay { amount: Int, next_out_ix: Int, lender_out_ix: Int, treasury_out_ix: Int }
  AddCollateral { loan_out_ix: Int, pledge_out_ix: Int }
  Call { loan_out_ix: Int }
  Release
  Flag { loan_out_ix: Int, insolvency: Option<Insolvency> }
  Liquidate { lender_out_ix: Int, treasury_out_ix: Int, borrower_out_ix: Int, notice_ref: Option<ByteArray> }
}
```

### Rules for every action in pledge mode

1. A pool input is an input at the market's payment credential holding a pool NFT. A loan input is one holding a loan NFT; its datum `id` is the NFT's name.
2. A **loan output** is at the market's payment credential, holds only lovelace and one loan NFT, at least `lovelace` of the datum, an inline `LoanDatum` and no reference script.
3. A **pledged output** for a loan is at `Address(Script(plb), Some(Inline(owner)))`, holds only lovelace and the collateral token, and has the inline datum `PledgeDatum { pledgee: Script(market), pledge_id: id }`.
4. Every pledged input in the transaction whose `pledgee` is the market has `pledge_id` equal to the id of the loan the action is on, and sits at that loan's `owner`. Actions with no loan input have no such input.
5. Rules 3, 6 and 7 of `lending.md` (mint, id datum on payment outputs, validity range) apply unchanged.

### Actions

Amounts, health, fees, time and the liquidation split are those of `lending.md`. Only what differs is stated.

| Action | Path for the collateral | Signed by |
|---|---|---|
| Borrow | Owner | Borrower |
| Pay, partial | None | Anyone |
| Pay, full, with release | Owner | Borrower |
| Pay, full, without release | None | Anyone |
| Add collateral | Owner | Borrower |
| Call | None | Anyone |
| Release | Owner | Borrower |
| Flag | None | Enforcer |
| Liquidate | Third party (`Enforce`) | Buyer (the issuer) |

**Borrow.** As in `lending.md`, and: the output at `loan_out_ix` is a loan output with `owner` set and `insolvency == None`; the output at `pledge_out_ix` is a pledged output for it holding exactly `collateral_qty`. The borrower's signature is required by the core, as owner of the tokens being pledged.

**Pay.** Rules 1 to 3 of `lending.md`. Then:
- `amount < debt`: the output at `next_out_ix` is a loan output with the same datum except the reduced `principal_left` and `interest_left`. No pledged input.
- `amount == debt` and no pledged input: the same, with both at zero. The collateral stays pledged until a Release.
- `amount == debt` and the loan's pledged input is spent: the loan NFT is burned and there is no loan output. The collateral goes wherever the owner sends it; `rwa_transfer` keeps it with enabled holders. This is also how an owner **sells the asset with the debt inside**: the buyer's payment repays the loan and the tokens go to the buyer in one transaction.
- `call_deadline` follows rule 6 of `lending.md`.

**Add collateral.** The loan's pledged input is spent. The output at `pledge_out_ix` is a pledged output for the loan with more collateral than the input. The output at `loan_out_ix` is a loan output with the same datum except `collateral_qty`, equal to the new quantity. `call_deadline` follows rule 6.

**Call.** As in `lending.md`, on the loan output. No pledged input.

**Release.** One loan input with `principal_left == 0` and `interest_left == 0`. The loan NFT is burned, no loan output. The pledged input goes wherever the owner sends it.

**Flag.** The `enforcer` of the issuer settings authorized the transaction. The output at `loan_out_ix` is a loan output with the same value and datum except `insolvency`.

**Liquidate.** Rules 1 to 7 of `lending.md`, and:
1. The loan's pledged input is spent and its paired output holds none of the collateral token. The core keeps that output at the owner's address with its lovelace.
2. If `insolvency` is `Some`, `lower > hold_until` and `notice_ref` is `Some`. Otherwise `notice_ref` is `None`.
3. The output at `borrower_out_ix` carries a `LiquidationAccount` (below) instead of the bare loan id.

By C3 the buyer receives the taken collateral in a PLB UTxO of its own that already holds the token and is spent in the same transaction. The issuer keeps one for this. The rest of the collateral stays in the owner's UTxO.

## Liquidation duties

They come from the law of pledges and apply to escrow mode too.

**The account of the sale (CCyC art. 2230).**

```aiken
pub type LiquidationAccount {
  loan_id: ByteArray,
  principal_left: Int,
  interest_left: Int,
  collateral_qty: Int,
  price_num: Int,
  price_den: Int,
  valuation_ref: ByteArray,
  discount_bps: Int,
  fee_bps: Int,
  taken: Int,
  to_lender: Int,
  fee: Int,
  returned: Int,
  notice_ref: Option<ByteArray>,
}
```

`taken`, `to_lender` and `fee` are `seize`'s; `returned` is `collateral_qty - taken`, the token left to the owner. Every field equals what the validator read or computed. The account stays on-chain with the borrower and cannot differ from what was paid.

**Notice to the insolvency court (Ley 24.522 arts. 23 and 24).** A creditor who sells out of court must tell the judge beforehand, or the sale is void, and file the accounts within 20 days; the judge may suspend the sale for up to 90 days. The chain cannot know a borrower is insolvent. The enforcer flags the loan with the hash of the filing and, if the judge suspended the sale, the time until which it is held. A flagged loan is liquidated only after `hold_until` and only stating the hash of the notice filed. The validator does not verify the notice reached the court; it makes the omission impossible to do silently.

## Invariants

- PL1. Pledged tokens move only in a transaction the market authorized: a release after the debt is zero, more collateral, or a liquidation.
- PL2. The market never owns the collateral. The owner of record is the borrower until a liquidation.
- PL3. A court order can freeze pledged tokens and cannot seize them. A freeze does not stop a liquidation.
- PL4. The token's transfer and third-party rules cannot be replaced.
- PL5. Partial payments and calls move no collateral and need no issuer settings beyond what `lending.md` already asks.
- PL6. Every liquidation leaves its account with the borrower, and one on a flagged loan names the notice given to the court.
- PL7. I1, I2, I4 to I9 of `lending.md` hold. I3 becomes: collateral is freed to its owner when the debt is zero, or taken in a liquidation that pays the lender and Lintel's fee and leaves the owner the token not taken. I10 holds, and the collateral never sits with the market.

## Threat model

- **The enforcer** can freeze any owner and seize unpledged tokens. Every use names an order document. It cannot take pledged tokens.
- **A frozen owner** cannot release or add collateral. Anyone can still pay the debt, and the loan can still be liquidated.
- **The issuer** keeps price and KYC, as today, and loses the power to change the token's rules (I1).
- **Pledges nobody asked for.** Anyone can write a `PledgeDatum` naming the market on tokens they send to a borrower's address. Those tokens are released only in a transaction on that loan (rule 4): the full Pay with release, the Release, or the Liquidate. Sent to a loan that is already closed, they stay there.
- **The buyer needs a receiving UTxO** that already holds the token (C3).
- **After a liquidation** the borrower's UTxO remains with its lovelace and no token; the borrower spends it as owner.
- **The loan agreement stays off-chain.** The pledge is enforceable against third parties only with a dated instrument stating the amount and the securities (CCyC art. 2222). The chain gives the date; it does not replace the instrument.

## Legal mapping (Argentina)

Not legal advice. Articles read on 2026-12-11 from the consolidated texts on Infoleg; their application to a token is for counsel to confirm.

| Law | On-chain |
|---|---|
| Liens, attachments and precautionary measures on non-certificated securities are made by entries in the register kept by the issuer or on its behalf, effective against third parties from then (CCyC art. 1850) | `PledgeDatum` on the token; `frozen` in the issuer settings |
| A pledge of securities follows the rules of the pledge of things (art. 2231); a clause letting the creditor take the asset outside the legal ways of enforcement is void (art. 2198) | Liquidate takes only token worth the debt, the buyback discount and the fee, and leaves the rest with the owner; nobody keeps the whole collateral for the debt |
| Out-of-court sale by an agreed procedure, or at the valuation of an agreed expert (art. 2229) | Liquidate at the published valuation, bought back by the issuer named in the market |
| The creditor accounts for the sale (art. 2230) | `LiquidationAccount` |
| A pledge has a special privilege on the asset (art. 2582 e); an attachment only ranks against unsecured creditors (art. 745) | Pledged tokens are frozen, never seized |
| An attached asset held by a third party: the holder is notified and answers if it lets the asset go (CPCCN art. 533) | The enforcer freezes the owner |
| Insolvency: enforcement of security continues (Ley 24.522 art. 21); notice before an out-of-court sale and accounts in 20 days (art. 23); suspension up to 90 days (art. 24) | `Flag`, `hold_until`, `notice_ref` |

The asset behind the token must itself be a security the regulator recognises (CNV RG 1069 and later). The pledge lets the token carry that security's register; it does not make an asset a security.

## Order of implementation

1. `rwa`: `PledgeDatum`, T1, `Enforce`, with unit tests. Confirm the three points listed under *Constraints* on the devnet.
2. `market`: `mode`, the loan UTxO at the market, Borrow, Pay, Release, Liquidate with `LiquidationAccount`.
3. `market`: Add collateral, Call.
4. `rwa`: `enforcer`, `frozen`, `orders`, T2, `Seize`. `market`: Flag.
5. `rwa_issuance`: I1.
6. Off-chain builders and the frontend, per action.
7. Benchmarks: every action in both modes, and a plain transfer of the token with and without T1 and T2.

## Later

- **Refinance**: a new loan from another pool repays the old one and the pledged UTxO is re-created under the new loan id, in one transaction signed by the borrower.
- **Substitute collateral** and **partial release on payment**.
- **Adjudication to the lender** at the published valuation (CCyC art. 2229 a), for when the issuer has no USDrf.
- **Successive pledges** (CCyC art. 2223).
- **Escrow and pledge in one market.**

## Prior art

ERC-3643, ERC-7943 and CMTAT have a partial freeze the issuer's agent sets and lifts, and a forced transfer. The Cardano Foundation's CIP-113 modules have `freeze-and-seize` and `kyc-extended`. None has a lock released by the obligation it secures; that is this module.

## Sources

- `cardano-foundation/cip113-programmable-tokens`, `documentation/03-CONTROL-SCOPE-AND-THIRD-PARTY-ACTIONS.md`; `cip113-programmable-tokens-platform`, `src/modules/freeze-and-seize`. Read 2026-12-11.
- Código Civil y Comercial (Ley 26.994), Ley 24.522 and Código Procesal Civil y Comercial de la Nación, consolidated texts on Infoleg. Read 2026-12-11.
- CNV RG 1069/2025 and later resolutions; Ley 27.739.
- Schmidt, "Caución de activos digitales", Jornadas Nacionales de Derecho Civil, Cariló 2026. UNIDROIT Principles on Digital Assets and Private Law (2023).
- `CMTA/CMTAT` README; EIP-3643; EIP-7943. `fallen-icarus/cardano-loans`.
