//// Types shared by the `rwa` token module and the `market` validator.
//// Field order is the on-chain encoding: the off-chain library mirrors it.

use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId}

/// `current` of the issuer's Settings instance: KYC list and price.
pub type IssuerAttestation {
  /// Credentials that may own the collateral token.
  holders: List<Credential>,
  /// USDrf base units per collateral base unit, as a fraction.
  price_num: Int,
  price_den: Int,
  /// SHA-256 of the appraisal document behind the price.
  valuation_ref: ByteArray,
  /// POSIX ms after which the price is stale.
  price_valid_until: Int,
}

/// What never changes for a market: the `market` script's parameter.
pub type MarketConfig {
  market_settings: PolicyId,
  issuer_settings: PolicyId,
  plb: ScriptHash,
  collateral: (PolicyId, AssetName),
  stable: (PolicyId, AssetName),
  treasury: Address,
}

/// `current` of the operator's Settings instance: the market's risk limits.
pub type MarketSettings {
  max_ltv_bps: Int,
  fee_bps: Int,
  liquidation_discount_bps: Int,
  grace_ms: Int,
  max_term_ms: Int,
  liquidators: List<VerificationKeyHash>,
}

/// One lender's pool.
pub type PoolDatum {
  /// Authorizes every change to the pool (`is_authorized`).
  owner: Credential,
  /// Receives the payments and liquidation proceeds of the pool's loans.
  repay_to: Address,
  rate_bps_year: Int,
  max_term_ms: Int,
}

pub type LoanDatum {
  id: ByteArray,
  borrower: Address,
  borrower_owner: Credential,
  lender: Address,
  principal_left: Int,
  interest_left: Int,
  due: Int,
  collateral_qty: Int,
  fee_bps: Int,
  lovelace: Int,
  call_deadline: Option<Int>,
}

/// Redeemer of the `market` withdraw handler.
pub type Action {
  Open { pool_out_ix: Int }
  Manage { pool_out_ix: Option<Int> }
  Borrow { amount: Int, term_ms: Int, pool_out_ix: Int, loan_out_ix: Int }
  Pay {
    amount: Int,
    next_out_ix: Int,
    lender_out_ix: Int,
    treasury_out_ix: Int,
  }
  AddCollateral { loan_out_ix: Int }
  Call { loan_out_ix: Int }
  Liquidate { lender_out_ix: Int, treasury_out_ix: Int, borrower_out_ix: Int }
}
