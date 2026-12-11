# Pledge: collateral that stays with its owner

**Status: proposal.** Nothing here is implemented. It extends [`lending.md`](lending.md), which stays the specification of what runs today.

Today a Borrow moves the collateral into a loan UTxO whose owner is the `market` script: while the loan is open, the registry of `STKY-APT` says the market owns it. This document specifies the alternative: the collateral **stays at its owner's address**, marked as pledged to a loan, and the token's own transfer rule refuses to move it until the loan releases it. It is how a securities depository records a pledge (in Argentina, a *caución* at Caja de Valores): the securities stay in the owner's account, blocked, and the owner keeps collecting their income.

## Why

| | Escrow (today) | Pledge |
|---|---|---|
| Owner of the collateral during the loan | The `market` script | The borrower |
| Income the asset pays to holders (rent, coupons) | Reaches the market | Reaches the borrower, with no extra logic |
| What the token's registry shows | The market | The borrower, with the pledge recorded |
| Legal reading | Transfer of title as security, with no trustee | Pledge over a registered security |
| Moving the pledge (sell with the debt, refinance, substitute) | Take the collateral out and put it back | Rewrite the pledge; the tokens do not move |
| Works with any CIP-113 token | Yes | Only with tokens whose module enforces pledges |

The pledge is what lets the token be the legal register of the asset it represents. Escrow stays as the mode for CIP-113 tokens whose module does not support pledges.

## Legal mapping (Argentina)

Not legal advice. Every reference below is to be confirmed by counsel before it is used in front of a regulator.

| Requirement of a pledge | On-chain counterpart |
|---|---|
| The lien is entered in the register of the security, kept by the issuer or its agent (CCyC art. 1850 for non-certificated securities, to be confirmed) | The `PledgeDatum` on the PLB UTxO. The register is the token itself, governed by the issuer through `rwa` and the issuer settings. |
| Publicity, notice to third parties | The pledge is public on-chain. Doctrine (Jornadas Nacionales de Derecho Civil, Cariló 2026, "Caución de activos digitales") reads an on-chain lock as notice *erga omnes*. |
| The creditor controls the asset (UNIDROIT Principles on Digital Assets and Private Law, 2023: control as the equivalent of possession) | The token's transfer rule refuses any move without the pledgee. Only the pledgee releases or enforces. |
| The debtor stays the owner | The UTxO's stake credential, which CIP-113 reads as the owner, is the borrower's. |
| Out-of-court enforcement agreed in the contract | `Liquidate`: sale to a buyer the issuer enabled, surplus to the owner. |
| Court orders (seizure, freeze) | `rwa_third_party`, restricted to the issuer's enforcer and to orders identified by the hash of the order document. |
| Enforceable against third parties only with a dated instrument that states the amount and identifies the securities (CCyC art. 2222) | Off-chain: the loan agreement. The on-chain pledge gives the date; it does not replace the instrument. |
| The creditor accounts for the sale (CCyC art. 2230) | `LiquidationAccount`, see *Liquidation duties*. |
| In the debtor's insolvency, notice to the court before an out-of-court sale, and accounts within 20 days (Ley 24.522 art. 23) | Insolvency flag and `notice_ref`, see *Liquidation duties*. |
| Successive pledges over the same asset (CCyC art. 2223, with the consent of the creditor who holds it) | Out of scope here. See open questions. |

The asset behind the token must itself be a security the regulator recognises (under CNV RG 1069 and the resolutions after it: a certificate of a financial trust, a corporate bond, a share of a closed-end fund). The pledge makes the token able to carry that asset's register; it does not make an asset a security.

## The interface: `PledgeDatum`

The pledge is published as a datum schema, so wallets, explorers and other protocols can read it without knowing Stocky. This is the only part another protocol needs.

```aiken
pub type PledgeDatum {
  pledgee: Credential,
  pledge_id: ByteArray,
  qty: Int,
  detail: Data,
}
```

