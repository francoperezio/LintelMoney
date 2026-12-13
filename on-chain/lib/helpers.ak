//// Test fixtures for the `market` validator: the demo market of the spec
//// (`spec/lending.md` and `spec/card.md`, "Demo values"), in base units with
//// 6 decimals. Rosa (`borrower_key`) owns the line; her mother and her
//// brother hold cards on it.

use aiken/cbor
use aiken/crypto.{blake2b_256}
use aiken/interval
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use cardano/assets.{Assets}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use stocky/math
use stocky/types.{
  Card, GenericData, LineDatum, MarketConfig, MarketSettings, OracleDatum,
  PoolDatum, SharedData,
}

pub const market_hash =
  #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

pub const plb = #"b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2"

pub const market_settings_policy =
  #"c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3"

pub const oracle_policy =
  #"c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4"

pub const collateral_policy =
  #"d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5"

pub const collateral_name = "lXAU"

pub const stable_policy =
  #"e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6e6"

pub const stable_name = "USDrf"

pub const other_policy =
  #"f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7"

pub const provider_key =
  #"10101010101010101010101010101010101010101010101010101010"

pub const borrower_key =
  #"20202020202020202020202020202020202020202020202020202020"

pub const liquidator_key =
  #"30303030303030303030303030303030303030303030303030303030"

pub const treasury_key =
  #"40404040404040404040404040404040404040404040404040404040"

pub const stranger_key =
  #"50505050505050505050505050505050505050505050505050505050"

pub const mother_key =
  #"60606060606060606060606060606060606060606060606060606060"

pub const brother_key =
  #"70707070707070707070707070707070707070707070707070707070"

pub const issuer_key =
  #"80808080808080808080808080808080808080808080808080808080"

pub const usd = 1_000_000

pub const hour = 3_600_000

/// Lower bound of every validity range in the tests.
pub const now = 1_000_000_000_000

/// Upper bound: five minutes after `now`.
pub const later = 1_000_000_300_000

pub const pool_name = "pool"

pub const share_name = "share"

pub fn wallet(key: ByteArray) -> Address {
  Address(VerificationKey(key), None)
}

pub fn ref(byte: ByteArray, ix: Int) -> OutputReference {
  OutputReference { transaction_id: blake2b_256(byte), output_index: ix }
}

pub fn id_of(r: OutputReference) -> ByteArray {
  blake2b_256(cbor.serialise(r))
}

pub fn cfg() -> MarketConfig {
  MarketConfig {
    seed: ref("seed", 0),
    market_settings: market_settings_policy,
    plb,
    collateral: (collateral_policy, collateral_name),
    stable: (stable_policy, stable_name),
    treasury: wallet(treasury_key),
    buyer: VerificationKey(issuer_key),
  }
}

pub fn pool_address() -> Address {
  Address(Script(market_hash), None)
}

pub fn vault_address() -> Address {
  Address(Script(plb), Some(Inline(Script(market_hash))))
}

pub fn plb_of(owner: Credential) -> Address {
  Address(Script(plb), Some(Inline(owner)))
}

// ------------------------------------------------------ settings and price

pub fn settings() -> MarketSettings {
  MarketSettings { ..math.demo_settings(), oracle_policy }
}

