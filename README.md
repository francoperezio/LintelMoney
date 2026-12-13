# Lintel

Latin Americans working abroad lock part of their savings, held as tokenized gold, and give their family back home monthly dollar allowances. The family pays from a phone, nothing is sent as a remittance, and the gold stays theirs. What they spend becomes a dollar debt on a credit line on Cardano; the gold is sold only if its price falls past the liquidation line.

Built for the DevEx Hackathon (Input Output and AlwaysTrue), December 10 to 13, 2026, with [cardano-init](https://github.com/input-output-hk/cardano-init) and [ContractsLibrary](https://github.com/input-output-hk/contracts-library). Live on preprod: three markets (tXAU, tXAG, tUSTB) against test USDrf.

![Landing](docs/screens/landing.png)

## Actors and actions

| Actor | Actions |
|---|---|
| **User** (line owner) | Lock collateral and open a line with up to 8 allowances · add or take out collateral · change, freeze or remove allowances · repay any time · close at zero debt |
| **Allowance holder** (family) | Spend from the line up to their monthly limit; each payment draws USDrf from the pool and adds to the line's debt |
| **Lender** | Deposit USDrf into a market's pool and get its share token · withdraw with the interest earned |
| **Lintel** (operator) | Create one market per collateral token · publish the price · propose and apply rate and risk settings · collect the reserve |
| **Issuer** | Tokenize the asset (CIP-113) · keep the KYC holder list · mint and transfer · ask its data in plain language |
| **Liquidator** (any approved holder) | Past the liquidation line, buy the collateral at a discount; the pool is repaid and the owner gets the rest |

Every action is a transaction: rates, prices, deposits, lines, each payment and each liquidation can be read from the chain.

## A transfer, end to end

![A complete transfer: deposit, price, open a line, pay, repay, liquidation](https://www.plantuml.com/plantuml/proxy?cache=no&src=https://raw.githubusercontent.com/francoperezio/LintelMoney/main/docs/transfer.puml)

Source: [`docs/transfer.puml`](docs/transfer.puml). The payment (Spend) is the lightest transaction: it moves no collateral, so it carries no CIP-113 machinery, only the pool, the line, the settings and the price.

## The math, on the three pools

Every formula is integer arithmetic, the same in `math.ak` (on-chain) and `quote.ts` (app), and rounds in the pool's favor. `BPS = 10,000`, `RAY = 10^18`, prices carry `scale = 10^6`. The full table is in [`spec/lending.md`](spec/lending.md#formulas).

| What | Formula |
|---|---|
| Interest | the pool's `index` grows by `ceil(index * rate * dt / (BPS * year))`; a line owes `debt = ceil(debt_norm * index / RAY)` |
| A payment of `a` | `debt_norm += ceil(a * RAY / index)`, then `spent + a <= allowance` and `debt <= credit_limit` |
| Can spend | `debt * BPS * scale <= qty * price * max_ltv` |
| Liquidatable | `debt * BPS * scale > qty * price * threshold` |
| Liquidation sale | `floor(qty * price * (BPS - discount) / (scale * BPS))`: the pool gets `min(sale, debt)`, the owner the rest |
| Lender shares | in `floor(amount * shares / assets)`, out `floor(shares * assets / total_shares)`, `assets = cash + borrowed - reserve` |
| Supply APY | `rate * utilization * (1 - fee)` |
| Fresh price | `upper - created <= 96 h` and `upper <= expiry`, checked by the contract on every spend, withdrawal and liquidation |

The three preprod pools, read from chain on 2026-12-13 04:05 UTC (fee 10% on all):

| Pool | Price (USDrf) | Rate | Max LTV | Threshold | Discount | Cash | Utilization | Supply APY |
|---|---|---|---|---|---|---|---|---|
| tXAU (follows PAX Gold) | 3,707.19 | 8% | 70% | 80% | 5% | 458.00 | 23.41% | 1.68% |
| tXAG (follows Kinesis Silver) | 43.78 | 8% | 70% | 80% | 5% | 400.00 | 0% | 0% |
| tUSTB (fixed price) | 1.00 | 8% | 90% | 95% | 2% | 400.00 | 0% | 0% |

The same 1,000 USDrf line at a 50% target in each pool:

| Pool | Lock | Can spend up to | Spending stops under | Liquidation under | Fall to liquidation | Sale at that price | Owner gets back |
|---|---|---|---|---|---|---|---|
| tXAU | 0.539493 | 1,400 | 2,647.99 | 2,316.99 | 37.5% | 1,187.50 | 187.50 |
| tXAG | 45.682961 | 1,400 | 31.27 | 27.36 | 37.5% | 1,187.50 | 187.50 |
| tUSTB | 2,000 | 1,800 | 0.56 | 0.53 | 47.4% | 1,031.58 | 31.58 |

Borrowed at the full max LTV, a line is liquidated after a fall of `1 - max_ltv / threshold`: 12.5% on tXAU and tXAG, 5.3% on tUSTB, which barely moves. 1,000 USDrf owed for 30 days at 8% becomes 1,006.58.

## Screens

| Lintel · markets | Lintel · one market |
|---|---|
| ![Markets](docs/screens/admin.png) | ![Market](docs/screens/admin-market.png) |
| **Lender · deposits** | **Issuer · panel** |
| ![Lender](docs/screens/provider.png) | ![Issuer](docs/screens/issuer.png) |

The user screens (borrow, loan, send, pay, receive) need Lace connected on preprod. `/app/judges` walks through every actor:

![For judges](docs/screens/judges.png)

## Run it

```bash
cp .env.example .env.local   # fill in the provider key
just build                   # on-chain first, so the blueprint exists
just test
just frontend                # http://localhost:3000
```

## More

- Protocol: [`spec/lending.md`](spec/lending.md) · product and demo values: [`spec/card.md`](spec/card.md) · Tx3: [`spec/tx3.md`](spec/tx3.md)
- What is deployed where (hashes, addresses, txs): [`deployments/preprod.json`](deployments/preprod.json)
- Code layout and commands: [`AGENTS.md`](AGENTS.md) · CLI recipes: `just -f off-chain/Justfile --list`