| Field | Meaning |
|---|---|
| `pledgee` | The script (or key) that must authorize every spend of this UTxO. For Stocky, `Script(market)`. |
| `pledge_id` | The pledgee's identifier of the obligation. For Stocky, the loan id. |
| `qty` | Units of the token under the pledge. Equal to the token quantity in the UTxO. |
| `detail` | The pledgee's own data. For Stocky, the `LoanDatum`. Other readers ignore it. |

A UTxO is **pledged** if it sits at the PLB, holds the token, and its inline datum parses as a `PledgeDatum`. Anyone can write a `PledgeDatum` on their own tokens; that only restricts themselves. A reader who needs to know the pledge is genuine checks the pledgee's marker: for Stocky, the loan NFT in the same UTxO.

## Token module changes (`rwa`)

### `rwa_transfer`: the pledge rule

Added to the current holders rule:

- P-T1. For every PLB input that holds the token and is pledged, the transaction has a withdrawal (or a signature, for a key) of its `pledgee`.

Inputs that are not pledged follow the current rules unchanged. The rule runs once per transaction, like the whole transfer logic; its cost grows with the number of PLB inputs, which is to be measured (see *Costs*).

### `rwa_issuance`: the rules of the token cannot change under a pledge

In CIP-113 the token's transfer logic and third-party logic can be replaced in its registry node by the token's issuance logic, which is fixed when the token is created. If the issuer could replace `rwa_transfer` with a script that ignores P-T1, every pledge would be released.

- P-I1. `rwa_issuance` rejects any registry-node update that changes the transfer logic or the third-party logic credential of the token.

To change the rules, the issuer issues a new token and holders migrate. This keeps every pledge enforceable for its whole life. To confirm against the core: that the registry-node update transaction exposes the node's input and output to `rwa_issuance`.

### `rwa_third_party`: court orders

Today it always fails. With pledges it becomes the path for court orders, built on the Cardano Foundation's `freeze-and-seize` module where it fits.

```aiken
pub type ThirdPartyAction {
  Seize { order_hash: ByteArray }
  Freeze { order_hash: ByteArray }
  Unfreeze { order_hash: ByteArray }
}
```

- P-3P1. The issuer settings name an `enforcer: Credential` (the issuer, or the PSAV it designates), and the enforcer authorized the transaction.
- P-3P2. **Seize** moves the token to a PLB address whose owner is in `holders` (a wallet held for the court). **Freeze** keeps the token at its owner's address with a frozen marker; `rwa_transfer` refuses to move frozen UTxOs. **Unfreeze** removes the marker.
- P-3P3. Every output carries `order_hash`, the SHA-256 of the order document, as `valuation_ref` does for appraisals.
- P-3P4. **A court order does not erase a pledge.** A pledged input seized or frozen keeps its `PledgeDatum` and the loan NFT in the output. The pledgee can still collect, and the legal priority between the pledge and the seizure is decided off-chain.

## Market changes (`market`)

### Mode

```aiken
pub type CollateralMode {
  Escrow
  Pledge
}
```

`MarketConfig` gains `mode: CollateralMode`. A market lends against one collateral token, so the mode is fixed at launch: `Pledge` only for a token whose module enforces P-T1 and P-I1, which the operator reviews before launching the market.

### The loan in pledge mode

A **pledged loan output** is at `Address(Script(plb), Some(Inline(owner)))`, where `owner` is the stake credential of the collateral being pledged, holds only lovelace, the collateral token and one loan NFT, and has an inline `PledgeDatum` with `pledgee == Script(market)`, `pledge_id == id`, `qty` equal to the collateral and `detail` a `LoanDatum`.

`LoanDatum.borrower_owner` is no longer needed: the owner is always the stake credential of the loan's own address. This also holds after a court seizure moved it.

The market no longer needs to be in `holders`: the collateral never becomes the market's.

### Actions

Same `Action` type. Differences from `lending.md`:

