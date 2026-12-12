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

- [`card.md`](card.md): **current direction, takes priority over the rest.**
  The family card for migrants: an owner locks CIP-113 collateral once, gets a
  USDrf credit line, and issues cards that spend from it. Product, protocol
  and the code changes it needs.
- [`lending.md`](lending.md): the Stocky protocol as implemented: one isolated
  market per collateral token, a shared USDrf pool with share tokens, credit
  lines whose cards (allowances, in the product) draw from the pool on a
  borrow index, CIP-113 collateral in vaults priced by an oracle feed.
- [`pledge.md`](pledge.md): history. Pledge mode for the earlier per-lender
  protocol: collateral that stays at its owner's address. Not implemented.
- [`rates.md`](rates.md): proposal for the earlier per-lender protocol. Rate
  agents: a lender agent that reprices its pool inside a mandate, a borrower
  agent that plans the cheapest loan, and an auction where lender agents bid
  the rate down. Not implemented.
