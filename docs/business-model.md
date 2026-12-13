# Business model

## In one sentence

Lintel lets tokenizers offer their clients loans without putting up their own liquidity. The client locks the token as collateral and receives USDrf. RealFi supplies the liquidity on demand. When a loan is not repaid, the tokenizer buys its own token back at a discount.

Lintel promises no fixed yield: lenders earn only while their capital is lent.

## How it works

The *borrower* is the tokenizer's client who takes the loan and locks the token.

1. **Collateral.** The holder locks the token and borrows USDrf against part of its value, up to the market's max LTV.
2. **The token keeps working for the borrower.** While it is locked the borrower keeps its upside; a token that pays income (rent, dividends) can pay down the installment from that income.
3. **Liquidity on demand.** RealFi commits a credit line; funds move into the pool only when loans need them.
4. **Repayment.** The borrower repays principal plus interest at any time before the due date. Lintel keeps 10% of the interest (`fee_bps` 1000); the rest goes to the lenders.
5. **Default.** Past the liquidation threshold, or past the due date plus a 7-day grace, only the tokenizer that issued the token may liquidate. It pays the debt plus Lintel's 1% fee and takes collateral worth the debt plus its buyback discount plus the fee. The rest of the token goes back to the borrower. The token is never auctioned on an open market, so nobody dumps it below its price.

**Example, with the contract's numbers.** 1 lXAU is worth 2,000. 1,000 USDrf is owed and unpaid at the due date. The lXAU market's buyback discount is 5% and the fee 1%:

- The tokenizer pays 1,000 to the pool and 10 to Lintel's reserve.
- It takes lXAU worth 1,000 × (1 + 5% + 1%) = 1,060, that is 0.53 lXAU.
- The borrower keeps the other 0.47 lXAU (940).
- The tokenizer gets an asset worth 1,060 for 1,010.

The formula is `seize` in [`off-chain/src/quote.ts`](../off-chain/src/quote.ts), mirroring `math.ak`. The same split is checked on chain by `market.ak`.

## Two kinds of collateral

| | Assets with a public price | Income-producing assets |
|---|---|---|
| Examples | Gold (lXAU), silver (lXAG), Berkshire Hathaway B (lBRKB) | Tokenized rental cars |
| How it is valued | Market price, through an oracle | The tokenizer's valuation, backed by verifiable income |
| How much is lent | A larger share of the value | A smaller share, since there is no market price |
| For the borrower | Keeps the upside of the asset | The monthly income pays down the installment |
| On default | The tokenizer buys back at a discount | The same; its buyback commitment works as a price floor |

## Risk per market (on chain today)

Set in each market's Settings instance (`RISK` in [`off-chain/src/cli.ts`](../off-chain/src/cli.ts)). The riskier the asset, the higher the rate and the lower the LTV.

| Market | Rate | Max LTV | Liquidation | Buyback discount | Lintel's fee on interest | Lintel's fee on a liquidation |
|---|---|---|---|---|---|---|
| lXAU | 6% | 70% | 80% | 5% | 10% | 1% of the debt |
| lXAG | 9% | 55% | 65% | 8% | 10% | 1% of the debt |
| lBRKB | 7% | 60% | 70% | 7% | 10% | 1% of the debt |

## Unit economics

Lintel's revenue from the protocol is `10% × rate × USDrf outstanding` a year, plus 1% of the debt of each liquidated line.

| | lXAU (6%) | lXAG (9%) | lBRKB (7%) |
|---|---|---|---|
| One 1,000 USDrf line for a year | 6.00 | 9.00 | 7.00 |
| 1,000,000 USDrf outstanding for a year | 6,000 | 9,000 | 7,000 |
| One 1,000 USDrf line liquidated | +10.00 | +10.00 | +10.00 |

**One tokenizer** with 200 clients, 10% of them borrowing 2,000 USDrf each, is 40,000 USDrf outstanding. At 7% that is 2,800 of interest a year, so 280 for Lintel. **Ten tokenizers** is 2,800 a year.

Protocol revenue grows with the USDrf lent: each 1,000,000 USDrf outstanding brings about 7,000 a year, with no cost beyond hosting and the price feed. The tokenizer side earns from the first client on:

- **CIP-113 issuance** for issuers not yet on Cardano: the token, its KYC holder list and its transfer rules, as Lintel already runs for lXAU, lXAG and lBRKB.
- **A white-label app per tokenizer**: the borrower and issuer screens of this repo under the tokenizer's brand, with the loan simulator and the materials to present it to their clients.

Both are priced per tokenizer, and neither puts Lintel's balance sheet at risk.

## Why each side wants it

**Tokenizers**
- Grow without running out of liquidity. A tokenizer can fund its first loans itself, but not hundreds at once. With Lintel it only needs funds to buy back the few lines that default.
- Protect the token's price: the collateral is never sold on the open market.
- Buy their own asset back at a discount and resell it to their buyers with a margin.
- A token you can borrow against is a token more people want to buy.

**RealFi**
- Every loan puts USDrf into circulation.
- No idle money: funds leave only for a loan that uses them.
- Bounded risk and fast recovery: loans are overcollateralized and the collateral already has a committed buyer, so no auction is needed.
- No operations: Lintel originates, services and liquidates.
- Sound yield, as in Aave, Compound and Liqwid: lenders earn when capital is used, with no promised rate, the failure that took down Anchor on Terra.

**Cardano**
- New issuers: CIP-113 handles the issuance for issuers that are not on Cardano yet.
- Real-world assets as collateral: locked value and volume of a native stablecoin.
- Non-technical users: a phone-first app that looks like a wallet, with no DeFi knowledge needed.

**Lintel**
- 10% of the interest of every loan and 1% of the debt of every liquidation.
- Issuance and white-label fees per tokenizer.
- A light balance sheet: no own capital lent, no hard-to-sell tokens held.

## A real case: Mercado Cripto

We interviewed Mercado Cripto, a tokenizer of rental cars with 200 clients. It receives few loan requests today and funds them itself. If 10% of its clients asked for a loan, that would be 20 loans at the same time, and it could no longer fund them. That ceiling appears when a tokenizer tries to scale, and Lintel removes it: RealFi supplies the liquidity, the tokenizer only buys back on default, and its clients keep the token's income.

## Principles

- No promised yield.
- Only assets with a public price or verifiable income.
- What a liquidation does not need for the debt, the buyback discount and the fee goes back to the borrower.
