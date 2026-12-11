# stocky

A dollar lending market on Cardano where tokenized real-world assets are the collateral. The holder of a tokenized asset (a fraction of an apartment) locks it and borrows a dollar stablecoin without selling. Each lender opens their own pool of dollars, sets its rate and term, and is paid directly by the borrowers who draw from it. If the loan is not repaid, or the collateral stops covering the debt, an allow-listed liquidator buys the collateral at a discount and the lender is paid.

Built for the DevEx Hackathon (Input Output and AlwaysTrue), December 10 to 13, 2026. Generated with [cardano-init](https://github.com/input-output-hk/cardano-init) and built with [ContractsLibrary](https://github.com/input-output-hk/contracts-library).

Team: _to be completed_

## Solution

This section is the running log of the design. It is updated in the same commit as the code it describes.

### How it works

- **A market** is one `market` script and two instances of the ContractsLibrary Settings contract. The operator's holds the loan-to-value limit (70%), our fee on interest, the liquidation discount, the grace period after a margin call, the longest term and the list of liquidators. The issuer's holds the collateral price and the list of wallets and scripts allowed to hold the token (KYC). A change to either is proposed on-chain and can be applied only after a delay, so lenders and borrowers see it coming.
- **A pool** is one lender's USDrf locked at the `market` script with a pool NFT. The lender sets its rate, its longest term and the address that receives the payments, and can add, take, change or close it at any time. The shape is FluidTokens' lending v4 (one pool per lender); the code is our own, on ContractsLibrary.
- **A loan** is created when a borrower draws from a pool: the collateral, a CIP-113 token, is locked in a loan UTxO owned by the `market` script and the borrower receives USDrf. The debt, the rate and the due date are fixed in the loan at that moment.
- **Repay**: anyone pays the debt, in parts or at once, straight to the lender's address, and on the last payment the collateral goes back to the borrower. It works whatever the state of the market settings.
- **Liquidate**: when the loan is overdue, or the collateral no longer covers the debt, an allow-listed liquidator pays the discounted value of the collateral. The lender is paid first and the borrower gets what is left.

With the demo values: 100,000 collateral tokens borrow up to 70,000 dollars and repay 73,500. In a liquidation at the same price the liquidator pays 90,000: 73,500 to the lender and 16,500 to the borrower.

### Users

A user is a wallet. Signing in is connecting Lace; there are no accounts. Roles (operator, liquidator) are read from the chain.

### Audit trail

Every action of the protocol is a transaction, and the protocol needs nothing stored anywhere else. Market parameters, price changes, pools, loans, repayments and liquidations can be read from the chain by anyone. Off-chain: the appraisal document (its hash is on-chain), the identity of the people behind the keys, and the legal agreement.

### How ContractsLibrary is used

| Piece | Used for |
|---|---|
| Settings contract (`launchParts`, `proposeParts`, `applyParts`) | Two instances per market: the operator's risk limits and the issuer's price and holders, changed through propose, wait, apply |
| `get_settings_datum` | The validators read the market settings from a reference input |
| `is_authorized` | Pool owner authorization, so a lender can be a key, a multisig or a smart wallet |
| `accept_registration` | The `publish` handler of `market` and of the three `rwa` scripts |
| Composability rules | Validators check only their own UTxOs and the outputs they name by index |

### Design decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-10 | One pool per lender, in the shape of FluidTokens' lending v4, instead of a shared pool with shares | No share accounting and no contention between lenders; each lender sets their own rate. Liqwid's shared pool was the alternative; its contracts are closed |
| 2026-12-10 | One `market` script per market, parameterized by both settings policies | ContractsLibrary warns against reading that policy from a datum; one hash for pools, loans and the collateral owner |
| 2026-12-10 | Any payment at any time, interest first; simple interest for the whole term, fixed at origination | The diagram asks for paying in parts or at the end; no schedule is enforced on-chain |
| 2026-12-10 | Price and KYC published by the token issuer through its own Settings instance | No oracle exists for an asset that does not trade daily; the issuer already decides who may hold the token |
| 2026-12-10 | Test tokens for the collateral and the stablecoin | They stand in for a real RWA token and a real stablecoin on preprod |
| 2026-12-10 | One screen per actor with a button for every task, no chat | Every task is in sight; a task the wallet cannot do yet stays visible, disabled, with the reason, so the same state always shows the same buttons |
| 2026-12-10 | MeshJS for transactions, Blockfrost as provider, Next.js for the frontend | The frontend runs with one command and one provider key |

### Trust assumptions

- The operator is trusted for the price. Every change is public before it applies.
- A market is identified by its settings policy id. The frontend lists only the deployed markets.
- ContractsLibrary v0.2.0 is not audited.

### Status

| Part | State |
|---|---|
| Protocol spec (`spec/lending.md`) | done |
| Validators and tests (`on-chain/`) | done: `market`, `rwa`, `test_token`, 121 tests |
| Transaction library and CLI (`off-chain/`) | planned: still the generated gift-card code, which no longer finds its validators |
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
