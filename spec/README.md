# Protocol specification

This folder holds the **specification** of stocky: what the protocol
does and why it is safe, written as plain text (Markdown) for people to read.
Nothing in it is executed or built.

Use it to design a change before writing validators, and to review changes
against: if the code and the spec disagree, one of them is wrong.

## Conventions

- One document per protocol or feature (e.g. `lending.md`). Add new ones next
  to it and list them below.
- Each document describes **actors**, **assets**, **validators** (parameters,
  datum, redeemer, and the rules they enforce), **transactions** (inputs,
  outputs, mint), and the **invariants** the protocol must keep.
- Keep the spec in step with the code: a pull request that changes a validator
  updates its spec in the same change.
- Formal, machine-checked specifications belong to the formal-methods
  component, not here. This folder is the human-readable source of intent.

## Documents

- [`lending.md`](lending.md): the Stocky lending protocol: lender pools, loans
  with CIP-113 collateral, the `market` validator and the `rwa` token module.
- [`pledge.md`](pledge.md): pledge mode, specified and not implemented. Collateral that stays at its owner's
  address, pledged to the loan through the token's transfer rule, plus court
  orders through `rwa_third_party`.
- [`rates.md`](rates.md): proposal. Rate agents: a lender agent that reprices
  its pool inside a mandate, a borrower agent that plans the cheapest loan, and
  an auction where lender agents bid the rate down.
