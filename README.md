# stocky

Latin Americans working in Australia lock part of their savings, held as tokenized gold, and give their family back home monthly dollar allowances. "Give your mother an allowance of 500 a month": she pays from her phone, nothing is sent as a remittance, and the gold stays theirs. What the family spends becomes a dollar debt on a credit line on Cardano, which accrues interest until the owner repays it; the gold is sold only if its price falls past the liquidation line.

Built for the DevEx Hackathon (Input Output and AlwaysTrue), December 10 to 13, 2026. Generated with [cardano-init](https://github.com/input-output-hk/cardano-init) and built with [ContractsLibrary](https://github.com/input-output-hk/contracts-library). The app is branded Lintel.

Team: _to be completed_

## Solution

This section is the running log of the design. It is updated in the same commit as the code it describes. The protocol is specified in [`spec/lending.md`](spec/lending.md); the product, the demo story and the measurements are in [`spec/card.md`](spec/card.md).

### How it works

- **A market** is one `market` script, one shared USDrf pool and one ContractsLibrary Settings instance, created only by the operator, one per collateral token (the demo uses `lXAU`, a CIP-113 test token tracking gold). The settings hold the rate (8% a year), our fee on interest (10%), the spending limit against the collateral (`max_ltv_bps`, 70%), the liquidation line (`liquidation_threshold_bps`, 80%), the liquidation discount (5%), the oracle feed and its maximum age. A change is proposed on-chain and can be applied only after a delay.
- **Providers** deposit USDrf into the pool and receive the market's share token; the share value grows with the interest the lines pay.
- **A line**: the owner locks collateral in a vault (a UTxO at the CIP-113 address, owned by the `market` script) and opens a credit line with a credit limit and up to 8 allowances. Each allowance names a family member's key and how much they may spend per period (30 days).
- **Spend**: a family member signs a payment. The USDrf comes out of the shared pool, the line's debt grows by that amount, and the allowance counts it against its period limit. Spending stops when an allowance is used up, when the line reaches its credit limit, or when the debt would pass 70% of the collateral's value.
- **The rate** accrues through a borrow index (Aave and Compound style): the debt grows only on what was spent. When the operator changes the rate, every line pays the new rate from the next pool transaction; interest already accrued stays. `fee_bps` of the interest goes to the reserve, which the treasury collects and which absorbs bad debt first.
- **The owner** repays any time (anyone can repay on their behalf), changes or freezes allowances, adds or takes out collateral while within the limit, and closes the line at zero debt to get the gold back.
- **Liquidate**: past the liquidation line, any buyer the issuer approved pays the discounted value of the collateral. The pool is paid the debt and the owner gets the rest.
- **The price** comes from an oracle feed in Charli3's datum format, read as a reference input with a maximum age. On preprod the feed is ours (a mock published from CoinGecko's PAX Gold price); a real feed is a settings change.

With the demo values: Rosa locks 1 lXAU (2,000 USDrf) for a 1,000 USDrf line and gives allowances of 500 to her mother, 200 to her brother and 300 to herself. Her mother spends 35 and the debt is 35. With 1,000 owed, spending stops if gold falls to 1,428.57 and the line can be liquidated below 1,250.

### Screens

A user is a wallet: signing in is connecting Lace on preprod; there are no accounts. Roles (operator, issuer, approved holder, line owner, allowance holder) are read from the chain.

Every screen sits in one frame (`app/app/shell.tsx`): a sidebar from 900px wide, bottom tabs below it, and role pills on top to switch actor. The nav of each role lives in `app/app/nav.ts`.

