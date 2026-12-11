# stocky

A dollar lending market on Cardano with synthetic assets as collateral. We create one market per synthetic asset (the demo uses tXAU, a test stand-in for tokenized gold). Providers deposit a dollar stablecoin (USDrf) into the market's single pool and receive shares of it; holders of the asset lock it and borrow from the pool without selling. Loans have no due date: they stay open until they are repaid, or until the price falls far enough that an approved buyer liquidates the collateral at a discount.

Built for the DevEx Hackathon (Input Output and AlwaysTrue), December 10 to 13, 2026. Generated with [cardano-init](https://github.com/input-output-hk/cardano-init) and built with [ContractsLibrary](https://github.com/input-output-hk/contracts-library).

Team: _to be completed_

## Solution

This section is the running log of the design. It is updated in the same commit as the code it describes. The protocol is specified in [`spec/lending.md`](spec/lending.md).

### How it works

- **A market** is one `market` script, one pool and one ContractsLibrary Settings instance, created only by the operator. The settings hold the rate, our fee on interest, the borrow limit (`max_ltv_bps`, 70%), the liquidation line (`liquidation_threshold_bps`, 80%), the liquidation discount (5%), the oracle feed and its maximum age. A change is proposed on-chain and can be applied only after a delay.
- **The pool** is the market's USDrf locked at the `market` script with a pool NFT. Its datum carries the total shares, the borrowed amount (normalized by the borrow index), the reserve and the index. Providers deposit and receive the market's share token; share value = (cash + borrowed) / shares. Every market is seeded at creation with a deposit that is never withdrawn.
- **The rate** accrues through a borrow index (Aave and Compound style). When the operator changes it, every open loan pays the new rate from that moment; interest already accrued stays. `fee_bps` of the interest goes to the reserve, which the treasury collects and which absorbs bad debt first.
- **A loan** locks the collateral, a CIP-113 token with KYC, in a loan UTxO at the PLB address owned by the `market` script, and the borrower receives USDrf up to the borrow limit. The borrower can repay in parts, add collateral, or take collateral back while under the limit.
- **Liquidate**: above the liquidation line, any buyer the issuer approved pays the discounted value of all the collateral. The pool is paid the debt; the borrower gets what is left; a shortfall hits the reserve, then the share value.
- **The price** comes from an oracle feed in Charli3's datum format, read as a reference input with a maximum age. On preprod the feed is ours (a mock published from CoinGecko); a real feed is a settings change.

With the demo values: 50 tXAU at 2,000 borrow up to 70,000. A 60,000 loan owes 64,800 a year later at 8%; the loan can be liquidated once the price falls below 1,620.

### Users

A user is a wallet. Signing in is connecting Lace; there are no accounts. Roles (operator, issuer, approved holder) are read from the chain.

### Audit trail

Every action of the protocol is a transaction, and the protocol needs nothing stored anywhere else. Rates, risk settings, prices, deposits, loans, repayments and liquidations can be read from the chain by anyone. Off-chain: the identity of the people behind the keys and the legal agreement.

### How ContractsLibrary is used

| Piece | Used for |
|---|---|
| Settings contract (`launchParts`, `proposeParts`, `applyParts`) | Two instances: each market's rate and risk, and the issuer's KYC holders, changed through propose, wait, apply |
| `get_settings_datum` | The validators read the settings from a reference input |
| `is_authorized` | Loan owner authorization, so a borrower can be a key, a multisig or a smart wallet |
| `accept_registration` | The `publish` handler of `market` and of the three `rwa` scripts |
| Composability rules | Validators check only their own UTxOs and the outputs they name by index |

### Design decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-11 | Operator-created markets, one per synthetic, each with one shared pool and a share token | Isolated risk per asset; providers do not pick lenders; the model the redesign asked for. Replaces the per-lender pools of 2026-12-10 |
| 2026-12-11 | Borrow index with an operator-set rate, open-ended loans | A rate change reaches every open loan without touching each one; no due dates to chase |
| 2026-12-11 | A borrow limit and a liquidation line, no margin call or grace period | Two numbers are easier to reason about; liquidation is open to every approved buyer |
| 2026-12-11 | Mock oracle in Charli3's GenericData format | One reference input and a map lookup to verify on-chain; Orcfax needs a fact-statement pointer plus a policy check. Swapping to a real feed is configuration |
| 2026-12-11 | `rwa_issuance` takes the asset name as a parameter | One issuer can issue one CIP-113 policy per synthetic |
| 2026-12-10 | One `market` script per market, parameterized by its settings policy | ContractsLibrary warns against reading that policy from a datum; one hash for the pool, loans and the collateral owner |
| 2026-12-10 | KYC published by the token issuer through its own Settings instance | The issuer already decides who may hold the token |
| 2026-12-10 | Test tokens for the collateral and the stablecoin | They stand in for a real synthetic and a real stablecoin on preprod |
| 2026-12-10 | MeshJS for transactions, Blockfrost as provider, Next.js for the frontend | The frontend runs with one command and one provider key |

### Trust assumptions

- The price feed is trusted. On preprod it is published by us.
- The operator sets rates and risk. Every change is public before it applies.
- No batcher: users spend the pool UTxO directly, so two actions in the same block contend for it.
- ContractsLibrary v0.2.0 is not audited.

### Status

| Part | State |
|---|---|
| Protocol spec (`spec/lending.md`) | done |
| Validators and tests (`on-chain/`) | done: `market`, `mock_oracle`, `rwa`, `test_token` |
| Transaction library and CLI (`off-chain/`) | done |
| End-to-end tests on the devnet | done: `off-chain/src/lending.integration.test.ts` |
| Frontend with Lace (`frontend/`) | done: provider, borrower, issuer and admin screens |
| Preprod deployment | done: one tXAU market, a demo deposit and a demo loan |

### Deployed on preprod

One market, tXAU against USDrf, created on 2026-12-11. The full record (seeds, keys, every hash) is [`deployments/preprod.json`](deployments/preprod.json).

| What | Value |
|---|---|
| `market` script | `beb0ee0e92f7836edc4d8cf73b1e53d5e68fa40c1eb078522932698f` |
| Pool address | `addr_test1wzltpmswjtmcxmkufkx0wwc72027drayps0tq7zj9yexnrc2maahp` |
| Share token (`sUSDrf`) | `beb0ee0e92f7836edc4d8cf73b1e53d5e68fa40c1eb078522932698f7368617265` |
| Market settings policy | `a468465b0b5accfe0bbae26026dfd54358381b8025bce81a0405f1be` |
| Collateral (tXAU, CIP-113) | `93d535b9d34639a1c4231ceece4664918fcc574655ef9a30ef01c22374584155` |
| Mock oracle feed (Charli3 format, from CoinGecko `pax-gold`) | `708ffa2fe35b2c8151fc5e639f69a6893f97409ce7de8206dbc559024f7261636c6546656564` |
| Issuer KYC settings policy | `07b96c35347a5032ada72d7a45a8eb017719b6d0cc071767af238281` |
| USDrf (test) | `e27d779a2bcb008d2bd61eaf2b1de8aa6b9b3b4dac988c520ebfb5445553447266` |
| Market created (tx) | `a33e9e236ea7d0881a98c754b4619920eab2c0c0bf546b02a04de0c9f53078b3` |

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
