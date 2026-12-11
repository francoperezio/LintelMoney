//// `market`: one isolated lending market per synthetic asset. One shared pool
//// UTxO holds the USDrf that providers deposit for share tokens; each loan is
//// one UTxO at the CIP-113 PLB, owned by this script, with an open-ended debt
//// on a borrow index. Every rule lives in the `withdraw` handler, which runs
//// once per transaction; `spend` and `mint` only ask for that withdrawal.
//// Spec: `spec/lending.md`.

use aiken/cbor
use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{blake2b_256}
use aiken/interval.{Finite, Interval, IntervalBound}
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/certificate.{Certificate}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use contracts_library/authorization.{is_authorized}
use contracts_library/settings/utils.{get_settings_datum}
use contracts_library/withdraw_zero.{accept_registration}
use helpers as h
use stocky/math
use stocky/types.{
  Action, AddCollateral, Borrow, Collect, Create, Deposit, GenericData,
  Liquidate, LoanDatum, MarketConfig, MarketSettings, OracleDatum, PoolDatum,
  Repay, Sync, Withdraw, WithdrawCollateral,
}

/// Name of the NFT of every Settings instance.
pub const settings_token_name: AssetName = "settings"

/// The pool NFT and the share token, under the market policy.
pub const pool_name: AssetName = "pool"

pub const share_name: AssetName = "share"

/// Widest validity range accepted.
pub const max_range_ms = 600_000

validator market(cfg: MarketConfig) {
  withdraw(action: Action, account: Credential, self: Transaction) {
    expect Script(own) = account
    let pools = pool_inputs(self, own)
    let loans = loan_inputs(self, cfg, own)
    let minted = self.mint |> assets.tokens(own) |> dict.to_pairs
    when action is {
      Create { pool_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [] = pools
        expect [] = loans
        let s = read_market(self, cfg)
        expect Some(out) = list.at(self.outputs, pool_out_ix)
        let cash = stable_of(out.value, cfg)
        and {
          list.any(self.inputs, fn(i) { i.output_reference == cfg.seed }),
          minted == [Pair(pool_name, 1)],
          out.address == Address(Script(own), None),
          out.reference_script == None,
          assets.quantity_of(out.value, own, pool_name) == 1,
          only_holds(out.value, [(own, pool_name), cfg.stable]),
          cash > 0,
          out.datum == InlineDatum(
            PoolDatum {
              total_shares: cash,
              borrowed_norm: 0,
              index: math.ray,
              last_accrual: lower,
              reserve: 0,
              rate_bps_year: s.rate_bps_year,
              fee_bps: s.fee_bps,
            },
          ),
        }
      }

      Deposit { amount, pool_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [pool_in] = pools
        expect [] = loans
        let (p, cash) = accrued(pool_in, own, cfg, lower)
        let shares = math.shares_for(amount, p, cash)
        and {
          amount > 0,
          shares > 0,
          minted == [Pair(share_name, shares)],
          next_pool(
            self,
            cfg,
            pool_out_ix,
            pool_in,
            amount,
            PoolDatum { ..p, total_shares: p.total_shares + shares },
          ),
        }
      }

      Withdraw { shares, pool_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [pool_in] = pools
        expect [] = loans
        let (p, cash) = accrued(pool_in, own, cfg, lower)
        let paid = math.withdrawal_for(shares, p, cash)
        and {
          shares > 0,
          paid > 0,
          paid <= cash,
          minted == [Pair(share_name, -shares)],
          next_pool(
            self,
            cfg,
            pool_out_ix,
            pool_in,
            -paid,
            PoolDatum { ..p, total_shares: p.total_shares - shares },
          ),
        }
      }

      Borrow { amount, pool_out_ix, loan_out_ix } -> {
        let (lower, upper) = bounds(self)
        expect [pool_in] = pools
        expect [] = loans
        let s = read_market(self, cfg)
        let price = read_price(self, s, upper)
        let (accrued_pool, cash) = accrued(pool_in, own, cfg, lower)
        let p = math.sync(accrued_pool, s)
        let norm = math.norm_of_borrow(amount, p.index)
        let id = id_of(pool_in.output_reference)
        expect Some(loan_out) = list.at(self.outputs, loan_out_ix)
        let loan = loan_output(loan_out, cfg, own, id)
        and {
          amount > 0,
          amount <= cash,
          minted == [Pair(id, 1)],
          loan == LoanDatum {
            ..loan,
            debt_norm: norm,
            lovelace: assets.lovelace_of(loan_out.value),
          },
          loan.collateral_qty > 0,
          math.borrowable(
            math.debt_of(norm, p.index),
            loan.collateral_qty,
            price,
            s,
          ),
          next_pool(
            self,
            cfg,
            pool_out_ix,
            pool_in,
            -amount,
            PoolDatum { ..p, borrowed_norm: p.borrowed_norm + norm },
          ),
        }
      }

      Repay { amount, pool_out_ix, loan_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [pool_in] = pools
        expect [loan_in] = loans
        let (id, loan) = loan_of(loan_in, own)
        let (p, _) = accrued(pool_in, own, cfg, lower)
        let debt = math.debt_of(loan.debt_norm, p.index)
        let full = amount == debt
        let reduce = if full {
          loan.debt_norm
        } else {
          math.norm_of_repay(amount, p.index)
        }
        expect Some(out) = list.at(self.outputs, loan_out_ix)
        and {
          amount > 0,
          amount <= debt,
          reduce > 0,
          if full {
            and {
              minted == [Pair(id, -1)],
              out.address == Address(Script(cfg.plb), Some(Inline(loan.owner))),
              collateral_of(out.value, cfg) >= loan.collateral_qty,
              assets.lovelace_of(out.value) >= loan.lovelace,
              out.datum == InlineDatum(id),
            }
          } else {
            and {
              minted == [],
              loan_output(out, cfg, own, id) == LoanDatum {
                ..loan,
                debt_norm: loan.debt_norm - reduce,
              },
            }
          },
          next_pool(
            self,
            cfg,
            pool_out_ix,
            pool_in,
            amount,
            PoolDatum { ..p, borrowed_norm: p.borrowed_norm - reduce },
          ),
        }
      }

      AddCollateral { loan_out_ix } -> {
        expect [] = pools
        expect [loan_in] = loans
        let (id, loan) = loan_of(loan_in, own)
        expect Some(out) = list.at(self.outputs, loan_out_ix)
        let next = loan_output(out, cfg, own, id)
        and {
          minted == [],
          next.collateral_qty > loan.collateral_qty,
          next == LoanDatum { ..loan, collateral_qty: next.collateral_qty },
        }
      }

      WithdrawCollateral { qty, loan_out_ix } -> {
        let (lower, upper) = bounds(self)
        expect [] = pools
        expect [loan_in] = loans
        let (id, loan) = loan_of(loan_in, own)
        let s = read_market(self, cfg)
        let price = read_price(self, s, upper)
        expect Some(pool_ref) = list.find(
          self.reference_inputs,
          fn(i) { assets.quantity_of(i.output.value, own, pool_name) == 1 },
        )
        let (p, _) = accrued(pool_ref, own, cfg, lower)
        expect Some(out) = list.at(self.outputs, loan_out_ix)
        let next = loan_output(out, cfg, own, id)
        and {
          is_authorized(loan.owner, self.extra_signatories, self.withdrawals),
          minted == [],
          qty > 0,
          next == LoanDatum {
            ..loan,
            collateral_qty: loan.collateral_qty - qty,
          },
          next.collateral_qty > 0,
          math.borrowable(
            math.debt_of(loan.debt_norm, p.index),
            next.collateral_qty,
            price,
            s,
          ),
        }
      }

      Liquidate { pool_out_ix, borrower_out_ix } -> {
        let (lower, upper) = bounds(self)
        expect [pool_in] = pools
        expect [loan_in] = loans
        let (id, loan) = loan_of(loan_in, own)
        let s = read_market(self, cfg)
        let price = read_price(self, s, upper)
        let (accrued_pool, _) = accrued(pool_in, own, cfg, lower)
        let p = math.sync(accrued_pool, s)
        let debt = math.debt_of(loan.debt_norm, p.index)
        let (to_pool, surplus, shortfall) = math.split_liquidation(
          math.sale(loan.collateral_qty, price, s),
          debt,
        )
        expect Some(b) = list.at(self.outputs, borrower_out_ix)
        and {
          minted == [Pair(id, -1)],
          math.liquidatable(debt, loan.collateral_qty, price, s),
          borrower_out_ix != pool_out_ix,
          b.address == loan.borrower,
          b.datum == InlineDatum(id),
          assets.lovelace_of(b.value) >= loan.lovelace,
          stable_of(b.value, cfg) >= surplus,
          next_pool(
            self,
            cfg,
            pool_out_ix,
            pool_in,
            to_pool,
            PoolDatum {
              ..p,
              borrowed_norm: p.borrowed_norm - loan.debt_norm,
              reserve: math.absorb(p.reserve, shortfall),
            },
          ),
        }
      }

      Sync { pool_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [pool_in] = pools
        expect [] = loans
        let s = read_market(self, cfg)
        let (p, _) = accrued(pool_in, own, cfg, lower)
        and {
          minted == [],
          next_pool(self, cfg, pool_out_ix, pool_in, 0, math.sync(p, s)),
        }
      }

      Collect { amount, pool_out_ix, treasury_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [pool_in] = pools
        expect [] = loans
        let (p, cash) = accrued(pool_in, own, cfg, lower)
        expect Some(t) = list.at(self.outputs, treasury_out_ix)
        and {
          minted == [],
          amount > 0,
          amount <= p.reserve,
          amount <= cash,
          treasury_out_ix != pool_out_ix,
          t.address == cfg.treasury,
          stable_of(t.value, cfg) >= amount,
          next_pool(
            self,
            cfg,
            pool_out_ix,
            pool_in,
            -amount,
            PoolDatum { ..p, reserve: p.reserve - amount },
          ),
        }
      }
    }
  }

  spend(
    _datum: Option<Data>,
    _r: Data,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(own_in) = transaction.find_input(self.inputs, own_ref)
    pairs.has_key(self.withdrawals, own_in.output.address.payment_credential)
  }

  mint(_redeemer: Data, policy: PolicyId, self: Transaction) {
    pairs.has_key(self.withdrawals, Script(policy))
  }

  publish(_redeemer: Data, certificate: Certificate, _self: Transaction) {
    accept_registration(certificate)
  }

  else(_) {
    fail
  }
}