| Route | Role · tab | For |
|---|---|---|
| `/` | | The landing |
| `/app/user` | User · Home | Your dollars, what you owe and your allowances; Send, Receive, Pay |
| `/app/user/borrow` | User · Borrow | Lock an asset, pick how much to borrow and who gets an allowance; opens a line and draws the first payment |
| `/app/user/loan` | User · Loan | Your line: health against the price, a suggested monthly plan, add collateral, close at zero debt |
| `/app/user/send` | User | Send dollars to any address, from an allowance you were given, a line you own, or a new line |
| `/app/user/pay` | User | Repay all or part of a line, or the next payment of the suggested plan |
| `/app/user/receive` | User | Your address as a QR code |
| `/app/user/assets` · `/activity` · `/receipt/<hash>` | User | What you hold, what you did, one receipt |
| `/app/provider` | Lender · Deposits | Your position, a button for 100,000 test USDrf, and every pool side by side: deposit APY, borrow rate, how much is lent |
| `/app/provider/deposit` · `/withdraw` | Lender | Put USDrf in a pool, take it out |
| `/app/admin` | Lintel · Markets | Every market in one row: price and its age, pool use, lines, rate, what needs attention |
| `/app/admin/<ticker>` | Lintel | One market: publish the price, liquidate, collect the reserve, change the settings |
| `/app/admin/borrowers` | Lintel · Borrowers | Every line owner across markets, riskiest first |
| `/app/issuer` | Issuer · Panel | How much of each token backs a loan, lines by state, holders with a loan |
| `/app/issuer/ask` | Issuer · Ask your data | Questions about the current figures, answered by Claude through AI Gateway, with a chart when it helps |
| `/app/issuer/tools` | Issuer · Tools | Any wallet gets 100 test tokens of an asset (the demo issuer enables its key and mints, signed on the server by `/api/issuer`); the issuer's key also mints, transfers and proposes KYC holders |
| `/app/judges` | For judges | The story, the on-chain checks and the measured costs |

### Audit trail

Every action of the protocol is a transaction, and the protocol needs nothing stored anywhere else. Rates, risk settings, prices, deposits, lines, every payment of every allowance, repayments and liquidations can be read from the chain by anyone; an allowance's statement is the list of Spend transactions that name it. Off-chain: the identity of the people behind the keys and the legal agreement.

### How ContractsLibrary is used

| Piece | Used for |
|---|---|
| Settings contract (`launchParts`, `proposeParts`, `applyParts`) | Two instances: each market's rate and risk, and the issuer's KYC holders, changed through propose, wait, apply |
| `get_settings_datum` | The validators read the settings from a reference input |
| `is_authorized` | Line owner and allowance holder authorization, so either can be a key, a multisig or a smart wallet |
| `accept_registration` | The `publish` handler of `market` and of the three `rwa` scripts |
| Composability rules | Validators check only their own UTxOs and the outputs they name by index |

### Design decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-12 | A credit line with allowances replaces the loan; Borrow is removed | One locked balance serves several family members, each with their own monthly limit; an owner who wants cash gives themselves an allowance |
| 2026-12-12 | Debt is created on each payment (Spend draws from the pool) | Interest runs only on money that was spent. Loading allowances in advance from a loan was dropped |
| 2026-12-12 | Line state and collateral in separate UTxOs: the line at the market address, the gold in a vault at the CIP-113 address | A payment never moves the CIP-113 token, so Spend is the lightest transaction (about 1,350 bytes); the allowance list stays clear of the 1,024-byte PLB datum limit |
| 2026-12-12 | Allowances live in the line's datum, at most 8 | Every payment spends the line anyway to update the debt, so one UTxO per allowance gains nothing |
| 2026-12-11 | Operator-created markets, one per collateral token, each with one shared pool and a share token | Isolated risk per asset; providers do not pick lenders. Replaces the per-lender pools of 2026-12-10 |
| 2026-12-11 | Borrow index with an operator-set rate, open-ended lines | A rate change reaches every line without touching each one; no due dates to chase |
| 2026-12-11 | A spending limit and a liquidation line, no margin call or grace period | Two numbers are easier to reason about; liquidation is open to every approved buyer |
| 2026-12-11 | Mock oracle in Charli3's GenericData format | One reference input and a map lookup to verify on-chain; swapping to a real feed is configuration |
| 2026-12-11 | `rwa_issuance` takes the asset name as a parameter | One issuer can issue one CIP-113 policy per asset |
| 2026-12-10 | One `market` script per market, parameterized by its settings policy | ContractsLibrary warns against reading that policy from a datum; one hash for the pool, the lines and the collateral owner |
| 2026-12-10 | KYC published by the token issuer through its own Settings instance | The issuer already decides who may hold the token |
| 2026-12-10 | Test tokens for the collateral and the stablecoin | They stand in for tokenized gold and a real stablecoin on preprod |
| 2026-12-10 | MeshJS for transactions, Blockfrost-compatible provider, Next.js for the frontend | The frontend runs with one command and one provider key |

### Trust assumptions

