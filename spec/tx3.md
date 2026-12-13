# Tx3 in Stocky

[Tx3](https://docs.txpipe.io/tx3) is TxPipe's language for Cardano transaction templates. A `.tx3` file declares a transaction's inputs, outputs, mints, withdrawals and datums; a TRP server (Transaction Resolve Protocol) fills in the wallet's UTxOs, the fee and the balance, and returns an unsigned transaction the wallet signs like any other.

## What uses it

| Builder | Tx3 transaction | Proven on preprod |
|---|---|---|
| `Stocky.deposit` | `deposit` | `04e66257a22d5ee2a42c2aa0cd11c77be0ce1f0ff95014431d6d99f26d0c243a` |
| `Stocky.withdraw` | `withdraw` | `1942133beb97c74dc280898d1a2a481318b869343259f1375c66b1931e0b9b7d` |

- Source: [`off-chain/tx3/stocky.tx3`](../off-chain/tx3/stocky.tx3). Compiled with `just -f off-chain/Justfile tx3` into `off-chain/tx3/stocky.tii`, which is committed (the frontend build has no trix) and inlined into the library by `scripts/bundle-blueprint.mjs`.
- Client: [`off-chain/src/tx3.ts`](../off-chain/src/tx3.ts), on `tx3-sdk`. The builder computes what Tx3 cannot (the accrued pool datum, the shares, the slot bounds) with `quote.ts` and passes it as arguments; TRP selects the wallet's UTxOs and balances.
- Endpoint: `TRP_URL` and `TRP_API_KEY` in `.env`; blank means Demeter's free endpoint for the network, with the public key trix itself uses. A local devnet (`INDEXER_URL` set) gets no TRP. The frontend uses the public preprod endpoint, which allows any origin.
- Fallback: when no TRP is configured, or TRP cannot resolve the transaction, the builder logs why and builds the same transaction with MeshJS. The most common cause is a wallet with no ADA-only UTxO for collateral (see below).

## What does not, and why

Each reason was checked against tx3-lang/tx3 at `main` (tx3c 0.25.0, trix 0.28.0, tx3-sdk 0.15.0) or on preprod.

| Builder | Why it stays in MeshJS |
|---|---|
| `mintUsdrf` (faucet) | TRP resolves it, but the node rejects it with `ScriptIntegrityHashMismatch`. The mint script goes inline (`cardano::plutus_witness`, Plutus V3); with a reference script, as in `deposit`, the hash is right. |
| `sync`, `collect` | Their `Action` cases are constructors 11 and 12. Tx3 encodes a constructor as CBOR tag `121 + index` (`tx3-cardano/src/compile/plutus_data.rs`, `constr`), which is only valid up to index 6; from 7 on Plutus uses tags 1280 and up. |
| `addCollateral`, `withdrawCollateral`, `closeLine`, `liquidate` | Same encoding limit (constructors 7 to 10), plus CIP-113 below. |
| `openLine` | The line id is the hash of the transaction's first input, so the builder must choose that input and keep every other input after it (`canSelect`). With Tx3 the resolver selects the inputs. Plus CIP-113. |
| `transferCollateral` and every move of the collateral | CIP-113: the programmable-logic-base spend redeemer carries the index of a reference input and of a withdrawal in the final transaction, and the registry proofs take one reference input per policy moved, a count read from the chain. Tx3 has no index-of (`IndexOf` appears only as a placeholder in `examples/splash.tx3`) and no loops (`foreach` appears only in the `examples/levvy.tx3` proposal). |
| `spend`, `repay`, `manageLine` | Within reach (constructors 4 to 6; the line is the output after the pool). Not done yet: they re-encode the line datum, whose `borrower` is a Plutus `Address` and whose `cards` hold credentials, and that round trip is untested. |
| Setup (`setup.ts`) | One-shot deploys by the operator; ContractsLibrary builds them. |

## Limits to keep in mind

- **No script evaluation.** `tx3-cardano` gives every redeemer a fixed budget (`EXECUTION_UNITS`: 2,000,000 memory, 2,000,000,000 steps) and the fee covers size plus the server's extra fee (the redeemer fee is commented out in `lib.rs`). The market's deposit and withdraw fit that budget; a heavier script would fail when submitted. A node rejects such a transaction before the mempool, so no collateral is lost.
- **Collateral is ADA only.** The resolver only takes a UTxO with no tokens as collateral (`tx3-resolver/src/inputs/approximate/filter.rs`). Lace's "Collateral" setting creates one of 5 ADA. `withdraw` names it explicitly, because its many-input source (`input*`) otherwise takes every UTxO of the wallet, the collateral included.
- **The resolver's view can lag.** Right after another transaction, TRP may pick a UTxO that is already spent and the node answers `BadInputsUTxO`; a retry a few seconds later goes through.
- **Ints go as decimal strings.** tx3-sdk sends a top-level `Int` argument as is, and `JSON.stringify` has no bigint (`wireArgs` in `tx3.ts`).
- **Argument names share a namespace with parties.** The SDK merges parties into the arguments by lowercase name, so an argument named `market` collided with the party `Market`. The market's policy is `market_policy`.