// ---------------------------------------------------------------- helpers

/// Loan ids: the hash of the pool input's reference, so unique.
pub fn id_of(ref: OutputReference) -> ByteArray {
  blake2b_256(cbor.serialise(ref))
}

fn pool_inputs(self: Transaction, own: ByteArray) -> List<Input> {
  list.filter(
    self.inputs,
    fn(i) { i.output.address.payment_credential == Script(own) },
  )
}

fn loan_inputs(
  self: Transaction,
  cfg: MarketConfig,
  own: ByteArray,
) -> List<Input> {
  list.filter(self.inputs, fn(i) { i.output.address == loan_address(cfg, own) })
}

pub fn loan_address(cfg: MarketConfig, own: ByteArray) -> Address {
  Address(Script(cfg.plb), Some(Inline(Script(own))))
}

fn stable_of(value: Assets, cfg: MarketConfig) -> Int {
  let (policy, name) = cfg.stable
  assets.quantity_of(value, policy, name)
}

fn collateral_of(value: Assets, cfg: MarketConfig) -> Int {
  let (policy, name) = cfg.collateral
  assets.quantity_of(value, policy, name)
}

/// The pool's datum accrued to `t`, and its cash. Fails without the pool NFT.
fn accrued(
  input: Input,
  own: ByteArray,
  cfg: MarketConfig,
  t: Int,
) -> (PoolDatum, Int) {
  expect assets.quantity_of(input.output.value, own, pool_name) == 1
  expect InlineDatum(raw) = input.output.datum
  expect pool: PoolDatum = raw
  (math.accrue(pool, t), stable_of(input.output.value, cfg))
}

/// The output at `ix` continues the pool: same address, the value changed by
/// `delta` USDrf only, no reference script, exactly `datum`.
fn next_pool(
  self: Transaction,
  cfg: MarketConfig,
  ix: Int,
  pool_in: Input,
  delta: Int,
  datum: PoolDatum,
) -> Bool {
  expect Some(out) = list.at(self.outputs, ix)
  let (policy, name) = cfg.stable
  and {
    out.address == pool_in.output.address,
    out.reference_script == None,
    out.value == assets.add(pool_in.output.value, policy, name, delta),
    out.datum == InlineDatum(datum),
  }
}

/// The loan's id and datum. The NFT name and the datum id must agree.
fn loan_of(input: Input, own: ByteArray) -> (ByteArray, LoanDatum) {
  expect [Pair(id, 1)] = input.output.value
    |> assets.tokens(own)
    |> dict.to_pairs
  expect InlineDatum(raw) = input.output.datum
  expect loan: LoanDatum = raw
  expect loan.id == id
  (id, loan)
}