| Action | Escrow (today) | Pledge |
|---|---|---|
| Borrow | Collateral moves to the loan address owned by the market | Collateral stays with its owner; the output is a pledged loan output at the owner's PLB address |
| Pay, partial | Loan output at the loan address | Pledged loan output at the **same address** as the input |
| Pay, full | Collateral returns to `borrower_owner` | Loan NFT burned; the output stays at the same address with no `PledgeDatum`. The tokens never moved. |
| Add collateral | Loan output with more collateral | Pledged loan output, same address, more collateral, `qty` updated |
| Call | Same datum with a deadline | Same, inside `detail` |
| Liquidate | Collateral goes where the liquidator sends it | Same. The surplus goes to `borrower`. |

Every rule of `lending.md` on amounts, health, fees and time is unchanged; only where the collateral sits changes.

### Moving the pledge

What makes the pledge more than a lock. Each is one transaction.

| Move | How | New action |
|---|---|---|
| **Sell the asset with the debt inside** | A buyer pays, part of the price repays the loan in full, the pledge is released and the tokens go to the buyer, in one transaction | None: Pay (full) composed with a transfer |
| **Refinance** | A new loan from another pool repays the old one; the `PledgeDatum` is rewritten to the new loan id and lender, and the tokens do not move | `Refinance`, which combines Borrow and full Pay on the same collateral |
| **Substitute collateral** | Release one pledged UTxO and pledge another, keeping the loan healthy | `Substitute` |
| **Partial release on payment** | Each payment frees the share of collateral it repays | Optional rule on Pay |

## Liquidation duties

These apply to both modes. They come from the law of pledges, not from where the collateral sits. Articles read on 2026-12-11 from the consolidated texts on Infoleg.

### The account of the sale (CCyC art. 2230)

After selling the pledged asset the creditor must account for the sale. Today the borrower's output of a Liquidate carries only the loan id.

```aiken
pub type LiquidationAccount {
  loan_id: ByteArray,
  principal_left: Int,
  interest_left: Int,
  collateral_qty: Int,
  price_num: Int,
  price_den: Int,
  valuation_ref: ByteArray,
  sale: Int,
  to_lender: Int,
  fee: Int,
  surplus: Int,
  notice_ref: Option<ByteArray>,
}
```

- LD1. The output at `borrower_out_ix` always exists and carries a `LiquidationAccount` as inline datum.
- LD2. Every field equals what the validator read or computed: the debt and collateral of the loan input, the price and `valuation_ref` of the issuer settings, and the liquidation split of `lending.md`.

The account is on-chain, in the borrower's hands, and cannot differ from what was paid.

### Notice to the insolvency court (Ley 24.522 arts. 23 and 24)

If the borrower is in insolvency proceedings, a creditor who sells out of court must tell the judge the date and the asset beforehand, or the sale is void, and must file the accounts within 20 days. The judge may suspend the sale for up to 90 days. The chain cannot know a borrower is insolvent, so the rule makes the omission impossible to do silently:

- `LoanDatum` gains `insolvency: Option<ByteArray>`, the SHA-256 of the court filing.
- Two market actions, `Flag { filing_hash }` and `Unflag`, authorized by the `enforcer` of the issuer settings. They change nothing else in the loan.
- LD3. A Liquidate of a flagged loan has `notice_ref == Some(h)`, the SHA-256 of the notice filed with the court. For a loan that is not flagged, `notice_ref == None`.
- A suspension ordered by the judge is a `Freeze` through `rwa_third_party`, lifted by `Unfreeze`.

The validator does not verify that the notice reached the court. It guarantees that a liquidator who was told of the insolvency cannot sell without stating which notice they filed, and that the statement stays on-chain next to the account.

## Invariants

