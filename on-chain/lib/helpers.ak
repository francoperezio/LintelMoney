//// Test fixtures for the `market` validator: the demo market of the spec
//// (`spec/lending.md`, "Formulas"), in base units with 6 decimals.

use aiken/cbor
use aiken/crypto.{blake2b_256}
use aiken/interval
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use cardano/assets.{Assets}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use stocky/types.{
  IssuerAttestation, LoanDatum, MarketConfig, MarketSettings, PoolDatum,
}

pub const market_hash =
  #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

pub const plb = #"b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2"

pub const market_settings_policy =
  #"c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3"

pub const issuer_settings_policy =
  #"c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4"

pub const collateral_policy =
  #"d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5"

pub const collateral_name = "STKY-APT"

pub const stable_policy =
  #"e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6"

pub const stable_name = "USDrf"

pub const other_policy =
  #"f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7"

pub const lender_key =
  #"10101010101010101010101010101010101010101010101010101010"

pub const borrower_key =
  #"20202020202020202020202020202020202020202020202020202020"

pub const liquidator_key =
  #"30303030303030303030303030303030303030303030303030303030"

pub const treasury_key =
  #"40404040404040404040404040404040404040404040404040404040"

pub const stranger_key =
  #"50505050505050505050505050505050505050505050505050505050"

pub const day = 86_400_000

/// Lower bound of every validity range in the tests.
pub const now = 1_000_000_000_000

/// Upper bound: five minutes after `now`.
pub const later = 1_000_000_300_000

pub const usd = 1_000_000

pub fn wallet(key: ByteArray) -> Address {
  Address(VerificationKey(key), None)
}

pub fn cfg() -> MarketConfig {
  MarketConfig {
    market_settings: market_settings_policy,
    issuer_settings: issuer_settings_policy,
    plb,
    collateral: (collateral_policy, collateral_name),
    stable: (stable_policy, stable_name),
    treasury: wallet(treasury_key),
  }
}

pub fn ref(byte: ByteArray, ix: Int) -> OutputReference {
  OutputReference { transaction_id: blake2b_256(byte), output_index: ix }
}

pub fn id_of(r: OutputReference) -> ByteArray {
  blake2b_256(cbor.serialise(r))
}

pub fn market_address() -> Address {
  Address(Script(market_hash), None)
}

pub fn loan_address() -> Address {
  Address(Script(plb), Some(Inline(Script(market_hash))))
}

pub fn plb_of(owner: Credential) -> Address {
  Address(Script(plb), Some(Inline(owner)))
}

// ---------------------------------------------------------------- settings

pub fn market_settings() -> MarketSettings {
  MarketSettings {
    max_ltv_bps: 7000,
    fee_bps: 1000,
    liquidation_discount_bps: 1000,
    grace_ms: 3 * day,
    max_term_ms: 365 * day,
    liquidators: [liquidator_key],
  }
}

pub fn attestation(num: Int, den: Int) -> IssuerAttestation {
  IssuerAttestation {
    holders: [Script(market_hash), VerificationKey(borrower_key)],
    price_num: num,
    price_den: den,
    valuation_ref: #"abcd",
    price_valid_until: now + 35 * day,
  }
}

fn settings_input(policy: ByteArray, current: Data) -> Input {
  Input {
    output_reference: ref(policy, 0),
    output: Output {
      address: Address(Script(policy), None),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(policy, "settings", 1),
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
}

pub fn market_ref(s: MarketSettings) -> Input {
  settings_input(market_settings_policy, s)
}

pub fn issuer_ref(a: IssuerAttestation) -> Input {
  settings_input(issuer_settings_policy, a)
}

/// Both settings with the demo values, the price at 1.
pub fn refs() -> List<Input> {
  [market_ref(market_settings()), issuer_ref(attestation(1, 1))]
}

// -------------------------------------------------------------------- pool

pub fn pool_datum() -> PoolDatum {
  PoolDatum {
    owner: VerificationKey(lender_key),
    repay_to: wallet(lender_key),
    rate_bps_year: 1200,
    max_term_ms: 365 * day,
  }
}

/// The reference of the demo pool UTxO, and the pool and loan ids it gives.
pub fn pool_ref() -> OutputReference {
  ref("pool", 0)
}

/// The demo pool was opened from this wallet input.
pub fn pool_id() -> ByteArray {
  id_of(ref("lender wallet", 0))
}

pub fn loan_id() -> ByteArray {
  id_of(pool_ref())
}

pub fn pool_value(cash: Int) -> Assets {
  assets.from_lovelace(2_000_000)
    |> assets.add(market_hash, pool_id(), 1)
    |> assets.add(stable_policy, stable_name, cash)
}

pub fn pool_output(cash: Int, datum: PoolDatum) -> Output {
  Output {
    address: market_address(),
    value: pool_value(cash),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

pub fn pool_input(cash: Int) -> Input {
  Input {
    output_reference: pool_ref(),
    output: pool_output(cash, pool_datum()),
  }
}

// -------------------------------------------------------------------- loan

/// The demo loan: 66,000 USDrf for 180 days against 100,000 STKY-APT.
pub fn loan_datum() -> LoanDatum {
  LoanDatum {
    id: loan_id(),
    borrower: wallet(borrower_key),
    borrower_owner: VerificationKey(borrower_key),
    lender: wallet(lender_key),
    principal_left: 66_000 * usd,
    interest_left: 3_905_753_425,
    due: later + 180 * day,
    collateral_qty: 100_000 * usd,
    fee_bps: 1000,
    lovelace: 2_000_000,
    call_deadline: None,
  }
}

pub fn loan_value(qty: Int) -> Assets {
  assets.from_lovelace(2_000_000)
    |> assets.add(market_hash, loan_id(), 1)
    |> assets.add(collateral_policy, collateral_name, qty)
}

pub fn loan_output(datum: LoanDatum) -> Output {
  Output {
    address: loan_address(),
    value: loan_value(datum.collateral_qty),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

pub fn loan_input(datum: LoanDatum) -> Input {
  Input { output_reference: ref("loan", 0), output: loan_output(datum) }
}

/// The borrower's collateral, about to move into a loan.
pub fn collateral_input(qty: Int) -> Input {
  Input {
    output_reference: ref("borrower wallet", 0),
    output: Output {
      address: plb_of(VerificationKey(borrower_key)),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(collateral_policy, collateral_name, qty),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// An output of USDrf to `to`, tagged with the loan id.
pub fn payout(to: Address, qty: Int) -> Output {
  Output {
    address: to,
    value: assets.from_lovelace(2_000_000)
      |> assets.add(stable_policy, stable_name, qty),
    datum: InlineDatum(loan_id()),
    reference_script: None,
  }
}

// ------------------------------------------------------------ transactions

/// A transaction that carries the market's withdrawal and a valid range.
pub fn base() -> Transaction {
  Transaction {
    ..transaction.placeholder,
    withdrawals: [Pair(Script(market_hash), 0)],
    validity_range: interval.between(now, later),
  }
}

pub fn mint_one(name: ByteArray, qty: Int) -> Assets {
  assets.from_asset(market_hash, name, qty)
}