/// A loan output: the loan address, only lovelace, the collateral and its NFT,
/// at least the datum's lovelace, an inline datum, no reference script.
fn loan_output(
  out: Output,
  cfg: MarketConfig,
  own: ByteArray,
  id: ByteArray,
) -> LoanDatum {
  expect out.address == loan_address(cfg, own)
  expect out.reference_script == None
  expect assets.quantity_of(out.value, own, id) == 1
  expect only_holds(out.value, [(own, id), cfg.collateral])
  expect InlineDatum(raw) = out.datum
  expect loan: LoanDatum = raw
  expect loan.id == id
  expect loan.collateral_qty == collateral_of(out.value, cfg)
  expect assets.lovelace_of(out.value) >= loan.lovelace
  loan
}

fn only_holds(value: Assets, allowed: List<(PolicyId, AssetName)>) -> Bool {
  value
    |> assets.without_lovelace
    |> assets.flatten
    |> list.all(
        fn(asset) {
          let (policy, name, _) = asset
          list.has(allowed, (policy, name))
        },
      )
}

/// The validity range, finite on both sides and at most `max_range_ms` wide.
fn bounds(self: Transaction) -> (Int, Int) {
  expect  
      Interval {
        lower_bound: IntervalBound { bound_type: Finite(lower), .. },
        upper_bound: IntervalBound { bound_type: Finite(upper), .. },
      }
    = self.validity_range
  expect upper - lower <= max_range_ms
  (lower, upper)
}

fn read_market(self: Transaction, cfg: MarketConfig) -> MarketSettings {
  expect settings: MarketSettings = get_settings_datum(
    self,
    cfg.market_settings,
    settings_token_name,
  ).current
  expect math.settings_usable(settings)
  settings
}

/// The price of the feed the settings name, if fresh at `upper`.
fn read_price(self: Transaction, s: MarketSettings, upper: Int) -> Int {
  expect Some(feed) = list.find(
    self.reference_inputs,
    fn(i) {
      assets.quantity_of(i.output.value, s.oracle_policy, s.oracle_name) > 0
    },
  )
  expect InlineDatum(raw) = feed.output.datum
  expect OracleDatum{price_data: GenericData { price_map }}: OracleDatum = raw
  expect Some(price) = pairs.get_first(price_map, 0)
  expect Some(created) = pairs.get_first(price_map, 1)
  expect Some(expiry) = pairs.get_first(price_map, 2)
  expect price > 0
  expect upper <= expiry
  expect upper - created <= s.oracle_max_age_ms
  price
}

// =================================================================== tests
// Each action has a passing transaction built from the demo fixtures in
// `lib/helpers.ak`. Every failing test changes one thing in it.

fn run(action: Action, self: Transaction) -> Bool {
  market.withdraw(h.cfg(), action, Script(h.market_hash), self)
}

fn usd(n: Int) -> Int {
  n * h.usd
}

fn with_token(out: Output) -> Output {
  Output { ..out, value: assets.add(out.value, h.other_policy, "x", 1) }
}

fn wallet_input(key: ByteArray, name: ByteArray) -> Input {
  Input {
    output_reference: h.ref(name, 0),
    output: Output {
      address: h.wallet(key),
      value: assets.from_lovelace(200_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// The demo pool accrued to `now`: index 1.08, reserve 480.
fn accrued_pool() -> PoolDatum {
  math.accrue(h.lent_pool(), h.now)
}

// ------------------------------------------------------------------ Create

fn created(cash: Int) -> PoolDatum {
  PoolDatum {
    total_shares: cash,
    borrowed_norm: 0,
    index: math.ray,
    last_accrual: h.now,
    reserve: 0,
    rate_bps_year: 800,
    fee_bps: 1000,
  }
}

fn create_tx(out: Output) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      Input {
        ..wallet_input(h.provider_key, "x"),
        output_reference: h.cfg().seed,
      },
    ],
    reference_inputs: [h.market_ref(h.settings())],
    outputs: [out],
    mint: h.mint_one(pool_name, 1),
  }
}

fn create_ok() -> Transaction {
  create_tx(h.pool_output(usd(100), created(usd(100))))
}

test create_the_market() {
  run(Create { pool_out_ix: 0 }, create_ok())
}

test create_without_the_seed() fail {
  run(
    Create { pool_out_ix: 0 },
    Transaction { ..create_ok(), inputs: [wallet_input(h.provider_key, "x")] },
  )
}

test create_two_pool_nfts() fail {
  run(
    Create { pool_out_ix: 0 },
    Transaction { ..create_ok(), mint: h.mint_one(pool_name, 2) },
  )
}

test create_and_mint_shares() fail {
  run(
    Create { pool_out_ix: 0 },
    Transaction {
      ..create_ok(),
      mint: assets.add(h.mint_one(pool_name, 1), h.market_hash, share_name, 1),
    },
  )
}

test create_with_no_cash() fail {
  run(Create { pool_out_ix: 0 }, create_tx(h.pool_output(0, created(0))))
}

test create_with_more_shares_than_cash() fail {
  run(
    Create { pool_out_ix: 0 },
    create_tx(h.pool_output(usd(100), created(usd(101)))),
  )
}

test create_with_an_index_other_than_one() fail {
  run(
    Create { pool_out_ix: 0 },
    create_tx(
      h.pool_output(usd(100), PoolDatum { ..created(usd(100)), index: 1 }),
    ),
  )
}

test create_with_a_rate_other_than_the_settings() fail {
  run(
    Create { pool_out_ix: 0 },
    create_tx(
      h.pool_output(
        usd(100),
        PoolDatum { ..created(usd(100)), rate_bps_year: 0 },
      ),
    ),
  )
}

test create_with_a_third_token() fail {
  run(
    Create { pool_out_ix: 0 },
    create_tx(with_token(h.pool_output(usd(100), created(usd(100))))),
  )
}

test create_at_an_address_with_a_stake_credential() fail {
  let out = h.pool_output(usd(100), created(usd(100)))
  run(
    Create { pool_out_ix: 0 },
    create_tx(
      Output {
        ..out,
        address: Address(
          Script(h.market_hash),
          Some(Inline(VerificationKey(h.stranger_key))),
        ),
      },
    ),
  )
}

test create_without_the_settings() fail {
  run(
    Create { pool_out_ix: 0 },
    Transaction { ..create_ok(), reference_inputs: [] },
  )
}

test create_with_unusable_settings() fail {
  run(
    Create { pool_out_ix: 0 },
    Transaction {
      ..create_ok(),
      reference_inputs: [
        h.market_ref(
          MarketSettings { ..h.settings(), liquidation_threshold_bps: 7000 },
        ),
      ],
    },
  )
}

// ------------------------------------------------------- Deposit, Withdraw

fn pool_tx(cash_in: Int, p: PoolDatum, out: Output, mint: Assets) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.pool_input(cash_in, p), wallet_input(h.provider_key, "w")],
    outputs: [out],
    mint,
  }
}

