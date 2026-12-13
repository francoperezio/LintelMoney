# Lintel

Lock tokenized gold and open a dollar credit line on Cardano. Send dollars from the line to any address, and the gold stays yours. What is sent becomes a dollar debt on the line, due on the date chosen at opening; the issuer buys the gold back only if its price falls past the liquidation line or the debt is still open a grace period after the due date.

Built for the DevEx Hackathon (Input Output and AlwaysTrue), December 10 to 13, 2026, with [cardano-init](https://github.com/input-output-hk/cardano-init) and [ContractsLibrary](https://github.com/input-output-hk/contracts-library). Live on preprod: three markets (lXAU, lXAG, lBRKB) against test USDrf.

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

The three preprod pools, read from chain on 2026-12-13 06:25 UTC, right after the redeploy (fee 10% on all):

| Pool | Price (USDrf) | Rate | Max LTV | Threshold | Buyback discount | Cash | Utilization | Supply APY |
|---|---|---|---|---|---|---|---|---|
| lXAU (follows PAX Gold) | 3,707.72 | 6% | 70% | 80% | 5% | 100.00 | 0% | 0% |
| lXAG (follows Kinesis Silver) | 42.30 | 9% | 55% | 65% | 8% | 100.00 | 0% | 0% |
| lBRKB (fixed price) | 500.00 | 7% | 60% | 70% | 7% | 100.00 | 0% | 0% |

The same 1,000 USDrf line at a 50% target in each pool:

| Pool | Lock | Can spend up to | Spending stops under | Liquidation under | Fall to liquidation | Issuer pays | Owner keeps |
|---|---|---|---|---|---|---|---|
| lXAU | 0.539415 | 1,400 | 2,648.37 | 2,317.32 | 37.5% | 1,010.00 | 0.081991 lXAU (190.00) |
| lXAG | 47.281324 | 1,100 | 38.45 | 32.54 | 23.1% | 1,010.00 | 13.782506 lXAG (448.46) |
| lBRKB | 4.000000 | 1,200 | 416.67 | 357.14 | 28.6% | 1,010.00 | 0.976000 lBRKB (348.57) |

At the liquidation price the issuer pays the 1,000 owed to the pool plus Lintel's 1% fee to the reserve, and takes token worth the debt plus its buyback discount and the fee; the rest of the token stays with the owner. Only the issuer liquidates, as in Aave Horizon, where liquidation is permissioned and the issuer of the real-world asset buys it back.

Borrowed at the full max LTV, a line is liquidated after a fall of `1 - max_ltv / threshold`: 12.5% on lXAU, 15.4% on lXAG, 14.3% on lBRKB. 1,000 USDrf owed for 30 days at 6% (lXAU) becomes 1,004.93.

## Deployed on preprod

Redeployed 2026-12-13. Everything below is derived from [`deployments/preprod.json`](deployments/preprod.json), which also lists every transaction.

| What | Hash or address |
|---|---|
| Programmable logic base (CIP-113) | `89d737598d59f1dac90b3207b73a66915387020f4d63412932e0ea02` |
| USDrf policy (test stable) | `e27d779a2bcb008d2bd61eaf2b1de8aa6b9b3b4dac988c520ebfb544` |
| Registry node policy | `9716440ac148a23accebaf98a1661ee085b49656807366e48de7b2a0` |
| Protocol params policy | `64cfca8fee0e87f4a4c2aaef3a41ab55829e61ad9fcd0ee16b34e9bb` |
| Programmable logic global | `ccce611fbbd031d1e88210c40e64866b256fee3b7a34666eb1d43d60` |
| Issuer Settings policy | `9a9c68c0f3790f4df22d3c4fc7f23761c4489e3e781c7d458adaf1e7` |
| Issuer Settings address | `addr_test1wzdfc6xq7dus7n0j957yl3ljxasugjy78eupcl293td0recltpllz` |
| lXAU policy | `8c7f4a114ceca8adfb078dfb98849d55d8d378760e7b3e2703c5a9a0` |
| Mock oracle policy (lXAU) | `41949272a4a044c4d47e9d00fe1b51b29e7fca4a6abda2c6e7b87b43` |
| Market Settings policy (lXAU) | `fc1428bc8db4f8823fe1ccf86694d6106581a4053b5984628d02cf58` |
| Market script (lXAU) | `72cb05e06497c7aec452994b0b187b5e447412195af0b63fb28a5f10` |
| Pool address (lXAU) | `addr_test1wpevkp0qvjtu0tky22v5kzcc0d0ygaqjr9d0pd3lk2997yq8f6ax9` |
| Vault address (lXAU) | `addr_test1xzyawd6e34vlrkkfpveq0de6v6g48pczpaxkxsffxtsw5qnjevz7qeyhc7hvg55efv93s767g36pyx267zmrlv52tugqwge5jt` |
| lXAG policy | `3d90273198de10494a246fadad6062f6f9349a2e955581aaad9c61fc` |
| lXAG market script | `b22c9257174874e325d5ea9a3436f3033338105f037881f77cd4b50a` |
| lXAG pool address | `addr_test1wzezeyjhzay8fce96h4f5dpk7vpnxwqstuph3q0h0n2t2zscxw9sv` |
| lXAG mock oracle policy | `62aff9a87070da392a638f335785443069621b7073ac2bd4d788421a` |
| lXAG market Settings policy | `a221b6faef0de0108f642241f3ee73280f849da5c1362415c3efda15` |
| lBRKB policy | `ea327a796367759bd7ec05c222e0c23c8970b5d2222a3210d2b8d1ff` |
| lBRKB market script | `abe31139ae8c410cd0d15f2a0e9f300ac504078ffebabfb0f10db01b` |
| lBRKB pool address | `addr_test1wz47xyfe46xyzrxs690j5r5lxq9v2pq83llt40as7yxmqxclnrr2f` |
| lBRKB mock oracle policy | `b931db674a16d11bc3f8253bef3112dc36bcba5334afbba4c309eef8` |
| lBRKB market Settings policy | `50a322b6b168896d8e537dbc0c717289ea4d6724510c6541058f2449` |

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
