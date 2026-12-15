# Lintel Business Model

**Liquidity without selling the token.**

Lintel is a lending platform on Cardano for people who hold tokenized assets. Whoever holds a token (gold, silver, Berkshire Hathaway shares or rental cars) posts it as collateral and receives a loan in USDrf, RealFi's stablecoin. That way they get dollars without selling the token and keep earning whatever it yields. RealFi provides liquidity only when there is a loan, so the tokenizer can offer loans to all its clients without putting up its own money. If someone defaults, the tokenizer buys back its own token at a discount and the token is never auctioned on the open market, so the liquidation does not drag the price down. Lintel earns a share of the interest and 1% of the debt when a position has to be liquidated. Aave already uses this mechanism on Ethereum with Horizon. We bring it to Cardano and to smaller tokenizers, which today cannot lend to their clients when they want to grow.

**Validated with real customers.** We interviewed two tokenizers:

- **Mercado Cripto** (Argentina, rental cars, 200 clients): if 10% of its clients ask for a loan at the same time, it can no longer cover them with its own liquidity.
- **DOB Protocol** (Chile, tokenizes revenue from real-world infrastructure): confirmed that the bottleneck is the exit, because few buyers understand illiquid assets, and that someone has to back the asset before lending. That is exactly what the tokenizer's buyback and RealFi as anchor lender solve.

**Learn more**

*Interviews with real customers*