fn deposit_ok() -> Transaction {
  pool_tx(
    usd(100_100),
    h.pool_datum(),
    h.pool_output(
      usd(101_100),
      PoolDatum { ..h.pool_datum(), total_shares: usd(101_100) },
    ),
    h.mint_one(share_name, usd(1_000)),
  )
}

test deposit_at_par() {
  run(Deposit { amount: usd(1_000), pool_out_ix: 0 }, deposit_ok())
}

/// After a year of interest a share is worth more, so fewer are minted.
test deposit_after_interest() {
  let p = accrued_pool()
  let shares = math.shares_for(usd(1_000), p, usd(40_100))
  and {
    shares == 958_628_615,
    run(
      Deposit { amount: usd(1_000), pool_out_ix: 0 },
      pool_tx(
        usd(40_100),
        h.lent_pool(),
        h.pool_output(
          usd(41_100),
          PoolDatum { ..p, total_shares: p.total_shares + shares },
        ),
        h.mint_one(share_name, shares),
      ),
    ),
  }
}

test deposit_after_interest_without_accruing() fail {
  let p = h.lent_pool()
  run(
    Deposit { amount: usd(1_000), pool_out_ix: 0 },
    pool_tx(
      usd(40_100),
      p,
      h.pool_output(
        usd(41_100),
        PoolDatum { ..p, total_shares: p.total_shares + usd(1_000) },
      ),
      h.mint_one(share_name, usd(1_000)),
    ),
  )
}

test deposit_minting_one_share_too_many() fail {
  run(
    Deposit { amount: usd(1_000), pool_out_ix: 0 },
    pool_tx(
      usd(100_100),
      h.pool_datum(),
      h.pool_output(
        usd(101_100),
        PoolDatum { ..h.pool_datum(), total_shares: usd(101_100) + 1 },
      ),
      h.mint_one(share_name, usd(1_000) + 1),
    ),
  )
}

test deposit_one_unit_short() fail {
  run(
    Deposit { amount: usd(1_000), pool_out_ix: 0 },
    pool_tx(
      usd(100_100),
      h.pool_datum(),
      h.pool_output(
        usd(101_100) - 1,
        PoolDatum { ..h.pool_datum(), total_shares: usd(101_100) },
      ),
      h.mint_one(share_name, usd(1_000)),
    ),
  )
}

test deposit_zero() fail {
  run(
    Deposit { amount: 0, pool_out_ix: 0 },
    pool_tx(
      usd(100_100),
      h.pool_datum(),
      h.pool_output(usd(100_100), h.pool_datum()),
      assets.zero,
    ),
  )
}

test deposit_too_small_for_one_share() fail {
  // At a share price above one, a deposit of one base unit buys no share.
  let p = accrued_pool()
  run(
    Deposit { amount: 1, pool_out_ix: 0 },
    pool_tx(
      usd(40_100),
      h.lent_pool(),
      h.pool_output(usd(40_100) + 1, p),
      assets.zero,
    ),
  )
}

test deposit_with_a_loan_input() fail {
  run(
    Deposit { amount: usd(1_000), pool_out_ix: 0 },
    Transaction {
      ..deposit_ok(),
      inputs: [
        h.pool_input(usd(100_100), h.pool_datum()),
        h.loan_input(h.loan_datum()),
      ],
    },
  )
}

test deposit_stuffing_the_pool_with_a_token() fail {
  run(
    Deposit { amount: usd(1_000), pool_out_ix: 0 },
    Transaction {
      ..deposit_ok(),
      outputs: [
        with_token(
          h.pool_output(
            usd(101_100),
            PoolDatum { ..h.pool_datum(), total_shares: usd(101_100) },
          ),
        ),
      ],
    },
  )
}

fn withdraw_ok() -> Transaction {
  pool_tx(
    usd(100_100),
    h.pool_datum(),
    h.pool_output(
      usd(99_100),
      PoolDatum { ..h.pool_datum(), total_shares: usd(99_100) },
    ),
    h.mint_one(share_name, -usd(1_000)),
  )
}

test withdraw_at_par() {
  run(Withdraw { shares: usd(1_000), pool_out_ix: 0 }, withdraw_ok())
}

test withdraw_after_interest() {
  let p = accrued_pool()
  let paid = math.withdrawal_for(usd(1_000), p, usd(40_100))
  and {
    paid == 1_043_156_843,
    run(
      Withdraw { shares: usd(1_000), pool_out_ix: 0 },
      pool_tx(
        usd(40_100),
        h.lent_pool(),
        h.pool_output(
          usd(40_100) - paid,
          PoolDatum { ..p, total_shares: p.total_shares - usd(1_000) },
        ),
        h.mint_one(share_name, -usd(1_000)),
      ),
    ),
  }
}

test withdraw_one_unit_too_many() fail {
  run(
    Withdraw { shares: usd(1_000), pool_out_ix: 0 },
    pool_tx(
      usd(100_100),
      h.pool_datum(),
      h.pool_output(
        usd(99_100) - 1,
        PoolDatum { ..h.pool_datum(), total_shares: usd(99_100) },
      ),
      h.mint_one(share_name, -usd(1_000)),
    ),
  )
}

test withdraw_burning_fewer_shares() fail {
  run(
    Withdraw { shares: usd(1_000), pool_out_ix: 0 },
    Transaction { ..withdraw_ok(), mint: h.mint_one(share_name, -usd(999)) },
  )
}

test withdraw_more_than_the_cash() fail {
  // 60,000 is lent out: 50,000 shares are worth more than the 40,100 of cash.
  let p = accrued_pool()
  let paid = math.withdrawal_for(usd(50_000), p, usd(40_100))
  run(
    Withdraw { shares: usd(50_000), pool_out_ix: 0 },
    pool_tx(
      usd(40_100),
      h.lent_pool(),
      h.pool_output(
        usd(40_100) - paid,
        PoolDatum { ..p, total_shares: p.total_shares - usd(50_000) },
      ),
      h.mint_one(share_name, -usd(50_000)),
    ),
  )
}

// ------------------------------------------------------------------ Borrow