- The price feed is trusted. On preprod it is published by us.
- The operator sets rates and risk. Every change is public before it applies.
- The owner answers for every allowance they give; a lost key spends up to its period limit until the owner freezes it.
- No batcher: every payment spends the market's one pool UTxO, so two in the same block contend for it.
- ContractsLibrary v0.2.0 is not audited.

### Status

| Part | State |
|---|---|
| Protocol spec (`spec/lending.md`, `spec/card.md`) | done |
| Validators and tests (`on-chain/`) | done: `market` (pool, lines, vaults), `mock_oracle`, `rwa`, `test_token` |
| Transaction library and CLI (`off-chain/`) | done |
| End-to-end tests on the devnet | done: `off-chain/src/lending.integration.test.ts` |
| Frontend with Lace (`frontend/`) | done: User, Lender, Lintel (operator), Issuer, For judges |
| Preprod deployment | done: three markets (tXAU, tXAG, tUSTB), a demo deposit in each, and a demo line on tXAU that opened, spent and repaid |
| Family members without a wallet, local payment partner, AUD on-ramp | open: see `[INPUT]` in [`spec/card.md`](spec/card.md) |

### Deployed on preprod

Three markets against USDrf, one per collateral token, each with its own pool, settings and mock feed: tXAU (2026-12-12, the one My line uses), tXAG and tUSTB (2026-12-12; Liquidity and Manage market show all three). The full record (seeds, keys, every hash) is [`deployments/preprod.json`](deployments/preprod.json): tXAU at the top level, the others under `markets`.

**tXAU**

| What | Value |
|---|---|
| `market` script | `fa49c9109cd58cd78c8faaae70d93cb4693c8b04187247bf55b56839` |
| Pool and line address | `addr_test1wraynjgsnn2ce4uv3742uuxe8j6xj0ytqsv8y3al2k6kswgv2t6rv` |
| Vault address | `addr_test1xrec6cd3llg994ak4f62gs0ude04zd0ehzrxuqh390yw8ll6f8y3p8x43ntcera24ecdj095dy7gkpqcwfrm74d4dqusdrpquj` |
| Share token | `fa49c9109cd58cd78c8faaae70d93cb4693c8b04187247bf55b568397368617265` |
| Market settings policy | `a468465b0b5accfe0bbae26026dfd54358381b8025bce81a0405f1be` |
| Collateral (tXAU, CIP-113) | `93d535b9d34639a1c4231ceece4664918fcc574655ef9a30ef01c22374584155` |
| Mock oracle feed (Charli3 format, from CoinGecko `pax-gold`) | `708ffa2fe35b2c8151fc5e639f69a6893f97409ce7de8206dbc559024f7261636c6546656564` |
| Issuer KYC settings policy | `07b96c35347a5032ada72d7a45a8eb017719b6d0cc071767af238281` |
| USDrf (test) | `e27d779a2bcb008d2bd61eaf2b1de8aa6b9b3b4dac988c520ebfb5445553447266` |
| Market created (tx) | `6b4dca9dfb0421298d63c1090dcd9147c7808009f4825fcc0a042cdf10fbf2b1` |
| Demo line opened, spent, repaid (txs) | `1fb557bc648af2cd0fda2c2abd81b6ea01a9d24e1020bf4b1bb98fc94e2f1dcc`, `542ec351594c60f9859c55f83db947692eef6521c3140001642383213f2063b3`, `27beb69dcfaec862bc541a44afd6ae8e13585be287489e54c1805c3b32d5de94` |

The transactions of the earlier market of 2026-12-11 (the loan design) stay in the record under `txau-` keys.

**tXAG and tUSTB.** Same core, issuer, holder list and USDrf. Created with `asset-create`, then with `MARKET=<ticker>`: `oracle-launch <usd>`, `market-deploy`, `market-create 100`, `deposit 300`, `issuer-allow script:<market>`, `issuer-apply`. Each pool holds 400 USDrf (the 100 seed and a 300 deposit).

