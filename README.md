# Lintel

Lock tokenized gold and open a dollar credit line on Cardano. Send dollars from the line to any address, and the gold stays yours. What is sent becomes a dollar debt on the line, due on the date chosen at opening; the issuer buys the gold back only if its price falls past the liquidation line or the debt is still open a grace period after the due date.

Built for the DevEx Hackathon (Input Output and AlwaysTrue), December 10 to 13, 2026, with [cardano-init](https://github.com/input-output-hk/cardano-init) and [ContractsLibrary](https://github.com/input-output-hk/contracts-library). Live on preprod: three markets (tXAU, tXAG, tUSTB) against test USDrf.

![Landing](docs/screens/landing.png)

## Actors and actions

| Actor | Actions |
|---|---|
| **User** (line owner) | Lock collateral and open a line · send from it to any address · add or take out collateral · repay any time · close at zero debt |
| **Lender** | Deposit USDrf into a market's pool and get its share token · withdraw with the interest earned |
| **Lintel** (operator) | Create one market per collateral token · publish the price · propose and apply rate and risk settings · collect the reserve |
| **Issuer** | Tokenize the asset (CIP-113) · keep the KYC holder list · mint and transfer · ask its data in plain language · the only one who liquidates: past the liquidation line or past the due date plus the grace, it buys the collateral back at its buyback discount; the pool is repaid, Lintel takes its fee and the owner keeps the rest |

Every action is a transaction: rates, prices, deposits, lines, each payment and each liquidation can be read from the chain.

## A transfer, end to end

![A complete transfer](https://www.plantuml.com/plantuml/proxy?cache=no&src=https://raw.githubusercontent.com/francoperezio/LintelMoney/main/docs/transfer.puml)

Source: [`docs/transfer.puml`](docs/transfer.puml). Each step is a Cardano transaction, and the gold stays in the vault the whole time.

## The math, on the three pools

Every formula is integer arithmetic, the same in `math.ak` (on-chain) and `quote.ts` (app), and rounds in the pool's favor. `BPS = 10,000`, `RAY = 10^18`, prices carry `scale = 10^6`. The full table is in [`spec/lending.md`](spec/lending.md#formulas).

| What | Formula |
|---|---|
| Interest | the pool's `index` grows by `ceil(index * rate * dt / (BPS * year))`; a line owes `debt = ceil(debt_norm * index / RAY)` |
| A payment of `a` | `debt_norm += ceil(a * RAY / index)`, then `debt <= credit_limit` |
| Can spend | `debt * BPS * scale <= qty * price * max_ltv` |
| Liquidatable | `debt * BPS * scale > qty * price * threshold` |
| Buyback (seize) | the issuer pays `debt + floor(debt * fee / BPS)` and takes `floor(debt * (BPS + discount + fee) * scale / (BPS * price))` of the token; the owner keeps the rest. Worth less than that, the issuer takes it all: the pool still gets the debt while the collateral covers the debt plus the discount, else `floor(value * BPS / (BPS + discount))` and the reserve absorbs the shortfall. `fee` is Lintel's 1%, to the reserve |
| Lender shares | in `floor(amount * shares / assets)`, out `floor(shares * assets / total_shares)`, `assets = cash + borrowed - reserve` |
| Supply APY | `rate * utilization * (1 - fee)` |
| Fresh price | `upper - created <= 96 h` and `upper <= expiry`, checked by the contract on every spend, withdrawal and liquidation |

The three preprod pools, read from chain on 2026-12-13 04:05 UTC (fee 10% on all):

| Pool | Price (USDrf) | Rate | Max LTV | Threshold | Buyback discount | Cash | Utilization | Supply APY |
|---|---|---|---|---|---|---|---|---|
| tXAU (follows PAX Gold) | 3,707.19 | 8% | 70% | 80% | 5% | 458.00 | 23.41% | 1.68% |
| tXAG (follows Kinesis Silver) | 43.78 | 8% | 70% | 80% | 5% | 400.00 | 0% | 0% |
| tUSTB (fixed price) | 1.00 | 8% | 90% | 95% | 2% | 400.00 | 0% | 0% |

The same 1,000 USDrf line at a 50% target in each pool:

| Pool | Lock | Can spend up to | Spending stops under | Liquidation under | Fall to liquidation | Issuer pays | Owner keeps |
|---|---|---|---|---|---|---|---|
| tXAU | 0.539493 | 1,400 | 2,647.99 | 2,316.99 | 37.5% | 1,010.00 | 0.082003 tXAU (190.00) |
| tXAG | 45.682961 | 1,400 | 31.27 | 27.36 | 37.5% | 1,010.00 | 6.943810 tXAG (190.00) |
| tUSTB | 2,000 | 1,800 | 0.56 | 0.53 | 47.4% | 1,010.00 | 42.997065 tUSTB (22.63) |

At the liquidation price the issuer pays the 1,000 owed to the pool plus Lintel's 1% fee to the reserve, and takes token worth the debt plus its buyback discount and the fee; the rest of the token stays with the owner. Only the issuer liquidates, as in Aave Horizon, where liquidation is permissioned and the issuer of the real-world asset buys it back.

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
