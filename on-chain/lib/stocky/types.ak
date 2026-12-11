//// Types shared by the `rwa` token module, the mock oracle and the `market`
//// validator. Field order is the on-chain encoding: the off-chain library
//// mirrors it. Spec: `spec/lending.md`.

use aiken/crypto.{ScriptHash}
use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

/// `current` of the issuer's Settings instance: who may hold the collateral.
pub type IssuerKyc {
  holders: List<Credential>,
}

/// What never changes for a market: the `market` script's parameter.
pub type MarketConfig {
  /// Spent by Create: a market has exactly one pool.
  seed: OutputReference,
  market_settings: PolicyId,
  plb: ScriptHash,
  collateral: (PolicyId, AssetName),
  stable: (PolicyId, AssetName),
  treasury: Address,
}

/// `current` of the operator's Settings instance for one market.
pub type MarketSettings {
  rate_bps_year: Int,
  fee_bps: Int,
  max_ltv_bps: Int,
  liquidation_threshold_bps: Int,
  liquidation_discount_bps: Int,
  /// The feed NFT: the reference input that holds it carries the price.
  oracle_policy: PolicyId,
  oracle_name: AssetName,
  /// The feed's price divided by this is USDrf base units per collateral base unit.
  oracle_scale: Int,
  oracle_max_age_ms: Int,
}

/// The market's one pool. Cash is the USDrf in the UTxO, not a field.
pub type PoolDatum {
  /// Shares in circulation plus the seed shares, which have no token.
  total_shares: Int,
  /// Sum of every open loan's `debt_norm`.
  borrowed_norm: Int,
  /// Borrow index, `ray` at creation.
  index: Int,
  last_accrual: Int,
  /// USDrf of the pool owed to the treasury.
  reserve: Int,
  /// The settings' rate and fee as of the last action that read them.
  rate_bps_year: Int,
  fee_bps: Int,
}

pub type LoanDatum {
  id: ByteArray,
  /// Receives a liquidation's surplus.
  borrower: Address,
  /// Authorizes collateral withdrawals and owns the collateral on full repayment.
  owner: Credential,
  /// Debt divided by the index.
  debt_norm: Int,
  collateral_qty: Int,
  lovelace: Int,
}

/// Redeemer of the `market` withdraw handler: one action per transaction.
pub type Action {
  Create { pool_out_ix: Int }
  Deposit { amount: Int, pool_out_ix: Int }
  Withdraw { shares: Int, pool_out_ix: Int }
  Borrow { amount: Int, pool_out_ix: Int, loan_out_ix: Int }
  Repay { amount: Int, pool_out_ix: Int, loan_out_ix: Int }
  AddCollateral { loan_out_ix: Int }
  WithdrawCollateral { qty: Int, loan_out_ix: Int }
  Liquidate { pool_out_ix: Int, borrower_out_ix: Int }
  Sync { pool_out_ix: Int }
  Collect { amount: Int, pool_out_ix: Int, treasury_out_ix: Int }
}

// ------------------------------------------------- Charli3 oracle datum
// The push-oracle format of Charli3 (`lib/oracle_datum.ak` of
// Charli3-Official/oracle-integration-aiken, commit c81a331):
// 121([_ 123([_ {_ 0: price, 1: created_ms, 2: expiry_ms }])])

pub type OracleDatum {
  price_data: PriceData,
}

pub type PriceData {
  SharedData
  ExtendedData
  GenericData { price_map: Pairs<Int, Int> }
}
