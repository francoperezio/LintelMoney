# stocky

A dollar lending market on Cardano where tokenized real-world assets are the collateral. The holder of a tokenized asset (a fraction of an apartment) locks it and borrows a dollar stablecoin without selling. Lenders post dollar offers and earn a fixed interest. If the loan is not repaid, or the collateral stops covering the debt, an allow-listed liquidator buys the collateral at a discount and the lender is paid.

Built for the DevEx Hackathon (Input Output and AlwaysTrue), December 10 to 13, 2026. Generated with [cardano-init](https://github.com/input-output-hk/cardano-init) and built with [ContractsLibrary](https://github.com/input-output-hk/contracts-library).

Team: _to be completed_

## Solution

This section is the running log of the design. It is updated in the same commit as the code it describes.

### How it works

- **A market** is one instance of the ContractsLibrary Settings contract. Its UTxO holds the accepted collateral, the stablecoin, the collateral price, the loan-to-value limit (70%), the liquidation threshold and discount, the interest, the term and the list of liquidators. A change to any of them is proposed on-chain and can be applied only after a delay, so lenders and borrowers see it coming.
- **An offer** is a lender's stablecoin locked at the `offer` script. The lender can cancel it at any time.
- **A loan** is created when a borrower takes an offer: the collateral is locked at the `loan` script and the borrower receives the stablecoin. The debt and the due date are fixed in the loan at that moment.
- **Repay**: anyone pays the debt to the lender and the collateral goes back to the borrower. It works whatever the state of the market settings.
- **Liquidate**: when the loan is overdue, or the collateral no longer covers the debt, an allow-listed liquidator pays the discounted value of the collateral. The lender is paid first and the borrower gets what is left.

With the demo values: 100,000 collateral tokens borrow up to 70,000 dollars and repay 73,500. In a liquidation at the same price the liquidator pays 90,000: 73,500 to the lender and 16,500 to the borrower.

### Users

A user is a wallet. Signing in is connecting Lace; there are no accounts. Roles (operator, liquidator) are read from the chain.

### Audit trail

Every action of the protocol is a transaction, and the protocol needs nothing stored anywhere else. Market parameters, price changes, offers, loans, repayments and liquidations can be read from the chain by anyone. Off-chain: the appraisal document (its hash is on-chain), the identity of the people behind the keys, and the legal agreement.

### How ContractsLibrary is used

| Piece | Used for |
|---|---|
| Settings contract (`launchParts`, `proposeParts`, `applyParts`) | One instance per market: parameters and price, changed through propose, wait, apply |
| `get_settings_datum` | The validators read the market settings from a reference input |
| `is_authorized` | Lender authorization, so a lender can be a key, a multisig or a smart wallet |
| Composability rules | Validators check only their own UTxOs and the outputs they name by index |

### Design decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-10 | Offers, one UTxO per lender deposit, instead of a shared pool | No shared state: fewer rules, no contention between users |
| 2026-12-10 | One `loan` and `offer` script per market, parameterized by the settings policy | ContractsLibrary warns against reading that policy from a datum |
| 2026-12-10 | Single repayment at maturity, flat interest for the term | The smallest complete loan |
| 2026-12-10 | Price set by the market operator through the Settings flow | No oracle exists for an asset that does not trade daily |
| 2026-12-10 | Test tokens for the collateral and the stablecoin | They stand in for a real RWA token and a real stablecoin on preprod |
| 2026-12-10 | The app is a chat with the recommended actions under it; the actions follow the wallet state, never the model | The same state always offers the same actions, and the app works with the chat off |
| 2026-12-10 | MeshJS for transactions, Blockfrost as provider, Next.js for the frontend | The frontend runs with one command and one provider key |

### Trust assumptions

- The operator is trusted for the price. Every change is public before it applies.
- A market is identified by its settings policy id. The frontend lists only the deployed markets.
- ContractsLibrary v0.2.0 is not audited.

### Status

| Part | State |
|---|---|
| Protocol spec (`spec/lending.md`) | planned |
| Validators and tests (`on-chain/`) | planned |
| Transaction library and CLI (`off-chain/`) | planned |
| End-to-end tests on the devnet | planned |
| Frontend with Lace (`frontend/`) | in progress: landing, agent screen at `/app`, wallet assets from Lace. Protocol actions are shown and disabled until the market is deployed |
| Chat inside the frontend | in progress: shows and queries the wallet's assets, proposes actions |
| Preprod deployment | planned |

### Deployed on preprod

Not deployed yet. Script addresses and policy IDs go here.

## Architecture

```
stocky/
├── Justfile                    # Task orchestration
├── AGENTS.md                   # Guidance for AI coding agents (CLAUDE.md imports it)
├── on-chain/                   # Aiken
├── off-chain/                  # MeshJS (TypeScript)
├── devnet/                     # Yaci DevKit (TypeScript)
├── frontend/                   # Next.js: landing and the agent screen
├── pitch/                      # Product brief
├── blueprint/                  # CIP-57 Plutus blueprint (drop or build plutus.json here)
├── spec/                       # Protocol specification (plain Markdown)
└── README.md
```

## Quick Start

```bash
just build    # Build all components (on-chain first, so the blueprint exists)
just test     # Build the blueprint, then run every component's tests in order
just clean    # Remove build artifacts
just frontend # Run the app on http://localhost:3000
```

## Development

`build`, `test`, and `clean` run from the top level. Some components also expose a long-running `dev` — a watch mode, a local devnet, or a REPL. Not every component has one (it's optional), so check with `just -f <dir>/Justfile --list` and run it directly, e.g. `just -f <dir>/Justfile dev`.

When a component provisions a local devnet, its `dev` writes the connection details into `.env` and the off-chain component connects to it automatically; with no local devnet it falls back to Demeter's Blockfrost-compatible API (needs `DEMETER_API_KEY`). You never wire this by hand — it follows the presence of `INDEXER_URL` in `.env`.

## On-chain: Aiken

The `on-chain/` directory contains the smart contract logic written in Aiken.

```bash
just build-on-chain
just test-on-chain
```

## Off-chain: MeshJS

The `off-chain/` directory contains the transaction building and submission logic written in TypeScript.

```bash
just build-off-chain
just test-off-chain
```

## Devnet: Yaci DevKit

The `devnet/` directory runs a local throwaway chain via Yaci DevKit. `just test-integration` spins it up, runs an integration smoke test, and tears it down; `just -f devnet/Justfile dev` starts a persistent devnet that off-chain components connect to automatically (via `.env`).

```bash
just test-integration
```

## Network

The active network is controlled by a single variable — `CARDANO_NETWORK` in [`.env`](.env) — which every component reads at runtime. This project is generated for **preview**:

```bash
CARDANO_NETWORK=preview
```
To target a different network, edit that one line to `preview`, `preprod`, or `mainnet` and re-run your component's `just` task. Public networks also require a [Demeter](https://demeter.run) API key for that network (`DEMETER_API_KEY`) — set it alongside `CARDANO_NETWORK` in `.env`.