| What | tXAG (silver) | tUSTB (US T-bills) |
|---|---|---|
| Collateral (CIP-113, 6 decimals) | `962e533b8b89f608a951cd196f34630fb3f551dc115a6edf31f3c75074584147` | `e751178e2c5f9af3a91c86198a0f6a0c7af80ab1c82f40f9324390627455535442` |
| `market` script | `7bb413175a46d5abfdbce09dde36c3b048822154897944821a9fc92c` | `3488b1225f73462940fc2adb8cb5e7b96a336d23a89c566ae16799f8` |
| Mock feed price | 30 USDrf an ounce (fixed, no source) | 1 USDrf a unit: one unit is one dollar of T-bill face value (fixed, no source) |
| Risk settings | as tXAU: 8% rate, 10% fee, max LTV 70%, liquidation at 80%, 5% discount | 8% rate, 10% fee, max LTV 90%, liquidation at 95%, 2% discount: T-bills barely move |
| Market created (tx) | `b2cb197dde948544ff67175ba09fddf9ba7ca5738b282b7b1ee5fc93b7449843` | `4d370a848d4f575518f00bb4269ffb02887379be7bcaa2adf481202ebffdd1d2` |
| Deposit of 300 (tx) | `7ac4ea764079154e8ea226d2e60f2fc2af0b1f7630a9406db71190bf84ee9275` | `9fe753b4cb927a090fb19c87c7e140ef66b7ef58295c56ce910131ab2da49816` |

The first tXAG market script lost its pool seed before Create (another market's setup took it as a seed), so it was renewed (`market-renew`); its unused reference script stays under `txag-unseeded-`. The CLI now keeps every seed the deployment names out of seed and coin selection.

## Architecture

```
stocky/
├── Justfile                    # Task orchestration
├── AGENTS.md                   # Guidance for AI coding agents (CLAUDE.md imports it)
├── on-chain/                   # Aiken
├── off-chain/                  # MeshJS (TypeScript)
├── devnet/                     # Yaci DevKit (TypeScript)
├── frontend/                   # Next.js: the landing and one screen per actor
├── pitch/                      # Product brief
├── deployments/                # One JSON per network: what is deployed where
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

Copy `.env.example` to `.env.local` and fill in the provider key. The frontend reads the preprod market from `deployments/preprod.json`; connect Lace on preprod to use it. The CLI also needs `MNEMONIC` (the operator) and, for issuer commands, `ISSUER_MNEMONIC` in `.env.local`.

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

`src/lending.ts` holds the readers and transaction builders, `src/quote.ts` every formula, `src/setup.ts` the core, issuer, oracle and market setup, and `src/cli.ts` the CLI. Every command is a recipe in `off-chain/Justfile`:

```bash
just -f off-chain/Justfile status                                  # the market, its lines and their allowances
just -f off-chain/Justfile line-open 1 1000 me=300,<key>=500,<key>=200   # lock 1 lXAU, a 1,000 line, three allowances
just -f off-chain/Justfile spend <line> 0 35                          # allowance 0 (yours) pays 35
just -f off-chain/Justfile repay <line> all
just -f off-chain/Justfile line-manage <line> freeze 1                # also: limit, days, card, unfreeze, remove
just -f off-chain/Justfile line-close <line>
```

The CLI signs with the operator's wallet, so it spends only from an allowance whose holder is `me`. A line is named by its `<txHash>#<index>` or a prefix of its id. The issuer's other assets have their own commands, signed with `ISSUER_MNEMONIC`: `asset-create <ticker> [decimals]`, `assets` (read from chain), `asset-mint <ticker> <owner> <qty>`, `asset-transfer <ticker> <credential> <qty>`. The other commands set up the deployment (`core-deploy`, `issuer-launch`, `token-register`, `token-mint`, `issuer-allow`, `issuer-apply`, `oracle-launch`, `oracle-publish`, `market-deploy`, `market-create`, `market-propose`, `market-apply`) and run the rest of the protocol (`deposit`, `withdraw`, `collateral-add`, `collateral-take`, `liquidate`, `sync`, `collect`).

## Devnet: Yaci DevKit

The `devnet/` directory runs a local throwaway chain via Yaci DevKit. `just test-integration` spins it up, runs an integration smoke test, and tears it down; `just -f devnet/Justfile dev` starts a persistent devnet that off-chain components connect to automatically (via `.env`).

```bash
just test-integration
```

## Network

The active network is controlled by a single variable — `CARDANO_NETWORK` in [`.env`](.env) — which every component reads at runtime. The deployed market is on **preprod**, the value `.env.example` sets:

```bash
CARDANO_NETWORK=preprod
```
To target a different network, edit that one line to `preview`, `preprod`, or `mainnet` and re-run your component's `just` task. Public networks also require a [Demeter](https://demeter.run) API key for that network (`DEMETER_API_KEY`) — set it alongside `CARDANO_NETWORK` in `.env`.
