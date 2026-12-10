// The borrow formulas live in the off-chain component; the frontend writes none of its own.
// ponytail: imported from its source file because the package entry also pulls the transaction
// library. Depend on "stocky-off-chain" once lending.ts makes that import worth its weight.
export * from "../../off-chain/src/quote";