- PL1. A pledged UTxO moves only with its pledgee's authorization, or by a court order through `rwa_third_party`.
- PL2. While a pledge exists, the token's transfer and third-party rules cannot be replaced.
- PL3. A court order keeps the pledge attached to the tokens it moves.
- PL4. During a pledged loan the owner of record is the borrower (or whoever a court order moved it to). The market never owns the collateral.
- PL5. A full payment leaves the collateral at its owner's address, free, in the same transaction that burns the loan NFT.
- PL6. Every liquidation leaves its account with the borrower, and one on a loan flagged as insolvent names the notice given to the court.
- PL7. Every invariant of `lending.md` on debt, health and liquidation holds unchanged.

## Threat model

- **The issuer is trusted less than in escrow mode, and bound more.** P-I1 removes the issuer's power to release pledges by changing the rules. The issuer still controls KYC and price, as today.
- **The enforcer can move pledged tokens** under a court order. P-3P3 and P-3P4 make every use traceable and keep the pledge attached.
- **A frozen UTxO cannot be paid against** if paying needs to spend it. A loan on frozen collateral waits for the court, as a pledge on blocked securities would.
- **False pledges** written by an owner on their own tokens only restrict that owner. Stocky reads only UTxOs carrying its loan NFT.
- **Mixed outputs.** A pledged UTxO holds only the token, the loan NFT and lovelace, so a freeze cannot strand unrelated assets.

## Costs to measure

- The extra cost P-T1 adds to every transfer of the token, pledged or not, as a function of the number of PLB inputs.
- The cost of Borrow, Pay, Add collateral, Call and Liquidate in pledge mode against escrow mode.
- The lovelace a pledged loan output must hold, returned on close.

## Prior art

| Standard | What it has | What it lacks |
|---|---|---|
| ERC-3643 (T-REX) | `freezePartialTokens`, used for pledged collateral; `forcedTransfer` for court orders | The lock is set and lifted by the issuer's agent, not by the credit it secures |
| ERC-7943 (uRWA) | `setFrozenTokens`, `forcedTransfer` | Same |
| CMTAT (CMTA) | Partial freeze, forced transfer, documents (ERC-1643), debt module | Same |
| CIP-113 modules (Cardano Foundation) | `freeze-and-seize`, `kyc-extended` | No pledge module |

The pledge module proposed here is the missing piece: a lock whose release is governed by the obligation it secures, published as a datum any protocol can read. It is a candidate reference module next to `freeze-and-seize` and `kyc-extended`.

## Open questions

- **Successive pledges** over the same tokens, with an order of priority (CCyC art. 2223).
- **Escrow and pledge in one market**, if a market should accept several tokens.
- **Upgrading a token's rules** through a notice period recorded in the issuer settings, as an alternative to P-I1's full immutability.
- **Finality**: how many confirmations make a pledge or a release final for the register.

## Sources

- `cardano-foundation/cip113-programmable-tokens`, `documentation/03-CONTROL-SCOPE-AND-THIRD-PARTY-ACTIONS.md`, read 2026-12-11.
- `cardano-foundation/cip113-programmable-tokens-platform`, `src/modules/freeze-and-seize` and `kyc-extended`, read 2026-12-11.
- `fallen-icarus/cardano-loans`: lender bonds and default-only enforcement, read 2026-12-11.
- `CMTA/CMTAT` README; EIP-3643; EIP-7943.
- Código Civil y Comercial (Ley 26.994) arts. 745, 1850, 2198, 2219, 2221 to 2223, 2229 to 2231, 2582; Ley 24.522 arts. 21, 23, 24, 126, 209, 241; consolidated texts on Infoleg, read 2026-12-11.
- CNV RG 1069/2025 and later resolutions on tokenization; Ley 27.739.
- Schmidt, "Caución de activos digitales: de la posesión a la teoría del control", Jornadas Nacionales de Derecho Civil, Cariló 2026.
- UNIDROIT Principles on Digital Assets and Private Law (2023).
- Press reports (2026-12-10) on the *Ley de Competitividad Financiera* bill: pledges over digital assets and court orders to PSAVs. Bill, not law.