fn borrow_tx(pool_out: Output, loan: LoanDatum) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      h.pool_input(usd(100_100), h.pool_datum()),
      h.collateral_input(h.borrower_key, usd(50)),
    ],
    reference_inputs: h.refs(),
    outputs: [pool_out, h.loan_output(loan)],
    mint: h.mint_one(h.loan_id(), 1),
  }
}

fn lent(cash: Int, norm: Int) -> Output {
  h.pool_output(cash, PoolDatum { ..h.pool_datum(), borrowed_norm: norm })
}

fn borrow_ok() -> Transaction {
  borrow_tx(lent(usd(40_100), usd(60_000)), h.loan_datum())
}

fn borrow(amount: Int) -> Action {
  Borrow { amount, pool_out_ix: 0, loan_out_ix: 1 }
}

fn with_refs(self: Transaction, refs: List<Input>) -> Transaction {
  Transaction { ..self, reference_inputs: refs }
}

test borrow_the_demo_loan() {
  run(borrow(usd(60_000)), borrow_ok())
}

test borrow_right_at_the_limit() {
  run(
    borrow(usd(70_000)),
    borrow_tx(
      lent(usd(30_100), usd(70_000)),
      LoanDatum { ..h.loan_datum(), debt_norm: usd(70_000) },
    ),
  )
}

test borrow_one_unit_over_the_limit() fail {
  run(
    borrow(usd(70_000) + 1),
    borrow_tx(
      lent(usd(30_100) - 1, usd(70_000) + 1),
      LoanDatum { ..h.loan_datum(), debt_norm: usd(70_000) + 1 },
    ),
  )
}

/// After a year at 8% the index is 1.08: the loan records 60,000 / 1.08.
test borrow_after_interest_records_a_normalized_debt() {
  let p = accrued_pool()
  let norm = math.norm_of_borrow(usd(10_000), p.index)
  and {
    norm == 9_259_259_260,
    run(
      borrow(usd(10_000)),
      Transaction {
        ..h.base(),
        inputs: [
          h.pool_input(usd(40_100), h.lent_pool()),
          h.collateral_input(h.borrower_key, usd(50)),
        ],
        reference_inputs: h.refs(),
        outputs: [
          h.pool_output(
            usd(30_100),
            PoolDatum { ..p, borrowed_norm: p.borrowed_norm + norm },
          ),
          h.loan_output(LoanDatum { ..h.loan_datum(), debt_norm: norm }),
        ],
        mint: h.mint_one(h.loan_id(), 1),
      },
    ),
  }
}

test borrow_syncs_a_new_rate() {
  let s = MarketSettings { ..h.settings(), rate_bps_year: 1200 }
  run(
    borrow(usd(60_000)),
    with_refs(
      borrow_tx(
        h.pool_output(
          usd(40_100),
          PoolDatum {
            ..h.pool_datum(),
            borrowed_norm: usd(60_000),
            rate_bps_year: 1200,
          },
        ),
        h.loan_datum(),
      ),
      [h.market_ref(s), h.price_ref(math.demo_price)],
    ),
  )
}

test borrow_without_syncing_a_new_rate() fail {
  let s = MarketSettings { ..h.settings(), rate_bps_year: 1200 }
  run(
    borrow(usd(60_000)),
    with_refs(borrow_ok(), [h.market_ref(s), h.price_ref(math.demo_price)]),
  )
}

test borrow_recording_less_debt() fail {
  run(
    borrow(usd(60_000)),
    borrow_tx(
      lent(usd(40_100), usd(60_000) - 1),
      LoanDatum { ..h.loan_datum(), debt_norm: usd(60_000) - 1 },
    ),
  )
}

test borrow_takes_more_than_the_amount_from_the_pool() fail {
  run(
    borrow(usd(60_000)),
    borrow_tx(lent(usd(40_100) - 1, usd(60_000)), h.loan_datum()),
  )
}

test borrow_without_counting_it_in_the_pool() fail {
  run(borrow(usd(60_000)), borrow_tx(lent(usd(40_100), 0), h.loan_datum()))
}

test borrow_more_than_the_cash() fail {
  run(
    borrow(usd(100_101)),
    borrow_tx(
      lent(0, usd(100_101)),
      LoanDatum {
        ..h.loan_datum(),
        debt_norm: usd(100_101),
        collateral_qty: usd(100),
      },
    ),
  )
}

test borrow_zero() fail {
  run(
    borrow(0),
    borrow_tx(
      lent(usd(100_100), 0),
      LoanDatum { ..h.loan_datum(), debt_norm: 0 },
    ),
  )
}

test borrow_at_an_old_price() fail {
  run(
    borrow(usd(60_000)),
    with_refs(
      borrow_ok(),
      [
        h.market_ref(h.settings()),
        h.oracle_ref(math.demo_price, h.later - h.hour - 1, h.now + h.hour),
      ],
    ),
  )
}

test borrow_at_an_expired_price() fail {
  run(
    borrow(usd(60_000)),
    with_refs(
      borrow_ok(),
      [
        h.market_ref(h.settings()),
        h.oracle_ref(math.demo_price, h.now, h.later - 1),
      ],
    ),
  )
}

test borrow_at_the_oldest_price_accepted() {
  run(
    borrow(usd(60_000)),
    with_refs(
      borrow_ok(),
      [
        h.market_ref(h.settings()),
        h.oracle_ref(math.demo_price, h.later - h.hour, h.later),
      ],
    ),
  )
}

test borrow_without_a_price() fail {
  run(borrow(usd(60_000)), with_refs(borrow_ok(), [h.market_ref(h.settings())]))
}

test borrow_with_a_feed_the_settings_do_not_name() fail {
  run(
    borrow(usd(60_000)),
    with_refs(
      borrow_ok(),
      [
        h.market_ref(MarketSettings { ..h.settings(), oracle_name: "Other" }),
        h.price_ref(math.demo_price),
      ],
    ),
  )
}

test borrow_with_a_feed_in_another_format() fail {
  run(
    borrow(usd(60_000)),
    with_refs(borrow_ok(), [h.market_ref(h.settings()), h.shared_data_feed()]),
  )
}

test borrow_at_a_zero_price() fail {
  run(
    borrow(usd(60_000)),
    with_refs(borrow_ok(), [h.market_ref(h.settings()), h.price_ref(0)]),
  )
}

test borrow_without_the_settings() fail {
  run(
    borrow(usd(60_000)),
    with_refs(borrow_ok(), [h.price_ref(math.demo_price)]),
  )
}

test borrow_with_a_range_wider_than_ten_minutes() fail {
  run(
    borrow(usd(60_000)),
    Transaction {
      ..borrow_ok(),
      validity_range: interval.between(h.now, h.now + max_range_ms + 1),
    },
  )
}

