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
