# Rate agents: one market where agents set the price of USDrf

**Status: proposal.** Nothing here is implemented. It builds on [`lending.md`](lending.md), which stays the specification of what runs today.

Each pool already carries its own `rate_bps_year`, and a pool's `owner` can be a script. So the set of open pools is an order book of rates, and an agent can manage a pool without holding the lender's key. This document puts one agent on each side of that book: a **lender agent** that keeps its pool's rate as high as the market pays, and a **borrower agent** that finds the cheapest way to fund a need. They meet in a **rate auction**: the borrower states a need with a ceiling, the lender agents bid the rate down, the winner sets its pool, and the borrower draws from it.

The borrower pays less than the posted rate. The lender places USDrf that was sitting idle, at the best rate its floor allows. The operator's fee is a share of interest, so it grows with volume.

## What the current protocol allows and what it does not

| Fact of `lending.md` | Consequence for the agents |
|---|---|
| The rate lives in `PoolDatum.rate_bps_year` and `Manage` changes it | A lender agent reprices with one `Manage`. No validator change. |
| `owner: Credential`, checked with `is_authorized` | The owner can be a mandate script that lets the agent reprice and nothing else. |
| A Borrow spends exactly one pool, and a transaction holds one loan (I7) | Funding from several pools means several Borrows, each with its own part of the collateral. |
| `interest_left` is fixed in full at origination (I9) | Paying early saves nothing, so refinancing to a cheaper pool does not lower the cost. A borrower agent saves by borrowing short and rolling over instead. |
| Anyone can borrow from any pool | A pool repriced for one borrower can be taken by another first. See *Reservation*. |

## Actors

| Actor | Runs | Signs |
|---|---|---|
| Lender | Gives the mandate, funds the pool | Open, add or take USDrf, change the mandate, close |
| Lender agent | Reprices the pool inside the mandate, bids in auctions | `Manage` that changes only `rate_bps_year` and `max_term_ms`, through the mandate script |
| Borrower | States the need and approves the plan | Every Borrow (the borrower signs as owner of the collateral, as today) |
| Borrower agent | Reads the book, runs the auction, builds the plan | Nothing on-chain |

The borrower agent never holds a key: every loan still needs the borrower's signature, so the agent proposes and the borrower approves.

## The lender agent

### The mandate

```aiken
pub type Mandate {
  lender: VerificationKeyHash,
  agent: VerificationKeyHash,
  floor_bps: Int,
  ceil_bps: Int,
  max_term_ms: Int,
}
```

`mandate(m: Mandate)` is a withdraw-zero script used as the pool's `owner` (`Script(mandate)`). Its stake credential is registered once, as with the market. It authorizes a transaction if either:

1. `m.lender` signed. The lender keeps full control: add, take, close, change anything.
2. `m.agent` signed, and the transaction is a `Manage { pool_out_ix: Some(ix) }` whose pool output differs from the pool input only in `rate_bps_year` and `max_term_ms`, with `floor_bps <= rate_bps_year <= ceil_bps` and `max_term_ms <= m.max_term_ms`. Same address, same value, same `owner`, same `repay_to`.

The agent key can be hot. The worst it can do is set the rate anywhere between the lender's floor and ceiling. It cannot move USDrf, close the pool or redirect payments.

One mandate script per lender (the parameter differs, so the hash differs). Changing the bounds is a `Manage` signed by the lender that moves the pool to a new `owner`.

### Repricing

The agent reprices on a timer and whenever the book changes. Pure functions next to `quote.ts`, so they are tested like the rest of the formulas.

| Situation | New rate |
|---|---|
| Another pool with cash is cheaper and can fund the same terms | `max(floor, best_other - step)` |
| This pool is the cheapest | `min(ceil, next_best - step)`: raise toward the next pool without losing the first place |
| No other pool has cash | `ceil` |
| The pool has no cash | unchanged; nothing to sell |

`step` is 5 bps. A reprice is a transaction with a fee, so the agent skips changes under `min_move_bps` (25 bps by default).

## The borrower agent

### The plan

Given a need (amount, term, collateral) the agent reads every pool UTxO with a pool NFT and builds the cheapest plan that is valid under the rules of Borrow:

1. **One pool**, if one has the cash and the term: the cheapest such pool.
2. **Several pools**, cheapest first, each loan with the share of collateral it needs to be healthy at `max_ltv_bps`. One Borrow per pool, signed in sequence. The blended rate and the total interest are shown before signing.
3. **Short and rolled**, if the borrower is not sure how long they need the money: borrow for the shortest term that covers the known need and roll over at the end. Interest is proportional to the term, and today an early payment does not refund it.