test borrow_with_an_open_range() fail {
  run(
    borrow(usd(60_000)),
    Transaction { ..borrow_ok(), validity_range: interval.after(h.now) },
  )
}

test borrow_loan_output_at_a_key_address() fail {
  let loan = h.loan_output(h.loan_datum())
  run(
    borrow(usd(60_000)),
    Transaction {
      ..borrow_ok(),
      outputs: [
        lent(usd(40_100), usd(60_000)),
        Output { ..loan, address: h.wallet(h.borrower_key) },
      ],
    },
  )
}

test borrow_loan_output_owned_by_another_script() fail {
  let loan = h.loan_output(h.loan_datum())
  run(
    borrow(usd(60_000)),
    Transaction {
      ..borrow_ok(),
      outputs: [
        lent(usd(40_100), usd(60_000)),
        Output { ..loan, address: h.plb_of(Script(h.other_policy)) },
      ],
    },
  )
}

test borrow_loan_output_with_a_third_token() fail {
  run(
    borrow(usd(60_000)),
    Transaction {
      ..borrow_ok(),
      outputs: [
        lent(usd(40_100), usd(60_000)),
        with_token(h.loan_output(h.loan_datum())),
      ],
    },
  )
}

test borrow_with_collateral_that_disagrees_with_the_datum() fail {
  let loan = h.loan_output(h.loan_datum())
  run(
    borrow(usd(60_000)),
    Transaction {
      ..borrow_ok(),
      outputs: [
        lent(usd(40_100), usd(60_000)),
        Output { ..loan, value: h.loan_value(usd(49)) },
      ],
    },
  )
}

test borrow_without_minting_the_loan_nft() fail {
  run(borrow(usd(60_000)), Transaction { ..borrow_ok(), mint: assets.zero })
}

test borrow_a_loan_nft_with_another_name() fail {
  run(
    borrow(usd(60_000)),
    Transaction { ..borrow_ok(), mint: h.mint_one("other", 1) },
  )
}

test borrow_with_a_loan_input() fail {
  run(
    borrow(usd(60_000)),
    Transaction {
      ..borrow_ok(),
      inputs: [
        h.pool_input(usd(100_100), h.pool_datum()),
        h.loan_input(h.loan_datum()),
      ],
    },
  )
}

// ------------------------------------------------------------------- Repay
// The demo loan a year later: index 1.08, debt 64,800.

fn repay_tx(pool_out: Output, loan_out: Output, mint: Assets) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      h.pool_input(usd(40_100), h.lent_pool()),
      h.loan_input(h.loan_datum()),
    ],
    outputs: [pool_out, loan_out],
    mint,
  }
}

fn repaid(cash: Int, norm: Int) -> Output {
  h.pool_output(cash, PoolDatum { ..accrued_pool(), borrowed_norm: norm })
}

fn returned(owner: Credential, qty: Int) -> Output {
  Output {
    address: h.plb_of(owner),
    value: assets.from_lovelace(2_000_000)
      |> assets.add(h.collateral_policy, h.collateral_name, qty),
    datum: InlineDatum(h.loan_id()),
    reference_script: None,
  }
}

fn repay(amount: Int) -> Action {
  Repay { amount, pool_out_ix: 0, loan_out_ix: 1 }
}

fn repay_all_ok() -> Transaction {
  repay_tx(
    repaid(usd(104_900), 0),
    returned(VerificationKey(h.borrower_key), usd(50)),
    h.mint_one(h.loan_id(), -1),
  )
}

fn partial_reduce() -> Int {
  math.norm_of_repay(usd(10_000), accrued_pool().index)
}

fn repay_part_ok() -> Transaction {
  let left = usd(60_000) - partial_reduce()
  repay_tx(
    repaid(usd(50_100), left),
    h.loan_output(LoanDatum { ..h.loan_datum(), debt_norm: left }),
    assets.zero,
  )
}

test repay_the_whole_debt_with_its_interest() {
  run(repay(usd(64_800)), repay_all_ok())
}

test repay_a_part() {
  partial_reduce() == 9_259_259_259 && run(repay(usd(10_000)), repay_part_ok())
}

test repay_only_the_principal_as_if_it_were_everything() fail {
  run(
    repay(usd(60_000)),
    repay_tx(
      repaid(usd(100_100), 0),
      returned(VerificationKey(h.borrower_key), usd(50)),
      h.mint_one(h.loan_id(), -1),
    ),
  )
}

test repay_more_than_the_debt() fail {
  run(
    repay(usd(64_800) + 1),
    repay_tx(
      repaid(usd(104_900) + 1, 0),
      returned(VerificationKey(h.borrower_key), usd(50)),
      h.mint_one(h.loan_id(), -1),
    ),
  )
}

test repay_zero() fail {
  run(
    repay(0),
    repay_tx(
      repaid(usd(40_100), usd(60_000)),
      h.loan_output(h.loan_datum()),
      assets.zero,
    ),
  )
}

test repay_a_part_paying_the_pool_one_unit_less() fail {
  let left = usd(60_000) - partial_reduce()
  run(
    repay(usd(10_000)),
    repay_tx(
      repaid(usd(50_100) - 1, left),
      h.loan_output(LoanDatum { ..h.loan_datum(), debt_norm: left }),
      assets.zero,
    ),
  )
}

test repay_a_part_clearing_one_unit_more_debt() fail {
  let left = usd(60_000) - partial_reduce() - 1
  run(
    repay(usd(10_000)),
    repay_tx(
      repaid(usd(50_100), left + 1),
      h.loan_output(LoanDatum { ..h.loan_datum(), debt_norm: left }),
      assets.zero,
    ),
  )
}

test repay_a_part_taking_collateral() fail {
  let left = usd(60_000) - partial_reduce()
  run(
    repay(usd(10_000)),
    repay_tx(
      repaid(usd(50_100), left),
      h.loan_output(
        LoanDatum { ..h.loan_datum(), debt_norm: left, collateral_qty: usd(49) },
      ),
      assets.zero,
    ),
  )
}

test repay_all_returning_the_collateral_to_another_owner() fail {
  run(
    repay(usd(64_800)),
    Transaction {
      ..repay_all_ok(),
      outputs: [
        repaid(usd(104_900), 0),
        returned(VerificationKey(h.stranger_key), usd(50)),
      ],
    },
  )
}

test repay_all_returning_less_collateral() fail {
  run(
    repay(usd(64_800)),
    Transaction {
      ..repay_all_ok(),
      outputs: [
        repaid(usd(104_900), 0),
        returned(VerificationKey(h.borrower_key), usd(49)),
      ],
    },
  )
}