pub fn market_ref(s: MarketSettings) -> Input {
  Input {
    output_reference: ref("market settings", 0),
    output: Output {
      address: Address(Script(market_settings_policy), None),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(market_settings_policy, "settings", 1),
      datum: InlineDatum(
        SettingsDatum { current: s, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
}

/// A Charli3-format feed: `price` per collateral base unit, times 10^6.
pub fn oracle_ref(price: Int, created: Int, expiry: Int) -> Input {
  oracle_with(
    OracleDatum {
      price_data: GenericData {
        price_map: [Pair(0, price), Pair(1, created), Pair(2, expiry)],
      },
    },
  )
}

pub fn oracle_with(datum: OracleDatum) -> Input {
  Input {
    output_reference: ref("oracle", 0),
    output: Output {
      address: Address(Script(oracle_policy), None),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(oracle_policy, "OracleFeed", 1),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

pub fn shared_data_feed() -> Input {
  oracle_with(OracleDatum { price_data: SharedData })
}

/// A fresh price: published at `now`, expiring in an hour.
pub fn price_ref(price: Int) -> Input {
  oracle_ref(price, now, now + hour)
}

/// The market settings and a fresh price of 2,000.
pub fn refs() -> List<Input> {
  [market_ref(settings()), price_ref(math.demo_price)]
}

// -------------------------------------------------------------------- pool

/// After the 100 USDrf seed and a 100,000 deposit, accrued to `now`.
pub fn pool_datum() -> PoolDatum {
  PoolDatum {
    total_shares: 100_100 * usd,
    borrowed_norm: 0,
    index: math.ray,
    last_accrual: now,
    reserve: 0,
    rate_bps_year: 800,
    fee_bps: 1000,
  }
}

/// The demo pool with the demo loan in it, a year before `now`.
pub fn lent_pool() -> PoolDatum {
  PoolDatum {
    ..pool_datum(),
    borrowed_norm: 60_000 * usd,
    last_accrual: now - math.year_ms,
  }
}

pub fn pool_value(cash: Int) -> Assets {
  assets.from_lovelace(2_000_000)
    |> assets.add(market_hash, pool_name, 1)
    |> assets.add(stable_policy, stable_name, cash)
}

pub fn pool_output(cash: Int, datum: PoolDatum) -> Output {
  Output {
    address: pool_address(),
    value: pool_value(cash),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

pub fn pool_ref() -> OutputReference {
  ref("pool", 0)
}

pub fn pool_input(cash: Int, datum: PoolDatum) -> Input {
  Input { output_reference: pool_ref(), output: pool_output(cash, datum) }
}

// -------------------------------------------------------------------- line

/// The first input of the demo OpenLine: the line id is its hash.
pub fn open_ref() -> OutputReference {
  ref("open", 0)
}

pub fn line_id() -> ByteArray {
  id_of(open_ref())
}

pub const period_ms = 2_592_000_000

pub fn card(key: ByteArray, limit: Int) -> Card {
  Card {
    holder: VerificationKey(key),
    limit: limit * usd,
    spent: 0,
    period_start: now,
    frozen: False,
  }
}

/// Mother 500, brother 200, Rosa 300 a month.
pub fn cards() -> List<Card> {
  [card(mother_key, 500), card(brother_key, 200), card(borrower_key, 300)]
}

/// Rosa's line as opened: 1,000 USDrf against 1 lXAU, no debt.
pub fn line_datum() -> LineDatum {
  LineDatum {
    id: line_id(),
    owner: VerificationKey(borrower_key),
    borrower: wallet(borrower_key),
    debt_norm: 0,
    collateral_qty: usd,
    credit_limit: 1_000 * usd,
    period_ms,
    cards: cards(),
    lovelace: 4_000_000,
    due,
  }
}

/// Rosa's line is due 180 days after `now`.
pub const due = now + 180 * 86_400_000

pub fn line_value(id: ByteArray) -> Assets {
  assets.from_lovelace(2_000_000) |> assets.add(market_hash, id, 1)
}

pub fn line_output(datum: LineDatum) -> Output {
  Output {
    address: pool_address(),
    value: line_value(datum.id),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

pub fn line_input(datum: LineDatum) -> Input {
  Input { output_reference: ref("line", 0), output: line_output(datum) }
}

pub fn vault_output(qty: Int, id: ByteArray) -> Output {
  Output {
    address: vault_address(),
    value: assets.from_lovelace(2_000_000)
      |> assets.add(collateral_policy, collateral_name, qty),
    datum: InlineDatum(id),
    reference_script: None,
  }
}

pub fn vault_input(qty: Int, id: ByteArray, name: ByteArray) -> Input {
  Input { output_reference: ref(name, 0), output: vault_output(qty, id) }
}

/// Collateral at the PLB owned by `key`.
pub fn collateral_input(key: ByteArray, qty: Int) -> Input {
  Input {
    output_reference: ref(key, 0),
    output: Output {
      address: plb_of(VerificationKey(key)),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(collateral_policy, collateral_name, qty),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// An output of USDrf to `to`, with `datum`.
pub fn payout(to: Address, qty: Int, datum: Data) -> Output {
  Output {
    address: to,
    value: assets.from_lovelace(2_000_000)
      |> assets.add(stable_policy, stable_name, qty),
    datum: InlineDatum(datum),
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