### The auction

When the book's best rate is above what the borrower wants to pay, the agent opens an auction:

```
need:     66,000 USDrf, 180 days, 100,000 STKY-APT, ceiling 10.00%
window:   60 seconds
```

1. The need is posted where lender agents listen. For the demo, the app's own message bus. Later, transaction metadata (label 674, `["stocky", "rfq", ...]`), which every agent can read from the chain without trusting the app.
2. Each lender agent whose pool has the cash and the term bids its current lowest acceptable rate, then bids `step` lower each time it is beaten, never below its floor.
3. When the window closes, the best bid wins. Its agent reprices the pool to the winning rate with a `Manage`.
4. The borrower agent builds the Borrow from that pool and the borrower signs.
5. If no bid is under the ceiling, nothing happens and the borrower sees the best bid.

Every bid is shown in the actor's thread, so the demo shows two agents bargaining and the result landing on-chain.

### Reservation

Between step 3 and step 4, any borrower can draw from the repriced pool. Two ways to close the gap:

- **Today, no change:** the winning agent opens a fresh pool with exactly the auctioned amount at the winning rate, instead of lowering its main pool. Another borrower can still take it, but only for that amount, at that rate, and only during the seconds before the Borrow lands. The agent closes the fresh pool if the Borrow does not come.
- **Validator change:** add `reserved_for: Option<Credential>` to `PoolDatum`. Borrow then requires the loan's `borrower_owner` to equal it when it is `Some`. The lender agent sets it with the winning rate; the mandate allows changing it. This makes the auction binding and closes the race.

## Worked example

Demo values of `lending.md`: price 1, `max_ltv_bps` 7000, `fee_bps` 1000. Two pools:

| Pool | Cash | Posted rate | Mandate floor |
|---|---|---|---|
| A | 100,000 | 12.00% | 8.00% |
| B | 70,000 | 11.00% | 9.50% |

The borrower needs 66,000 USDrf for 180 days against 100,000 `STKY-APT`, ceiling 10.00%. Both pools have the cash and the term.

| Step | Result |
|---|---|
| Posted rate of A | interest 3,905.753425 |
| Best posted rate (B) | interest 3,580.273973, still above the ceiling: the agent opens an auction |
| Auction | both open at 10.00% and undercut each other by 5 bps. B stops at its floor, 9.50%. A bids 9.45% and wins |
| Interest at 9.45%, 180 days | 3,075.780822 (rounded up), debt 69,075.780822, under the 70,000 limit |
| Saving for the borrower | 829.972603 against A's posted rate |
| Lender A | 9.45% on 66,000 that had no borrower at 12% |
| Treasury | 307.578082 when the debt is paid |

The 9.45% line is the case the demo should show: competition between agents moves the price, not the lender's goodwill.

## Invariants added

- R1. A lender agent's key can change only `rate_bps_year` and `max_term_ms` of its pool, and only inside its mandate.
- R2. The lender's key can always override the agent: take the cash, close the pool, change the mandate.
- R3. No loan exists without the borrower's signature. The borrower agent proposes; it never signs.
- R4. Every invariant of `lending.md` holds unchanged. With `reserved_for`, I5 reads: a Borrow leaves the pool's datum unchanged and, when the pool is reserved, the loan's `borrower_owner` is the reserved credential.

## Threat model

- **A compromised agent key** can sell the lender's cash at the floor until the lender notices. The floor is the lender's own number, so the loss is bounded by what the lender already accepted.
- **Collusion between lender agents** can keep rates high. Anyone can open a pool, so a new lender with a lower floor breaks it.
- **Spam bids or fake needs** cost the lender agents a reprice transaction. They reprice only for needs backed by collateral the borrower already holds, read from the chain before bidding.
- **The race before reservation** is described above. Without `reserved_for`, the auction is a best-effort price, not a binding one.
- **Repricing costs fees.** The `min_move_bps` threshold keeps an agent from paying more in fees than it gains in rate.

## Left out

- Accrued interest by time, which would make refinancing and early payment worth something. It changes Borrow and Pay and their formulas, and belongs in its own proposal.
- Borrowing elsewhere to lend here (carry across protocols), and moving idle USDrf to another protocol while it waits: they need integrations outside this market.
- Pricing by borrower risk (payment history, LTV asked). The auction already prices a low-LTV need lower, since every lender sees the collateral before bidding.

## Open questions

- Does the auction run in the app for the demo and on-chain metadata later, or on-chain from the start?
- Is `reserved_for` worth a validator change before the demo, or does the fresh-pool approach show enough?
- Who runs the lender agents in the demo: one process with several mandates, or one per lender?