test repay_all_without_burning_the_nft() fail {
  run(repay(usd(64_800)), Transaction { ..repay_all_ok(), mint: assets.zero })
}

test repay_all_leaving_the_debt_in_the_pool() fail {
  run(
    repay(usd(64_800)),
    Transaction {
      ..repay_all_ok(),
      outputs: [
        repaid(usd(104_900), usd(60_000)),
        returned(VerificationKey(h.borrower_key), usd(50)),
      ],
    },
  )
}

test repay_without_the_pool() fail {
  run(
    repay(usd(64_800)),
    Transaction { ..repay_all_ok(), inputs: [h.loan_input(h.loan_datum())] },
  )
}

test repay_with_two_loan_inputs() fail {
  let other = h.loan_input(h.loan_datum())
  run(
    repay(usd(64_800)),
    Transaction {
      ..repay_all_ok(),
      inputs: [
        h.pool_input(usd(40_100), h.lent_pool()),
        h.loan_input(h.loan_datum()),
        Input { ..other, output_reference: h.ref("loan 2", 0) },
      ],
    },
  )
}

test repay_a_loan_input_without_its_nft() fail {
  let loan = h.loan_input(h.loan_datum())
  run(
    repay(usd(64_800)),
    Transaction {
      ..repay_all_ok(),
      inputs: [
        h.pool_input(usd(40_100), h.lent_pool()),
        Input {
          ..loan,
          output: Output {
            ..loan.output,
            value: assets.from_lovelace(2_000_000)
              |> assets.add(h.collateral_policy, h.collateral_name, usd(50)),
          },
        },
      ],
    },
  )
}

// ---------------------------------------------------------- AddCollateral

fn add_tx(next: LoanDatum) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      h.loan_input(h.loan_datum()),
      h.collateral_input(h.borrower_key, usd(10)),
    ],
    outputs: [h.loan_output(next)],
  }
}

test add_collateral() {
  run(
    AddCollateral { loan_out_ix: 0 },
    add_tx(LoanDatum { ..h.loan_datum(), collateral_qty: usd(60) }),
  )
}

/// Adding collateral reads no time: it needs no validity range.
test add_collateral_without_a_range() {
  run(
    AddCollateral { loan_out_ix: 0 },
    Transaction {
      ..add_tx(LoanDatum { ..h.loan_datum(), collateral_qty: usd(60) }),
      validity_range: interval.everything,
    },
  )
}

test add_no_collateral() fail {
  run(AddCollateral { loan_out_ix: 0 }, add_tx(h.loan_datum()))
}

test add_collateral_changing_the_debt() fail {
  run(
    AddCollateral { loan_out_ix: 0 },
    add_tx(
      LoanDatum { ..h.loan_datum(), collateral_qty: usd(60), debt_norm: 1 },
    ),
  )
}

test add_collateral_changing_the_owner() fail {
  run(
    AddCollateral { loan_out_ix: 0 },
    add_tx(
      LoanDatum {
        ..h.loan_datum(),
        collateral_qty: usd(60),
        owner: VerificationKey(h.stranger_key),
      },
    ),
  )
}

// ----------------------------------------------------- WithdrawCollateral
// Debt 64,800 at 2,000: 47 tXAU is the least that stays under 70%.

fn take_tx(qty_left: Int, signer: ByteArray) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.loan_input(h.loan_datum())],
    reference_inputs: [h.pool_input(usd(40_100), h.lent_pool()), ..h.refs()],
    outputs: [
      h.loan_output(LoanDatum { ..h.loan_datum(), collateral_qty: qty_left }),
    ],
    extra_signatories: [signer],
  }
}

test withdraw_collateral_that_keeps_the_loan_borrowable() {
  run(
    WithdrawCollateral { qty: usd(3), loan_out_ix: 0 },
    take_tx(usd(47), h.borrower_key),
  )
}

test withdraw_collateral_past_the_limit() fail {
  run(
    WithdrawCollateral { qty: usd(4), loan_out_ix: 0 },
    take_tx(usd(46), h.borrower_key),
  )
}

test withdraw_collateral_by_someone_else() fail {
  run(
    WithdrawCollateral { qty: usd(3), loan_out_ix: 0 },
    take_tx(usd(47), h.stranger_key),
  )
}

test withdraw_collateral_disagreeing_with_qty() fail {
  run(
    WithdrawCollateral { qty: usd(2), loan_out_ix: 0 },
    take_tx(usd(47), h.borrower_key),
  )
}

test withdraw_collateral_without_the_pool() fail {
  run(
    WithdrawCollateral { qty: usd(3), loan_out_ix: 0 },
    Transaction {
      ..take_tx(usd(47), h.borrower_key),
      reference_inputs: h.refs(),
    },
  )
}

test withdraw_collateral_at_an_old_price() fail {
  run(
    WithdrawCollateral { qty: usd(3), loan_out_ix: 0 },
    Transaction {
      ..take_tx(usd(47), h.borrower_key),
      reference_inputs: [
        h.pool_input(usd(40_100), h.lent_pool()),
        h.market_ref(h.settings()),
        h.oracle_ref(math.demo_price, h.now - 2 * h.hour, h.now + h.hour),
      ],
    },
  )
}

test withdraw_collateral_spending_the_pool() fail {
  let t = take_tx(usd(47), h.borrower_key)
  run(
    WithdrawCollateral { qty: usd(3), loan_out_ix: 0 },
    Transaction {
      ..t,
      inputs: [h.pool_input(usd(40_100), h.lent_pool()), ..t.inputs],
    },
  )
}

// --------------------------------------------------------------- Liquidate
// The demo loan a year later (debt 64,800, reserve 480), the price at 1,600.

fn liquidate_tx(
  price: Int,
  pool_out: Output,
  borrower_out: Output,
  mint: Assets,
) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      h.pool_input(usd(40_100), h.lent_pool()),
      h.loan_input(h.loan_datum()),
      wallet_input(h.liquidator_key, "liquidator"),
    ],
    reference_inputs: [h.market_ref(h.settings()), h.price_ref(price)],
    outputs: [pool_out, borrower_out],
    mint,
  }
}

fn liquidated(cash: Int, reserve: Int) -> Output {
  h.pool_output(cash, PoolDatum { ..accrued_pool(), borrowed_norm: 0, reserve })
}

fn surplus(qty: Int) -> Output {
  h.payout(h.wallet(h.borrower_key), qty, h.loan_id())
}

const liquidate = Liquidate { pool_out_ix: 0, borrower_out_ix: 1 }

