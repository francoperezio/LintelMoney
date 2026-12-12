# Stocky · brief

## In one sentence

Latin Americans working in Australia lock part of their savings, held as tokenized gold, and give their family back home monthly dollar allowances on Cardano: the family spends, the savings stay theirs.

## The problem

Thousands of Argentines, Chileans and Colombians go to work in Australia on a working holiday or student visa. They earn in AUD, they manage to save, and they support someone at home.

- **Sending money costs.** Every month they pay for a remittance; the World Bank's average cost is around 6% of the amount (to confirm against *Remittance Prices Worldwide* before quoting).
- **Savings sit idle.** What they save in dollars or gold earns nothing, and selling it to send money means losing it.
- **No credit history.** An Australian bank does not lend to someone who arrived a year ago on a temporary visa.
- **They leave.** Many go home after one to three years; anything tied to an Australian bank account stays behind.

## The solution

The migrant locks part of their tokenized gold once and gets a dollar credit line backed by it. On that line they give allowances: "give your mother an allowance of 500 a month", 200 to a brother, 300 to themselves for a trip.

- **The family pays directly** from the line, up to each allowance. Nothing is sent as a remittance, and the migrant sees and limits every payment.
- **Debt grows only by what is spent**, in dollars, and accrues interest until the migrant repays from their salary. The line stays open with the same gold.
- **The gold stays theirs.** It is sold only if its price falls past the liquidation line; payments stop first, at a smaller fall, so the owner can add gold or repay.
- **No credit score.** The collateral is the guarantee, and the line goes with them when they move.

## An example

Rosa is from Rosario and works in Sydney. She has saved 12 tXAU (a token tracking gold, 2,000 dollars each).

1. She asks for a 1,000 dollar line. The app answers: lock 1 tXAU. Gold can fall 28.6% before payments stop and 37.5% before anything is sold.
2. She signs once. The gold moves into the line's vault; she owes nothing.
3. She gives three allowances: her mother 500 a month, her brother 200, herself 300.
4. Her mother pays 35 at the pharmacy. She owes 35.
5. At the end of the month Rosa sees what each allowance spent and repays. The line stays open and her gold stays hers.
6. If gold falls far enough, payments stop and Rosa is told to add gold or repay. If it keeps falling, the gold is sold at a discount, the debt is paid and Rosa gets the rest.

## Who is on each side

| Side | Who | Gets |
|---|---|---|
| Line owner | The migrant, holding tokenized gold, approved by its issuer | A dollar line without selling, allowances for the family, no remittance fees |
| Family member | Anyone the owner names | Dollars to spend each month, with no KYC: they never touch the gold |
| Liquidity provider | Anyone with digital dollars | Interest paid by the lines, backed by real collateral |
| Token issuer | The platform that tokenized the gold | A new use for its token: it backs credit |
| Operator | Us | Runs each market's rate, risk and price feed |

## The pieces

| Piece | What it does | Status |
|---|---|---|
| Lending market | Holds the dollar pool, the lines and the vaults; checks every allowance, the credit limit and the price on each payment; runs liquidations | Built and deployed on Cardano preprod |
| Collateral | A CIP-113 token for tokenized gold, held only by holders its issuer approved | tXAU, our test token |
| Dollar | A dollar stablecoin on Cardano | Test USDrf; RealFi's USDr on mainnet |
| Price | A gold price feed with a maximum age | Our mock feed from CoinGecko; a real feed is a settings change |
| Local payment partner | Lets the family pay shops in local currency (QR in Argentina, PIX in Brazil) | To define |
| AUD on-ramp | Lets the owner repay from their Australian salary | To define |

## Still to define

- The first corridor (Australia to Argentina, Chile or Colombia), its payment partner and the AUD on-ramp.
- How a family member gets a key without installing a wallet, and how it is replaced on a lost phone. Today each member connects Lace.
- Whether allowances run open-ended (as today) or with a monthly due date and a minimum payment.
- One collateral token per line, or a basket.
- The real price feed for each collateral token.
- The legal frame of the collateral and of the dollar lending.