- [Mercado Cripto](https://github.com/francoperezio/LintelMoney/blob/main/mercado_crypto_interview.pdf) (PDF)
- [DOB Protocol](https://github.com/francoperezio/LintelMoney/blob/main/DOB_protocol_interview.pdf) (PDF)

*About the project*

- [Business Model Canvas](https://github.com/francoperezio/LintelMoney/blob/main/business_model_canvas.pdf) (PDF)
- [Pitch deck](https://github.com/francoperezio/LintelMoney/blob/main/pitch_deck.pdf) (PDF)

Built for the DevEx Hackathon (Input Output and AlwaysTrue), December 10 to 13, 2026, with [cardano-init](https://github.com/input-output-hk/cardano-init) and [ContractsLibrary](https://github.com/input-output-hk/contracts-library).

- Live app, on preprod: [lintelmoney.vercel.app](https://lintelmoney.vercel.app) · no wallet needed: [`/app/demo`](https://lintelmoney.vercel.app/app/demo) · tour by actor: [`/app/judges`](https://lintelmoney.vercel.app/app/judges)

![Landing](docs/screens/landing.png)

**The gap it fills.** Tokenizing an asset is easy now; reselling it is not. Nobody wants to buy a token they won't be able to sell later, and that is the bottleneck of tokenization today. Demand for loans against tokenized assets already exists: Aave's tokenized gold market hit its USD 25 million debt ceiling. What is missing is lending capacity.

| Who | What they gain that they don't have today |
|---|---|
| **Tokenizer** | Loans for all its clients without using its balance sheet, and control over its token's price |
| **Borrower** | Dollars without selling the token, while still earning what it yields |
| **RealFi** | USDrf in circulation, no idle capital, and a guaranteed buyer for the collateral |
| **Cardano** | New issuers and real-world assets as collateral: gold, silver, Berkshire Hathaway and cars |

**We don't promise fixed yield: lenders earn only when their capital is working.**

## How it works

The **borrower** is the tokenizer's client who takes the loan and posts their token as collateral.

1. **Collateral.** The token holder posts it as collateral and receives a loan in USDrf for part of its value.
2. **The token keeps working for the borrower.** While it is held as collateral, the borrower keeps the token's benefits. If the token pays yield (for example, rental income), each month's yield is automatically deducted from the installment.
3. **On-demand liquidity.** RealFi commits a credit line. Funds are drawn only when a loan is approved; until then, its money keeps earning where it is.
4. **Repayment.** The borrower repays principal plus interest. The interest is split between RealFi and Lintel.
5. **Default.** If the borrower doesn't pay, or the debt reaches the asset's liquidation threshold, a penalty is applied on the debt. The penalty has two parts: the tokenizer's **buyback discount** and **Lintel's fee** (1% of the debt). The tokenizer that issued the token pays the debt plus the fee in USDrf and, in exchange, receives the portion of the token worth the debt plus the full penalty. That way it keeps its whole discount: Lintel's fee is paid by the borrower and does not come out of the tokenizer's profit. The borrower keeps the rest of their token. Since the token is never auctioned on the open market, nobody dumps it at a lower price: the tokenizer keeps control over its token's price and avoids the volatility a liquidation would cause.

**Example.** A gold token (lXAU) is worth 100 and 60 is lent against it. With interest, the borrower owes 70 and defaults. The penalty is 6% of the debt: a 5% buyback discount for the tokenizer and a 1% fee for Lintel.

- The tokenizer pays 70.7: 70 goes back to the pool and settles the debt (principal plus interest, split as in a normal repayment) and 0.7 is Lintel's fee.
- In exchange it receives the portion of the token worth 74.2. It earns 3.5, which is 5% of the debt.
- The borrower keeps the rest of their token, worth 25.8.

RealFi does not take part in the discount: it earns from interest, not from liquidations.

## Rules per asset

Lintel accepts two kinds of tokens as collateral: those with a public price and those that generate income. The tokenizer's buyback is what makes it possible to work with both. Each asset has its own maximum loan, liquidation threshold and buyback discount, as in Aave: the more volatile assets, and those without a market, lend less and leave a larger discount to the tokenizer.

| Asset | Type | Maximum loan | Liquidated when debt reaches | Buyback discount | Total penalty (with Lintel's 1%) |
|---|---|---|---|---|---|
| Gold (lXAU) | Public price | 70% | 80% | 5% | 6% |
| Silver (lXAG) | Public price | 55% | 65% | 8% | 9% |
| Berkshire Hathaway shares (lBRKB) | Public price | 60% | 70% | 7% | 8% |
| Rental cars | Generates income | 50% | 65% | 12% (to be validated with Mercado Cripto) | 13% |

Loan and threshold percentages: of the token's value. Discount and penalty percentages: of the debt.

**The gap between maximum loan and threshold** is 10 points for public-price assets and 15 for cars, because they have no market price: their valuation is less precise and they are harder to sell, so they need a wider buffer.

**Differences between the two types:**

- **Valuation.** Public-price assets are valued at market price, through an oracle. Income-generating assets are valued by the tokenizer, backed by verifiable income; there, the buyback commitment works as a price floor.
- **Benefit for the borrower.** With public-price assets, they keep exposure to the asset's upside. With income-generating assets, each month's income reduces their installment.

**Contract safety rule.** For each asset, threshold × (1 + buyback discount + fee) must be below 100%: that way, at the threshold, the token is enough to cover the debt and the full penalty. All four pass today:

| Asset | Calculation | Result |
|---|---|---|
| lXAU | 80% × 1.06 | 84.8% |
| lXAG | 65% × 1.09 | 70.9% |
| lBRKB | 70% × 1.08 | 75.6% |
| Cars | 65% × 1.13 | 73.5% |

In the code, the buyback discount is called `liquidation_bonus`, the standard name in DeFi.

## Validation: the mechanism already works on Ethereum

Aave, the largest lending protocol, launched Horizon in 2025, its market for tokenized real-world assets. Horizon uses permissioned liquidations: for some assets, only wallets approved by the issuer can receive the collateral in a liquidation, and the issuer redeems it. It is the same mechanism Lintel proposes. Lintel brings it to Cardano and to tokenizers that don't yet have the scale of the funds using Horizon today.

Liquidating to the issuer also solves a compliance issue DOB Protocol raised: many tokens restrict who can buy them, so not every buyer can be used in a liquidation. The issuer, on the other hand, can always hold its own token.

Gold's parameters are in line with the market: 70/80 sits between Aave (70/75) and Arch Lending (75/90), and the 6% total penalty matches the bonus Aave uses for tokenized gold.

**Market references**

- Aave, tokenized gold market (XAUt): hit its USD 25 million debt ceiling, according to a Chaos Labs assessment. [Source](https://crypto.news/tokenized-gold-productive-collateral-in-crypto-lending/)
- Aave, tokenized gold (XAUt): loans up to 70%, liquidation at 75%, 6% liquidation bonus. [Source](https://governance.aave.com/t/arfc-add-xaut-to-aave-v3-core-instance/22385/5)
- Aave V4, tokenized gold (PAXG): maximum liquidation bonus of 6.5%. [Source](https://governance.aave.com/t/arfc-onboard-paxg-to-the-global-dollar-hub-in-aave-v4-ethereum/25340/4)
- Aave Horizon, HINC fund: 8% penalty; only wallets approved by the fund receive the collateral. [Source](https://cryptoslate.com/?p=587222)
- Sky (formerly MakerDAO): 13% penalty; any surplus goes back to the owner. [Source](https://community-development.makerdao.com/en/learn/governance/param-liquidation-penalty)
- Arch Lending, tokenized gold: loans up to 75%, margin call at 85%, liquidation at 90%. [Source](https://archlending.com/blog/arch-lending-adds-pax-gold-and-tether-gold-as-loan-collateral/)

## Why it's irresistible

### For Cardano

- **Brings new issuers to the network.** For issuers not yet on Cardano, we handle issuance with CIP-113.
- **Adds real-world assets as collateral.** Gold, silver, Berkshire Hathaway shares and income-generating assets such as rental cars bring locked value to the network and volume to a native stablecoin.
- **Reaches non-technical users.** The wallet-style mobile front end lets anyone use a loan backed by a real asset, without knowing anything about DeFi.

### For tokenizers

- **They can grow without running out of liquidity.** The problem doesn't depend on size: it shows up when they want to scale. A tokenizer can cover the first loans on its own, but not hundreds of clients at once. With Lintel they offer liquidity without using their balance sheet and only need funds to buy back the few positions that default.
- **They protect their token's price.** The buyback keeps the collateral from being dumped on the open market and pushing the price down.
- **They buy back their own asset at a discount** (5% to 12% of the debt, depending on the asset) and resell it to their network of buyers at a margin. The discount is theirs in full: Lintel's fee is paid by the borrower.
- **They unlock their bottleneck.** Their clients get liquidity without selling and without losing the token's yield, and the token becomes more attractive to buy because you can borrow against it.
- **They launch with everything explained.** Lintel provides the same launch kit to every tokenizer: an in-app simulator (how much you can borrow, how much you pay, what happens if you don't pay) and ready-made materials so each tokenizer can present it to its clients under its own brand.

### For RealFi

- **USDrf adoption.** Every Lintel loan puts USDrf into circulation.
- **No idle capital.** With on-demand liquidity, funds only go out when there is a loan to use them.
- **Limited risk and fast recovery.** Loans are overcollateralized and the collateral already has a guaranteed buyer, so it is recovered without auctions.
- **No operational burden.** Lintel originates, manages and liquidates the loans.
- **Sound yield.** No fixed rate is promised: lenders earn when their capital is working. It is the Aave, Compound and Liqwid model, and it avoids what brought down Anchor on Terra.

### For Lintel

- **A fee on the interest** of every loan.
- **A 1% liquidation fee** on the debt in every default, paid by the borrower as part of the penalty.
- **CIP-113 issuance service** for issuers not yet on Cardano (potential revenue line).
- **Light balance sheet.** We don't put up our own capital or keep tokens that are hard to sell.

## Real case: Mercado Cripto

We interviewed Mercado Cripto, a rental car tokenizer with 200 clients. Today it receives few loan requests because it is still small, and it can cover them with its own liquidity. But if 10% of its clients asked for a loan, that would be 20 loans at the same time, and it could no longer fund them. That is the ceiling a tokenizer hits when it wants to scale, and that is where Lintel comes in: RealFi provides the liquidity, the tokenizer only buys back on default, and its clients keep earning their token's yield.

[Read the full interview](https://github.com/francoperezio/LintelMoney/blob/main/mercado_crypto_interview.pdf) (PDF).

## Principles

- We don't promise fixed yield.
- We accept assets with a public price or with verifiable income.
- Lintel's fee does not come out of the tokenizer's discount: the incentive to buy back stays intact.
- If there is a liquidation, the borrower keeps the part of their token that doesn't cover the debt or the penalty.

## Deploy it from your fork

Everything runs through [`just`](https://just.systems). The commands below were run end to end on 2026-12-13: `just build` on a fresh clone, and the whole deployment (core, issuer, three markets) on a local Yaci devnet. The preprod deployment in this repo was made with the same recipes.

### What you need

| Tool | Version used | For |
|---|---|---|
| [`just`](https://just.systems) | 1.39 | every command |
| [Aiken](https://aiken-lang.org/installation-instructions) | v1.1.24 (pinned in `on-chain/aiken.toml`) | the validators and the blueprint |
| Node.js | 23 | off-chain, frontend, devnet test |
| [Yaci DevKit](https://devkit.yaci.xyz) (`npm install -g @bloxbean/yaci-devkit`) | optional | the devnet tests; without it they skip and `just test` still passes |

### 1. Build, test, run

```bash
cp .env.example .env.local   # a provider key for preprod is already in it
just build                   # on-chain first (writes blueprint/plutus.json), then off-chain, then the frontend
just test                    # Aiken tests, off-chain tests, frontend build, and the attacks on a devnet
just frontend                # http://localhost:3000
```

`just build` comes first on a fresh clone: the CLI and the app read the blueprint it bundles.

With only this, the app reads the live preprod deployment recorded in [`deployments/preprod.json`](deployments/preprod.json): markets, prices and lines show, and Lace on preprod signs. The demo wallet and the test tokens are paid by the operator and issuer keys, so locally they need your own deployment (step 2); on the live app they work as they are.

### 2. Your own deployment on preprod

Two wallets sign: the **operator** (`MNEMONIC`) deploys the core and the markets, the **issuer** (`ISSUER_MNEMONIC`) issues the tokens and keeps the KYC list. Put both seed phrases (24 words, space-separated) in `.env.local`. Only the operator needs faucet funds; it pays the issuer's.

Every recipe below is `just -f off-chain/Justfile <recipe>`; the block sets `j` as a shortcut. A step already on chain prints `· done`, so any command can be run again after a failure.

```bash
j() { just -f off-chain/Justfile "$@"; }

rm deployments/preprod.json          # ours; the CLI writes yours
j status                             # prints the operator and issuer addresses
```

Send test ADA to the operator address from the [preprod faucet](https://docs.cardano.org/cardano-testnets/tools/faucet), then:

```bash
j send-ada <operator address> 3000 12   # the deployment needs several ADA-only UTxOs
j send-ada <issuer address> 300 4

j core-deploy                        # CIP-113 core: 5 transactions
j issuer-launch                      # the issuer's KYC Settings
j token-register                     # lXAU, the first collateral token
j faucet-usdrf                       # test USDrf for the operator
j oracle-launch                      # lXAU price feed, follows PAX Gold on CoinGecko
j market-deploy                      # prints: issuer-allow script:<hash>
j issuer-allow script:<hash>         # the issuer enables the market script
j issuer-apply                       # waits about 2 minutes for the delay, then applies
j market-create                      # the pool, seeded with 100 USDrf
```

The other two markets, same steps with `MARKET=<ticker>` on the market recipes:

```bash
j asset-create lXAG && j market-add lXAG
MARKET=lXAG j oracle-launch "" kinesis-silver    # follows a CoinGecko id
MARKET=lXAG j market-deploy                      # prints its script hash
j issuer-allow script:<hash> && j issuer-apply
MARKET=lXAG j market-create

j asset-create lBRKB && j market-add lBRKB
MARKET=lBRKB j oracle-launch 500                 # a fixed USD price
MARKET=lBRKB j market-deploy
j issuer-allow script:<hash> && j issuer-apply
MARKET=lBRKB j market-create

j markets                            # the three pools, read from chain
```

Then `just build && just frontend`: the app now runs on your deployment, the demo wallet at `/app/demo` is funded by your operator, and Issuer → Test tokens hands out your tokens.

| Day to day | Recipe |
|---|---|
| What is deployed, lines and balances | `j status` · `j markets` · `j assets` |
| Republish a price (the app also does it when a feed is over an hour old) | `MARKET=<ticker> j oracle-publish [usd]` |
| Demo wallets ready in advance, so `/app/demo` waits for no transaction (run again with a larger total to add more) | `j demo-pool 20` |
| Give a wallet tokens from the CLI | `j issuer-allow <key hash>` · `j issuer-apply` · `j asset-mint <ticker> <key hash> <qty>` |
| Change a market's rate or risk | `j market-propose <field> <value>` · `j market-apply` · `j sync` |
| Every recipe | `just -f off-chain/Justfile --list` |

### 3. On a local devnet instead

```bash
just -f devnet/Justfile dev          # a persistent Yaci devnet; writes its URLs into .env. Leave it running
```

In another terminal, run step 2 without the `rm` and without the faucet: the deployment goes to `deployments/devnet.json` and `core-deploy` funds the operator itself, so run `j core-deploy` first and `j send-ada <issuer address> 300 4` right after it. `just -f devnet/Justfile clean` stops the devnet and clears `.env`. The app itself reads `deployments/preprod.json`, so the devnet is for the contracts and the CLI.

### 4. Host the app

The app is a Next.js project in `frontend/` that also reads `off-chain/`, `blueprint/` and `deployments/` from the repo root. On Vercel: import the fork, set the root directory to `frontend`, and add the variables of `.env.local` (`DEMETER_API_KEY`, `MNEMONIC`, `ISSUER_MNEMONIC`; `ANTHROPIC_API_KEY` or `XAI_API_KEY` for Ask your data). The off-chain library is built before the app, so the build command is:

```bash
npm --prefix ../off-chain install && npm --prefix ../off-chain run build && next build
```

Commit your `deployments/preprod.json` first: the build reads it.

## Screens

| Lintel · markets | Lintel · one market |
|---|---|
| ![Markets](docs/screens/admin.png) | ![Market](docs/screens/admin-market.png) |
| **Lender · deposits** | **Issuer · panel** |
| ![Lender](docs/screens/provider.png) | ![Issuer](docs/screens/issuer.png) |

The user screens (borrow, loan, send, pay, receive) need a wallet: Lace on preprod, or the demo wallet at [`/app/demo`](https://lintelmoney.vercel.app/app/demo). `/app/judges` walks through every actor:

![For judges](docs/screens/judges.png)

## At a glance: criteria and evidence

| Criterion | What Lintel does | Where to check |
|---|---|---|
| **Technical execution** | One Aiken validator, `market.ak`, holds the pool, the lines, the vaults and every NFT and share token of a market. Interest, shares and the buyback are integer formulas in `math.ak`, mirrored line for line by `quote.ts` and shown before signing. | [`on-chain/validators/market.ak`](on-chain/validators/market.ak), [`on-chain/lib/stocky/math.ak`](on-chain/lib/stocky/math.ak), [`off-chain/src/quote.ts`](off-chain/src/quote.ts) |
| **Innovation and applicability** | Credit against tokenized real-world assets (CIP-113, with the issuer's KYC) where the issuer buys the collateral back at a discount instead of an open-market auction, as in Aave Horizon. Deposit and withdraw are also written in Tx3. The issuer asks its data in plain language. | [`spec/lending.md`](spec/lending.md), [`off-chain/tx3/stocky.tx3`](off-chain/tx3/stocky.tx3), [`business_model_canvas.pdf`](business_model_canvas.pdf) |
| **Completeness** | Three live markets on preprod (lXAU, lXAG, lBRKB), a web app per role (borrower, lender, operator, issuer), and a demo wallet so anyone can try it without an extension. Every deployment transaction is below. | [lintelmoney.vercel.app](https://lintelmoney.vercel.app), [`/app/demo`](https://lintelmoney.vercel.app/app/demo), [Deployed on preprod](#deployed-on-preprod) |
| **Protocol security** | 192 Aiken tests, 129 of them attacks that must fail. Ten attacks are also submitted as real transactions to a devnet and rejected by the node, each next to an honest control that passes. | [`spec/lending.md`](spec/lending.md#threat-model-and-assumptions), [Attacks rejected by the node](#attacks-rejected-by-the-node), [`off-chain/src/attacks.integration.test.ts`](off-chain/src/attacks.integration.test.ts) |
| **cardano-init and ContractsLibrary** | Generated with cardano-init (first commit). Two ContractsLibrary Settings instances per market (the issuer's KYC list, the market's risk), the CIP-113 core and transfer rules, and `registerWithdrawalScript` from `@contracts-library/meshjs`. | [`off-chain/src/setup.ts`](off-chain/src/setup.ts), [`on-chain/validators/rwa.ak`](on-chain/validators/rwa.ak) |
| **Business** | Lintel keeps 10% of the interest of every loan and 1% of the debt of every liquidation, both read from each market's Settings on chain, with CIP-113 issuance for new issuers as a possible third source. | [Business model](#lintel-business-model) |

### Evidence on preprod

| Step | Transaction |
|---|---|
| CIP-113 core: protocol params | [`7a00aacc0af117ea…`](https://preprod.cardanoscan.io/transaction/7a00aacc0af117eaaf42bf4c85976d142369ecc0d12ff3ff28fccc0208f00890) |
| Issuer launch (KYC Settings) | [`74689b2594f4514d…`](https://preprod.cardanoscan.io/transaction/74689b2594f4514d397de7c3bbb7ac4b3d66f94d3ad43a3b45b660cd959a9132) |
| lXAU registered | [`8abac4ac51b2ca80…`](https://preprod.cardanoscan.io/transaction/8abac4ac51b2ca80e0116e55f93c1e8d3f3b9b0e71a76a6bda29bc0f257ceef5) |
| Mock oracle launched | [`37adde3f8a876cc1…`](https://preprod.cardanoscan.io/transaction/37adde3f8a876cc13fe4cb9515d70de3c460c52288bde2097e773bd79446d12c) |
| lXAU market Settings | [`864494d4bf7cdd3c…`](https://preprod.cardanoscan.io/transaction/864494d4bf7cdd3cafd0e22b9298d5d832c16358c9bf08a56195320610e6e59b) |
| Issuer enables the market script | [`25724a08135f8f3b…`](https://preprod.cardanoscan.io/transaction/25724a08135f8f3b960f99fb2159f2adc7f068b1c25704493ba9de76f57efa69) |
| lXAU pool created | [`7502ee9767e9d6e7…`](https://preprod.cardanoscan.io/transaction/7502ee9767e9d6e7df5799c5ff4cc6af5fc9ce5fa69896b05797ad81be1199ae) |

## Attacks rejected by the node

Each attack is an honest transaction from the off-chain builder with one thing changed, built without local evaluation so the node's own script run decides; each sits next to an honest control built the same way. They run on a Yaci devnet in 53 s ([`off-chain/src/attacks.integration.test.ts`](off-chain/src/attacks.integration.test.ts), part of `just test`).

| Threat | Attack | Result |
|---|---|---|
| pool | Withdraw that burns one share fewer than the USDrf it takes | rejected |
| control | Withdraw that burns every share it is paid for | accepted |
| control | Spend within the due date | accepted |
| due | ManageLine that moves the due date a year later | rejected |
| control | ManageLine that lowers the credit limit | accepted |
| collateral | Close a line that still owes, taking its collateral home | rejected |
| collateral | Withdraw collateral leaving the line over its maximum LTV | rejected |
| ltv | Spend that takes the line over its maximum LTV | rejected |
| buyback | Issuer buys back a healthy line that is not in default | rejected |
| buyback | Operator liquidates an underwater line instead of the issuer | rejected |
| buyback | Issuer buys back paying the pool one USDrf short | rejected |
| buyback | Issuer buys back at a price 10% under the feed to take more collateral | rejected |
| control | Issuer buys back the underwater line | accepted |
| kyc | Transfer lXAU to a key the issuer has not enabled | rejected |
| control | Transfer lXAU to an enabled holder | accepted |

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

## Docs

The four PDFs sit at the root of the repo; diagrams and screenshots are in [`docs/`](docs/). A new document gets a row here.

| Document | What it holds |
|---|---|
| [`pitch_deck.pdf`](pitch_deck.pdf) | The pitch deck, 12 pages |
| [`business_model_canvas.pdf`](business_model_canvas.pdf) | The Business Model Canvas on one page. |
| [`mercado_crypto_interview.pdf`](mercado_crypto_interview.pdf) | The interview with Mercado Cripto, a rental car tokenizer with 200 users, held 2026-12-11, 4 pages |
| [`DOB_protocol_interview.pdf`](DOB_protocol_interview.pdf) | The conversation with DOB Protocol, a Chilean platform that tokenizes revenue from real-world infrastructure, held 2026-12-12, 3 pages |
| [`docs/transfer.puml`](docs/transfer.puml) | Source of the "A transfer, end to end" diagram |
| [`docs/screens/`](docs/screens/) | Screenshots used in this README |

## More

- Protocol: [`spec/lending.md`](spec/lending.md) · product and demo values: [`spec/card.md`](spec/card.md) · Tx3: [`spec/tx3.md`](spec/tx3.md)
- What is deployed where (hashes, addresses, txs): [`deployments/preprod.json`](deployments/preprod.json)
- Code layout and commands: [`AGENTS.md`](AGENTS.md) · CLI recipes: `just -f off-chain/Justfile --list`