fn liquidate_ok() -> Transaction {
  liquidate_tx(
    1_600_000_000,
    liquidated(usd(104_900), usd(480)),
    surplus(usd(11_200)),
    h.mint_one(h.loan_id(), -1),
  )
}

test liquidate_with_a_surplus_for_the_borrower() {
  run(liquidate, liquidate_ok())
}

test liquidate_with_a_shortfall_the_reserve_absorbs_first() {
  run(
    liquidate,
    liquidate_tx(
      1_200_000_000,
      liquidated(usd(97_100), 0),
      surplus(0),
      h.mint_one(h.loan_id(), -1),
    ),
  )
}

test liquidate_a_loan_under_the_threshold() fail {
  run(
    liquidate,
    liquidate_tx(
      math.demo_price,
      liquidated(usd(104_900), usd(480)),
      surplus(usd(30_200)),
      h.mint_one(h.loan_id(), -1),
    ),
  )
}

test liquidate_paying_the_pool_one_unit_less() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [liquidated(usd(104_900) - 1, usd(480)), surplus(usd(11_200))],
    },
  )
}

test liquidate_short_of_the_surplus() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [liquidated(usd(104_900), usd(480)), surplus(usd(11_200) - 1)],
    },
  )
}

test liquidate_surplus_without_the_loan_id() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [
        liquidated(usd(104_900), usd(480)),
        h.payout(h.wallet(h.borrower_key), usd(11_200), #""),
      ],
    },
  )
}

test liquidate_surplus_to_someone_else() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [
        liquidated(usd(104_900), usd(480)),
        h.payout(h.wallet(h.stranger_key), usd(11_200), h.loan_id()),
      ],
    },
  )
}

test liquidate_without_burning_the_nft() fail {
  run(liquidate, Transaction { ..liquidate_ok(), mint: assets.zero })
}

test liquidate_keeping_the_reserve_after_a_shortfall() fail {
  run(
    liquidate,
    liquidate_tx(
      1_200_000_000,
      liquidated(usd(97_100), usd(480)),
      surplus(0),
      h.mint_one(h.loan_id(), -1),
    ),
  )
}

test liquidate_at_an_old_price() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      reference_inputs: [
        h.market_ref(h.settings()),
        h.oracle_ref(1_600_000_000, h.now - 2 * h.hour, h.now + h.hour),
      ],
    },
  )
}

test liquidate_naming_the_pool_as_the_borrower_output() fail {
  run(
    Liquidate { pool_out_ix: 0, borrower_out_ix: 0 },
    Transaction {
      ..liquidate_ok(),
      outputs: [liquidated(usd(104_900), usd(480))],
    },
  )
}

// ------------------------------------------------------------ Sync, Collect

fn sync_tx(s: MarketSettings, out: Output) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.pool_input(usd(40_100), h.lent_pool())],
    reference_inputs: [h.market_ref(s)],
    outputs: [out],
  }
}

test sync_a_new_rate_after_accruing_at_the_old_one() {
  let s = MarketSettings { ..h.settings(), rate_bps_year: 1200, fee_bps: 2000 }
  run(
    Sync { pool_out_ix: 0 },
    sync_tx(s, h.pool_output(usd(40_100), math.sync(accrued_pool(), s))),
  )
}

test sync_accruing_at_the_new_rate() fail {
  let s = MarketSettings { ..h.settings(), rate_bps_year: 1200 }
  run(
    Sync { pool_out_ix: 0 },
    sync_tx(
      s,
      h.pool_output(
        usd(40_100),
        math.accrue(math.sync(h.lent_pool(), s), h.now),
      ),
    ),
  )
}

test sync_keeping_the_old_rate() fail {
  let s = MarketSettings { ..h.settings(), rate_bps_year: 1200 }
  run(
    Sync { pool_out_ix: 0 },
    sync_tx(s, h.pool_output(usd(40_100), accrued_pool())),
  )
}

test sync_taking_cash() fail {
  run(
    Sync { pool_out_ix: 0 },
    sync_tx(h.settings(), h.pool_output(usd(40_000), accrued_pool())),
  )
}

fn collect_tx(out: Output, treasury: Output) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.pool_input(usd(40_100), h.lent_pool())],
    outputs: [out, treasury],
  }
}

fn collected(cash: Int, reserve: Int) -> Output {
  h.pool_output(cash, PoolDatum { ..accrued_pool(), reserve })
}

fn to_treasury(qty: Int) -> Output {
  h.payout(h.wallet(h.treasury_key), qty, Void)
}

const collect =
  Collect { amount: 480_000_000, pool_out_ix: 0, treasury_out_ix: 1 }

test collect_the_reserve() {
  run(collect, collect_tx(collected(usd(39_620), 0), to_treasury(usd(480))))
}

test collect_more_than_the_reserve() fail {
  run(
    Collect { amount: usd(481), pool_out_ix: 0, treasury_out_ix: 1 },
    collect_tx(collected(usd(39_619), -usd(1)), to_treasury(usd(481))),
  )
}

test collect_to_another_address() fail {
  run(
    collect,
    collect_tx(
      collected(usd(39_620), 0),
      h.payout(h.wallet(h.stranger_key), usd(480), Void),
    ),
  )
}

test collect_without_reducing_the_reserve() fail {
  run(
    collect,
    collect_tx(collected(usd(39_620), usd(480)), to_treasury(usd(480))),
  )
}

// ------------------------------------------------------- spend and mint

test spend_the_pool_with_the_market_withdrawal() {
  market.spend(
    h.cfg(),
    None,
    Void,
    h.pool_ref(),
    Transaction { ..h.base(), inputs: [h.pool_input(usd(1), h.pool_datum())] },
  )
}

test spend_the_pool_without_the_market_withdrawal() fail {
  market.spend(
    h.cfg(),
    None,
    Void,
    h.pool_ref(),
    Transaction {
      ..h.base(),
      inputs: [h.pool_input(usd(1), h.pool_datum())],
      withdrawals: [],
    },
  )
}

test mint_with_the_market_withdrawal() {
  market.mint(h.cfg(), Void, h.market_hash, h.base())
}

test mint_without_the_market_withdrawal() fail {
  market.mint(
    h.cfg(),
    Void,
    h.market_hash,
    Transaction { ..h.base(), withdrawals: [] },
  )
}

test a_mint_the_action_does_not_state() fail {
  run(
    Deposit { amount: usd(1_000), pool_out_ix: 0 },
    Transaction {
      ..deposit_ok(),
      mint: assets.add(
        h.mint_one(share_name, usd(1_000)),
        h.market_hash,
        "extra",
        1,
      ),
    },
  )
}
