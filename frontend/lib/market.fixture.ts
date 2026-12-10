// Example data for ?demo=1, so the views can be seen full before a market is
// deployed. Loan A and the pool are the ticket's demo values ("Formulas",
// checked on 2026-12-10). Loan B was worked by hand with the same formulas:
// 20,000 USDrf for 90 days against 25,000 STKY-APT taken at price 1.25, called
// after the price went to 1. Nothing here is read from a chain.
import type { DemoRole, IssuerAttestation, MarketSettings, MarketSnapshot, WalletView } from "./market";

const at = (y: number, m: number, d: number, h = 12) => Date.UTC(y, m - 1, d, h);
const DAY = 86_400_000;

const BORROWER = "addr_test1qpdemo0borrower0stocky0example0data0not0a0real0address0q5x7";
const LENDER = "addr_test1qpdemo0lender0stocky0example0data0not0a0real0address0000k2m9";
const ISSUER = "addr_test1qpdemo0issuer0stocky0example0data0not0a0real0address0000w8c3";
const OPERATOR = "addr_test1qpdemo0operator0stocky0example0data0not0a0real0address00z4f6";

const KEY = { issuer: "1a".repeat(28), borrower: "2b".repeat(28), operator: "3c".repeat(28), market: "4d".repeat(28), second: "5e".repeat(28) };

const settings: MarketSettings = {
  maxLtvBps: 7000, rateBpsYear: 1200, feeBps: 1000, liquidationDiscountBps: 1000,
  graceMs: 72 * 3_600_000, maxTermMs: 365 * DAY, liquidators: [KEY.operator],
};

const price: IssuerAttestation = {
  holders: [KEY.issuer, KEY.borrower, KEY.operator, KEY.market],
  priceNum: 1n, priceDen: 1n, price: 1_000000n,
  valuationRef: "9f2c4b7e1d3a5f60" + "8b".repeat(24),
  setAt: at(2026, 11, 28), priceValidUntil: at(2027, 1, 2),
};

const none = { issuer: false, operator: false, liquidator: false, holder: false };
const empty = { roles: none, stable: 0n, shares: 0n, sharesValue: 0n, collateral: 0n };
const WALLETS: Record<DemoRole, WalletView> = {
  borrower: { ...empty, address: BORROWER, roles: { ...none, holder: true }, collateral: 100_000_000000n },
  lender: { ...empty, address: LENDER, stable: 25_000_000000n, shares: 100_000_000000n, sharesValue: 100_000_000000n },
  issuer: { ...empty, address: ISSUER, roles: { ...none, issuer: true, holder: true } },
  operator: { ...empty, address: OPERATOR, roles: { ...none, operator: true, liquidator: true, holder: true }, stable: 50_000_000000n },
};

const tx = (byte: string) => byte.repeat(32);

/** `as` stands in for a connected wallet of that role; otherwise a real connected address gets no role and no balance. */
export function demoSnapshot(as: DemoRole | null, address: string | null): MarketSnapshot {
  return {
    tokens: { stable: { ticker: "USDrf", decimals: 6 }, share: { ticker: "lpUSDrf", decimals: 6 }, collateral: { ticker: "STKY-APT", decimals: 6 } },
    pool: { cash: 14_000_000000n, outstanding: 86_000_000000n, totalShares: 100_000_000000n, sharePrice: 1_000000n },
    settings: { current: settings, pending: { ...settings, liquidators: [KEY.operator, KEY.second], applyAfter: at(2026, 12, 11) } },
    issuer: {
      current: price,
      pending: { ...price, priceNum: 9n, priceDen: 10n, price: 900000n, valuationRef: "c41d0e9a7b2f6385" + "7a".repeat(24), setAt: at(2026, 12, 10), priceValidUntil: at(2027, 1, 14), applyAfter: at(2026, 12, 11) },
    },
    loans: [
      {
        id: "a7".repeat(32), borrower: BORROWER,
        principalLeft: 66_000_000000n, interestLeft: 3_905_753425n, debt: 69_905_753425n,
        collateralQty: 100_000_000000n, collateralValue: 100_000_000000n, ltvBps: 6990,
        due: at(2027, 5, 30), callDeadline: null, state: "healthy", liquidation: null,
      },
      {
        id: "b3".repeat(32), borrower: BORROWER,
        principalLeft: 20_000_000000n, interestLeft: 591_780822n, debt: 20_591_780822n,
        collateralQty: 25_000_000000n, collateralValue: 25_000_000000n, ltvBps: 8236,
        due: at(2027, 2, 8), callDeadline: at(2026, 12, 12), state: "called",
        liquidation: { pays: 22_500_000000n, receives: 25_000_000000n, toPool: 20_591_780822n, surplus: 1_908_219178n },
      },
    ],
    activity: [
      { txHash: tx("f6"), at: at(2026, 12, 10), action: "Issuer: propose price", detail: "0.9 USDrf per STKY-APT" },
      { txHash: tx("e5"), at: at(2026, 12, 9), action: "Call", detail: "Loan b3b3…, 72 hours to cure" },
      { txHash: tx("d4"), at: at(2026, 12, 1), action: "Borrow", detail: "66,000 USDrf for 180 days" },
      { txHash: tx("c3"), at: at(2026, 11, 28), action: "Issuer: apply price", detail: "1 USDrf per STKY-APT" },
      { txHash: tx("b2"), at: at(2026, 11, 10), action: "Borrow", detail: "20,000 USDrf for 90 days" },
      { txHash: tx("a1"), at: at(2026, 11, 5), action: "Deposit", detail: "100,000 USDrf" },
    ],
    quote: {
      collateralQty: 100_000_000000n, amount: 66_000_000000n, termDays: 180,
      maxBorrow: 70_000_000000n, interest: 3_905_753425n, debt: 69_905_753425n, due: at(2027, 6, 8),
    },
    wallet: as ? WALLETS[as] : address ? { ...empty, address } : null,
  };
}
