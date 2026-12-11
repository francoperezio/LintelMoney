// The borrow formulas live in the off-chain component; the frontend writes none of its own.
// Imported from its source file, not "stocky-off-chain": quote.ts has no imports, so the
// tests and the first paint skip the transaction library, which loads on demand.
export * from "../../off-chain/src/quote";
