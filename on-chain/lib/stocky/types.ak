//// Types shared by the `rwa` token module, the mock oracle and the `market`
//// validator. Field order is the on-chain encoding: the off-chain library
//// mirrors it. Spec: `spec/lending.md`, `spec/card.md`.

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
  /// The issuer, who committed to buy back a liquidated line's collateral:
  /// the only one who may liquidate.
  buyer: Credential,
}

/// `current` of the operator's Settings instance for one market.
pub type MarketSettings {
  rate_bps_year: Int,
  fee_bps: Int,
  max_ltv_bps: Int,
  liquidation_threshold_bps: Int,
  /// What the buyer earns in a liquidation, on the debt: it takes collateral
  /// worth the debt plus this plus the fee, and pays the debt plus the fee.
  liquidation_bonus_bps: Int,
  /// Share of the debt the owner pays to the reserve in a liquidation, as
  /// part of the penalty.
  liquidation_fee_bps: Int,
  /// The feed NFT: the reference input that holds it carries the price.
  oracle_policy: PolicyId,
  oracle_name: AssetName,
  /// The feed's price divided by this is USDrf base units per collateral base unit.
  oracle_scale: Int,
  oracle_max_age_ms: Int,
  /// After a line's `due`, how long before it may be liquidated for default.
  grace_ms: Int,
}

/// The market's one pool. Cash is the USDrf in the UTxO, not a field.
pub type PoolDatum {
  /// Shares in circulation plus the seed shares, which have no token.
  total_shares: Int,
  /// Sum of every open line's `debt_norm`.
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

/// One card of a line: who may spend, and how much per period.
pub type Card {
  holder: Credential,
  /// USDrf base units per period.
  limit: Int,
  /// Spent in the period that started at `period_start`.
  spent: Int,
  period_start: Int,
  frozen: Bool,
}

/// A credit line: one UTxO at the market's address with its line NFT. The
/// collateral sits apart, in vaults at the PLB whose datum is `id`.
pub type LineDatum {
  id: ByteArray,
  /// Authorizes every change to the line and owns the collateral on close.
  owner: Credential,
  /// Receives `lovelace` back from a liquidation, and the rest of the
  /// collateral's value in USDrf if it is not returned as collateral.
  borrower: Address,
  /// Debt divided by the index.
  debt_norm: Int,
  /// The collateral in the vault: the source of truth for every price check.
  collateral_qty: Int,
  /// The most the line may owe, set by the owner.
  credit_limit: Int,
  period_ms: Int,
  /// At most `max_cards`.
  cards: List<Card>,
  /// Lovelace of the line and the vault at opening.
  lovelace: Int,
  /// When the debt must be zero, set at opening and never changed. Spending
  /// stops after it; past it plus the market's `grace_ms` with debt left, the
  /// line is in default and the buyer may liquidate it at any price.
  due: Int,
}

/// Redeemer of the `market` withdraw handler: one action per transaction.
pub type Action {
  Create { pool_out_ix: Int }
  Deposit { amount: Int, pool_out_ix: Int }
  Withdraw { shares: Int, pool_out_ix: Int }
  OpenLine { line_out_ix: Int, vault_out_ix: Int }
  ManageLine { line_out_ix: Int }
  Spend { card_ix: Int, amount: Int, pool_out_ix: Int, line_out_ix: Int }
  Repay { amount: Int, pool_out_ix: Int, line_out_ix: Int }
  AddCollateral { line_out_ix: Int, vault_out_ix: Int }
  WithdrawCollateral { qty: Int, line_out_ix: Int, vault_out_ix: Int }
  CloseLine { owner_out_ix: Int }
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
