//// `market`: one lender pool per UTxO and one loan per UTxO, in the shape of
//// FluidTokens' lending v4, written on ContractsLibrary. Every rule lives in
//// the `withdraw` handler, which runs once per transaction; `spend` and
//// `mint` only ask for that withdrawal. The script is also the CIP-113 owner
//// of every loan's collateral. Spec: `spec/lending.md`.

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
  Action, AddCollateral, Borrow, Call, IssuerAttestation, Liquidate, LoanDatum,
  Manage, MarketConfig, MarketSettings, Open, Pay, PoolDatum,
}

/// Name of the NFT of both Settings instances.
pub const settings_token_name: AssetName = "settings"

/// Widest validity range accepted where time is read.
pub const max_range_ms = 600_000

validator market(cfg: MarketConfig) {
  withdraw(action: Action, account: Credential, self: Transaction) {
    expect Script(own) = account
    let pools = pool_inputs(self, own)
    let loans = loan_inputs(self, cfg, own)
    let minted = self.mint |> assets.tokens(own) |> dict.to_pairs
    when action is {
      Open { pool_out_ix } -> {
        expect [] = pools
        expect [] = loans
        expect Some(first) = list.head(self.inputs)
        let pool_id = id_of(first.output_reference)
        expect [Pair(name, 1)] = minted
        expect Some(out) = list.at(self.outputs, pool_out_ix)
        expect _: PoolDatum = pool_output(out, cfg, own, pool_id)
        name == pool_id
      }

      Manage { pool_out_ix } -> {
        expect [pool_in] = pools
        expect [] = loans
        let (pool_id, pool) = pool_of(pool_in, own)
        expect
          is_authorized(pool.owner, self.extra_signatories, self.withdrawals)
        when pool_out_ix is {
          Some(ix) -> {
            expect [] = minted
            expect Some(out) = list.at(self.outputs, ix)
            expect _: PoolDatum = pool_output(out, cfg, own, pool_id)
            out.address == pool_in.output.address
          }
          None -> minted == [Pair(pool_id, -1)]
        }
      }

      Borrow { amount, term_ms, pool_out_ix, loan_out_ix } -> {
        expect [pool_in] = pools
        expect [] = loans
        let (_, pool) = pool_of(pool_in, own)
        let (_lower, upper) = bounds(self)
        let settings = read_market(self, cfg)
        let attestation = read_issuer(self, cfg)
        let id = id_of(pool_in.output_reference)
        expect [Pair(name, 1)] = minted
        expect Some(pool_out) = list.at(self.outputs, pool_out_ix)
        expect Some(loan_out) = list.at(self.outputs, loan_out_ix)
        let loan = loan_output(loan_out, cfg, own, id)
        let (stable_policy, stable_name) = cfg.stable
        and {
          name == id,
          upper <= attestation.price_valid_until,
          amount > 0,
          term_ms > 0,
          term_ms <= pool.max_term_ms,
          term_ms <= settings.max_term_ms,
          pool_out.address == pool_in.output.address,
          pool_out.datum == pool_in.output.datum,
          pool_out.reference_script == None,
          pool_out.value == assets.add(
            pool_in.output.value,
            stable_policy,
            stable_name,
            -amount,
          ),
          loan == LoanDatum {
            ..loan,
            lender: pool.repay_to,
            principal_left: amount,
            interest_left: math.interest(amount, pool.rate_bps_year, term_ms),
            due: upper + term_ms,
            fee_bps: settings.fee_bps,
            lovelace: assets.lovelace_of(loan_out.value),
            call_deadline: None,
          },
          loan.collateral_qty > 0,
          math.is_healthy(
            amount + loan.interest_left,
            loan.collateral_qty,
            attestation,
            settings.max_ltv_bps,
          ),
        }
      }

      Pay { amount, next_out_ix, lender_out_ix, treasury_out_ix } -> {
        expect [] = pools
        expect [loan_in] = loans
        let (id, loan) = loan_of(loan_in, own)
        let debt = loan.principal_left + loan.interest_left
        let (interest_part, principal_part) = math.split_payment(
          amount,
          loan.interest_left,
        )
        let fee = math.fee(interest_part, loan.fee_bps)
        expect Some(next_out) = list.at(self.outputs, next_out_ix)
        and {
          amount > 0,
          amount <= debt,
          paid(self, cfg, lender_out_ix, loan.lender, amount - fee, id),
          treasury_paid(self, cfg, treasury_out_ix, lender_out_ix, fee, id),
          if amount == debt {
            and {
              minted == [Pair(id, -1)],
              next_out.address == Address(
                Script(cfg.plb),
                Some(Inline(loan.borrower_owner)),
              ),
              collateral_of(next_out.value, cfg) >= loan.collateral_qty,
              assets.lovelace_of(next_out.value) >= loan.lovelace,
              next_out.datum == InlineDatum(id),
            }
          } else {
            let next = loan_output(next_out, cfg, own, id)
            and {
              minted == [],
              next == LoanDatum {
                ..loan,
                principal_left: loan.principal_left - principal_part,
                interest_left: loan.interest_left - interest_part,
                call_deadline: next.call_deadline,
              },
              call_deadline_ok(self, cfg, loan, next),
            }
          },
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
          next == LoanDatum {
            ..loan,
            collateral_qty: next.collateral_qty,
            call_deadline: next.call_deadline,
          },
          call_deadline_ok(self, cfg, loan, next),
        }
      }

      Call { loan_out_ix } -> {
        expect [] = pools
        expect [loan_in] = loans
        let (id, loan) = loan_of(loan_in, own)
        let (_, upper) = bounds(self)
        let settings = read_market(self, cfg)
        let attestation = read_issuer(self, cfg)
        expect Some(out) = list.at(self.outputs, loan_out_ix)
        let next = loan_output(out, cfg, own, id)
        and {
          minted == [],
          upper <= attestation.price_valid_until,
          loan.call_deadline == None,
          !math.is_healthy(
            loan.principal_left + loan.interest_left,
            loan.collateral_qty,
            attestation,
            settings.max_ltv_bps,
          ),
          out.value == loan_in.output.value,
          next == LoanDatum {
            ..loan,
            call_deadline: Some(upper + settings.grace_ms),
          },
        }
      }

      Liquidate { lender_out_ix, treasury_out_ix, borrower_out_ix } -> {
        expect [] = pools
        expect [loan_in] = loans
        let (id, loan) = loan_of(loan_in, own)
        let (lower, _) = bounds(self)
        let settings = read_market(self, cfg)
        let attestation = read_issuer(self, cfg)
        let debt = loan.principal_left + loan.interest_left
        let healthy = math.is_healthy(
          debt,
          loan.collateral_qty,
          attestation,
          settings.max_ltv_bps,
        )
        let sale = math.sale_amount(
          loan.collateral_qty,
          attestation,
          settings.liquidation_discount_bps,
        )
        let (to_lender, interest_part, surplus) = math.split_liquidation(
          sale,
          loan.principal_left,
          loan.interest_left,
        )
        let fee = math.fee(interest_part, loan.fee_bps)
        expect Some(borrower_out) = list.at(self.outputs, borrower_out_ix)
        let (stable_policy, stable_name) = cfg.stable
        and {
          minted == [Pair(id, -1)],
          list.any(
            settings.liquidators,
            fn(key) { list.has(self.extra_signatories, key) },
          ),
          lower > loan.due || when loan.call_deadline is {
            Some(deadline) -> lower > deadline && !healthy
            None -> False
          },
          paid(self, cfg, lender_out_ix, loan.lender, to_lender - fee, id),
          treasury_paid(self, cfg, treasury_out_ix, lender_out_ix, fee, id),
          borrower_out_ix != lender_out_ix,
          borrower_out_ix != treasury_out_ix || fee == 0,
          borrower_out.address == loan.borrower,
          borrower_out.datum == InlineDatum(id),
          assets.lovelace_of(borrower_out.value) >= loan.lovelace,
          assets.quantity_of(borrower_out.value, stable_policy, stable_name) >= surplus,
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

/// Pool and loan ids: the hash of a spent input's reference, so unique.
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

/// The pool's id (its NFT name) and datum. Fails on a UTxO with no pool NFT.
fn pool_of(input: Input, own: ByteArray) -> (ByteArray, PoolDatum) {
  expect [Pair(pool_id, 1)] = input.output.value
    |> assets.tokens(own)
    |> dict.to_pairs
  expect InlineDatum(raw) = input.output.datum
  expect pool: PoolDatum = raw
  (pool_id, pool)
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

/// A pool output: market payment credential, only lovelace, its NFT and
/// USDrf, a usable inline datum, no reference script.
fn pool_output(
  out: Output,
  cfg: MarketConfig,
  own: ByteArray,
  pool_id: ByteArray,
) -> PoolDatum {
  expect out.address.payment_credential == Script(own)
  expect out.reference_script == None
  expect assets.quantity_of(out.value, own, pool_id) == 1
  expect only_holds(out.value, [(own, pool_id), cfg.stable])
  expect InlineDatum(raw) = out.datum
  expect pool: PoolDatum = raw
  expect math.pool_usable(pool)
  pool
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

fn collateral_of(value: Assets, cfg: MarketConfig) -> Int {
  let (policy, name) = cfg.collateral
  assets.quantity_of(value, policy, name)
}

/// The output at `ix` goes to `to`, carries the loan id and at least `qty` USDrf.
fn paid(
  self: Transaction,
  cfg: MarketConfig,
  ix: Int,
  to: Address,
  qty: Int,
  id: ByteArray,
) -> Bool {
  expect Some(out) = list.at(self.outputs, ix)
  let (policy, name) = cfg.stable
  and {
    out.address == to,
    out.datum == InlineDatum(id),
    assets.quantity_of(out.value, policy, name) >= qty,
  }
}

fn treasury_paid(
  self: Transaction,
  cfg: MarketConfig,
  ix: Int,
  lender_ix: Int,
  fee: Int,
  id: ByteArray,
) -> Bool {
  if fee > 0 {
    and {
      ix != lender_ix,
      paid(self, cfg, ix, cfg.treasury, fee, id),
    }
  } else {
    True
  }
}

/// `call_deadline` stays, or is cleared when the settings say the loan is
/// healthy at a fresh price. Clearing is the only change allowed.
fn call_deadline_ok(
  self: Transaction,
  cfg: MarketConfig,
  before: LoanDatum,
  after: LoanDatum,
) -> Bool {
  if after.call_deadline == before.call_deadline {
    True
  } else {
    let (_, upper) = bounds(self)
    let settings = read_market(self, cfg)
    let attestation = read_issuer(self, cfg)
    and {
      after.call_deadline == None,
      upper <= attestation.price_valid_until,
      math.is_healthy(
        after.principal_left + after.interest_left,
        after.collateral_qty,
        attestation,
        settings.max_ltv_bps,
      ),
    }
  }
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

fn read_issuer(self: Transaction, cfg: MarketConfig) -> IssuerAttestation {
  expect attestation: IssuerAttestation = get_settings_datum(
    self,
    cfg.issuer_settings,
    settings_token_name,
  ).current
  expect math.attestation_usable(attestation)
  attestation
}

// =================================================================== tests
// Each action has a passing transaction built from the demo fixtures in
// `lib/helpers.ak`. Every failing test changes one thing in it.

fn run(action: Action, self: Transaction) -> Bool {
  market.withdraw(h.cfg(), action, Script(h.market_hash), self)
}

fn signed(self: Transaction, key: ByteArray) -> Transaction {
  Transaction { ..self, extra_signatories: [key] }
}

fn with_token(out: Output) -> Output {
  Output { ..out, value: assets.add(out.value, h.other_policy, "x", 1) }
}

fn usd(n: Int) -> Int {
  n * h.usd
}

// -------------------------------------------------------------------- Open

fn open_tx(out: Output, mint: Assets) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      Input {
        output_reference: h.ref("lender wallet", 0),
        output: Output {
          address: h.wallet(h.lender_key),
          value: assets.from_lovelace(200_000_000),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    outputs: [out],
    mint,
  }
}

fn open_ok() -> Transaction {
  open_tx(
    h.pool_output(usd(100_000), h.pool_datum()),
    h.mint_one(h.pool_id(), 1),
  )
}

test open_a_pool() {
  run(Open { pool_out_ix: 0 }, open_ok())
}

test open_two_pool_nfts() fail {
  run(
    Open { pool_out_ix: 0 },
    Transaction { ..open_ok(), mint: h.mint_one(h.pool_id(), 2) },
  )
}

test open_an_nft_not_named_after_the_first_input() fail {
  let other = h.id_of(h.ref("other", 0))
  let out = h.pool_output(usd(100_000), h.pool_datum())
  run(
    Open { pool_out_ix: 0 },
    open_tx(
      Output {
        ..out,
        value: assets.from_lovelace(2_000_000)
          |> assets.add(h.market_hash, other, 1),
      },
      h.mint_one(other, 1),
    ),
  )
}

test open_with_a_third_token() fail {
  run(
    Open { pool_out_ix: 0 },
    Transaction {
      ..open_ok(),
      outputs: [with_token(h.pool_output(usd(100_000), h.pool_datum()))],
    },
  )
}

test open_with_an_unusable_datum() fail {
  run(
    Open { pool_out_ix: 0 },
    Transaction {
      ..open_ok(),
      outputs: [
        h.pool_output(
          usd(100_000),
          PoolDatum { ..h.pool_datum(), max_term_ms: 0 },
        ),
      ],
    },
  )
}

test open_at_another_script() fail {
  let out = h.pool_output(usd(100_000), h.pool_datum())
  run(
    Open { pool_out_ix: 0 },
    Transaction {
      ..open_ok(),
      outputs: [
        Output { ..out, address: Address(Script(h.other_policy), None) },
      ],
    },
  )
}

// ------------------------------------------------------------------ Manage

fn manage_tx(out: Output) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.pool_input(usd(100_000))],
    outputs: [out],
    extra_signatories: [h.lender_key],
  }
}

test manage_add_usdrf() {
  run(
    Manage { pool_out_ix: Some(0) },
    manage_tx(h.pool_output(usd(150_000), h.pool_datum())),
  )
}

test manage_take_usdrf() {
  run(
    Manage { pool_out_ix: Some(0) },
    manage_tx(h.pool_output(usd(1), h.pool_datum())),
  )
}

test manage_change_terms() {
  run(
    Manage { pool_out_ix: Some(0) },
    manage_tx(
      h.pool_output(
        usd(100_000),
        PoolDatum { ..h.pool_datum(), rate_bps_year: 800 },
      ),
    ),
  )
}

test manage_close() {
  run(
    Manage { pool_out_ix: None },
    Transaction {
      ..manage_tx(h.pool_output(0, h.pool_datum())),
      outputs: [],
      mint: h.mint_one(h.pool_id(), -1),
    },
  )
}

test manage_by_a_script_owner() {
  let owner = Script(h.other_policy)
  let pool_in = h.pool_input(usd(100_000))
  let datum = PoolDatum { ..h.pool_datum(), owner }
  run(
    Manage { pool_out_ix: Some(0) },
    Transaction {
      ..h.base(),
      inputs: [Input { ..pool_in, output: h.pool_output(usd(100_000), datum) }],
      outputs: [h.pool_output(usd(50_000), datum)],
      withdrawals: [Pair(Script(h.market_hash), 0), Pair(owner, 0)],
    },
  )
}

test manage_owner_did_not_sign() fail {
  run(
    Manage { pool_out_ix: Some(0) },
    signed(manage_tx(h.pool_output(usd(1), h.pool_datum())), h.stranger_key),
  )
}

test manage_script_owner_without_its_withdrawal() fail {
  let datum = PoolDatum { ..h.pool_datum(), owner: Script(h.other_policy) }
  let pool_in = h.pool_input(usd(100_000))
  run(
    Manage { pool_out_ix: Some(0) },
    Transaction {
      ..h.base(),
      inputs: [Input { ..pool_in, output: h.pool_output(usd(100_000), datum) }],
      outputs: [h.pool_output(usd(1), datum)],
    },
  )
}

test manage_moves_the_pool_to_another_address() fail {
  let out = h.pool_output(usd(100_000), h.pool_datum())
  run(
    Manage { pool_out_ix: Some(0) },
    manage_tx(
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

test manage_close_without_burning() fail {
  run(
    Manage { pool_out_ix: None },
    Transaction { ..manage_tx(h.pool_output(0, h.pool_datum())), outputs: [] },
  )
}

test manage_change_with_a_mint() fail {
  run(
    Manage { pool_out_ix: Some(0) },
    Transaction {
      ..manage_tx(h.pool_output(usd(100_000), h.pool_datum())),
      mint: h.mint_one("extra", 1),
    },
  )
}

test manage_the_pool_nft_leaves() fail {
  let out = h.pool_output(usd(100_000), h.pool_datum())
  run(
    Manage { pool_out_ix: Some(0) },
    manage_tx(
      Output {
        ..out,
        value: assets.add(out.value, h.market_hash, h.pool_id(), -1),
      },
    ),
  )
}

// ------------------------------------------------------------------ Borrow

const demo_amount = 66_000_000_000

const demo_term = 15_552_000_000

fn borrow(amount: Int, term: Int) -> Action {
  Borrow { amount, term_ms: term, pool_out_ix: 0, loan_out_ix: 1 }
}

fn borrow_tx(pool_out: Output, loan: LoanDatum) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.pool_input(usd(100_000)), h.collateral_input(usd(100_000))],
    reference_inputs: h.refs(),
    outputs: [pool_out, h.loan_output(loan)],
    mint: h.mint_one(h.loan_id(), 1),
  }
}

fn borrow_ok() -> Transaction {
  borrow_tx(h.pool_output(usd(34_000), h.pool_datum()), h.loan_datum())
}

/// The largest principal at the demo price and LTV: its debt is exactly 70,000.
fn limit_tx(principal: Int) -> Transaction {
  let interest = math.interest(principal, 1200, demo_term)
  borrow_tx(
    h.pool_output(usd(100_000) - principal, h.pool_datum()),
    LoanDatum {
      ..h.loan_datum(),
      principal_left: principal,
      interest_left: interest,
    },
  )
}

fn with_refs(self: Transaction, refs: List<Input>) -> Transaction {
  Transaction { ..self, reference_inputs: refs }
}

test borrow_the_demo_loan() {
  run(borrow(demo_amount, demo_term), borrow_ok())
}

test borrow_right_at_the_limit() {
  run(borrow(66_088_980_858, demo_term), limit_tx(66_088_980_858))
}

test borrow_one_unit_over_the_limit() fail {
  run(borrow(66_088_980_859, demo_term), limit_tx(66_088_980_859))
}

test borrow_at_a_stale_price() fail {
  run(
    borrow(demo_amount, demo_term),
    with_refs(
      borrow_ok(),
      [
        h.market_ref(h.market_settings()),
        h.issuer_ref(
          IssuerAttestation { ..h.attestation(1, 1), price_valid_until: h.now },
        ),
      ],
    ),
  )
}

test borrow_over_the_pool_max_term() fail {
  let pool = PoolDatum { ..h.pool_datum(), max_term_ms: 90 * h.day }
  let pool_in = h.pool_input(usd(100_000))
  let tx = borrow_tx(h.pool_output(usd(34_000), pool), h.loan_datum())
  run(
    borrow(demo_amount, demo_term),
    Transaction {
      ..tx,
      inputs: [
        Input { ..pool_in, output: h.pool_output(usd(100_000), pool) },
        h.collateral_input(usd(100_000)),
      ],
    },
  )
}

test borrow_over_the_market_max_term() fail {
  run(
    borrow(demo_amount, demo_term),
    with_refs(
      borrow_ok(),
      [
        h.market_ref(
          MarketSettings { ..h.market_settings(), max_term_ms: 90 * h.day },
        ),
        h.issuer_ref(h.attestation(1, 1)),
      ],
    ),
  )
}

test borrow_wrong_interest() fail {
  let loan = h.loan_datum()
  run(
    borrow(demo_amount, demo_term),
    borrow_tx(
      h.pool_output(usd(34_000), h.pool_datum()),
      LoanDatum { ..loan, interest_left: loan.interest_left - 1 },
    ),
  )
}

test borrow_due_later_than_the_term() fail {
  let loan = h.loan_datum()
  run(
    borrow(demo_amount, demo_term),
    borrow_tx(
      h.pool_output(usd(34_000), h.pool_datum()),
      LoanDatum { ..loan, due: loan.due + 1 },
    ),
  )
}

test borrow_loan_output_at_a_key_address() fail {
  let tx = borrow_ok()
  let loan_out = h.loan_output(h.loan_datum())
  run(
    borrow(demo_amount, demo_term),
    Transaction {
      ..tx,
      outputs: [
        h.pool_output(usd(34_000), h.pool_datum()),
        Output { ..loan_out, address: h.wallet(h.borrower_key) },
      ],
    },
  )
}

test borrow_loan_output_owned_by_another_script() fail {
  let loan_out = h.loan_output(h.loan_datum())
  run(
    borrow(demo_amount, demo_term),
    Transaction {
      ..borrow_ok(),
      outputs: [
        h.pool_output(usd(34_000), h.pool_datum()),
        Output { ..loan_out, address: h.plb_of(Script(h.other_policy)) },
      ],
    },
  )
}

test borrow_loan_output_with_a_third_token() fail {
  run(
    borrow(demo_amount, demo_term),
    Transaction {
      ..borrow_ok(),
      outputs: [
        h.pool_output(usd(34_000), h.pool_datum()),
        with_token(h.loan_output(h.loan_datum())),
      ],
    },
  )
}

test borrow_without_minting_the_loan_nft() fail {
  run(
    borrow(demo_amount, demo_term),
    Transaction { ..borrow_ok(), mint: assets.zero },
  )
}

test borrow_a_loan_nft_with_another_name() fail {
  run(
    borrow(demo_amount, demo_term),
    Transaction { ..borrow_ok(), mint: h.mint_one("other", 1) },
  )
}

test borrow_fee_different_from_the_settings() fail {
  run(
    borrow(demo_amount, demo_term),
    borrow_tx(
      h.pool_output(usd(34_000), h.pool_datum()),
      LoanDatum { ..h.loan_datum(), fee_bps: 0 },
    ),
  )
}

test borrow_with_a_range_wider_than_ten_minutes() fail {
  let loan = h.loan_datum()
  run(
    borrow(demo_amount, demo_term),
    Transaction {
      ..borrow_tx(
        h.pool_output(usd(34_000), h.pool_datum()),
        LoanDatum { ..loan, due: h.now + 600_001 + demo_term },
      ),
      validity_range: interval.between(h.now, h.now + 600_001),
    },
  )
}

test borrow_without_the_market_settings() fail {
  run(
    borrow(demo_amount, demo_term),
    with_refs(borrow_ok(), [h.issuer_ref(h.attestation(1, 1))]),
  )
}

test borrow_with_unusable_settings() fail {
  run(
    borrow(demo_amount, demo_term),
    with_refs(
      borrow_ok(),
      [
        h.market_ref(MarketSettings { ..h.market_settings(), max_ltv_bps: 0 }),
        h.issuer_ref(h.attestation(1, 1)),
      ],
    ),
  )
}

test borrow_takes_more_than_the_amount_from_the_pool() fail {
  run(
    borrow(demo_amount, demo_term),
    borrow_tx(h.pool_output(usd(34_000) - 1, h.pool_datum()), h.loan_datum()),
  )
}

test borrow_changes_the_pool_datum() fail {
  run(
    borrow(demo_amount, demo_term),
    borrow_tx(
      h.pool_output(
        usd(34_000),
        PoolDatum { ..h.pool_datum(), rate_bps_year: 0 },
      ),
      h.loan_datum(),
    ),
  )
}

test borrow_lender_is_not_the_pool_repay_to() fail {
  run(
    borrow(demo_amount, demo_term),
    borrow_tx(
      h.pool_output(usd(34_000), h.pool_datum()),
      LoanDatum { ..h.loan_datum(), lender: h.wallet(h.stranger_key) },
    ),
  )
}

// --------------------------------------------------------------------- Pay

const partial = 10_000_000_000

const partial_fee = 390_575_342

fn pay(amount: Int) -> Action {
  Pay { amount, next_out_ix: 0, lender_out_ix: 1, treasury_out_ix: 2 }
}

fn after_partial() -> LoanDatum {
  LoanDatum {
    ..h.loan_datum(),
    principal_left: 59_905_753_425,
    interest_left: 0,
  }
}

fn pay_tx(loan: LoanDatum, outputs: List<Output>) -> Transaction {
  Transaction { ..h.base(), inputs: [h.loan_input(loan)], outputs }
}

fn partial_ok() -> Transaction {
  pay_tx(
    h.loan_datum(),
    [
      h.loan_output(after_partial()),
      h.payout(h.wallet(h.lender_key), partial - partial_fee),
      h.payout(h.wallet(h.treasury_key), partial_fee),
    ],
  )
}

const full = 69_905_753_425

fn returned(owner: Credential, qty: Int) -> Output {
  Output {
    address: h.plb_of(owner),
    value: assets.from_lovelace(2_000_000)
      |> assets.add(h.collateral_policy, h.collateral_name, qty),
    datum: InlineDatum(h.loan_id()),
    reference_script: None,
  }
}

fn full_ok() -> Transaction {
  Transaction {
    ..pay_tx(
      h.loan_datum(),
      [
        returned(VerificationKey(h.borrower_key), usd(100_000)),
        h.payout(h.wallet(h.lender_key), 69_515_178_083),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    ),
    mint: h.mint_one(h.loan_id(), -1),
  }
}

test pay_a_part() {
  run(pay(partial), partial_ok())
}

test pay_the_whole_debt() {
  run(pay(full), full_ok())
}

test pay_zero() fail {
  run(
    pay(0),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(h.loan_datum()),
        h.payout(h.wallet(h.lender_key), 0),
        h.payout(h.wallet(h.treasury_key), 0),
      ],
    ),
  )
}

test pay_more_than_the_debt() fail {
  run(pay(full + 1), full_ok())
}

test pay_lender_one_unit_short() fail {
  run(
    pay(partial),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(after_partial()),
        h.payout(h.wallet(h.lender_key), partial - partial_fee - 1),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    ),
  )
}

test pay_lender_output_to_another_address() fail {
  run(
    pay(partial),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(after_partial()),
        h.payout(h.wallet(h.stranger_key), partial - partial_fee),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    ),
  )
}

test pay_lender_and_treasury_in_one_output() fail {
  run(
    Pay {
      amount: partial,
      next_out_ix: 0,
      lender_out_ix: 1,
      treasury_out_ix: 1,
    },
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(after_partial()),
        h.payout(h.wallet(h.lender_key), partial),
      ],
    ),
  )
}

test pay_fee_not_paid() fail {
  run(
    pay(partial),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(after_partial()),
        h.payout(h.wallet(h.lender_key), partial - partial_fee),
        h.payout(h.wallet(h.treasury_key), partial_fee - 1),
      ],
    ),
  )
}

test pay_treasury_output_without_the_loan_id() fail {
  let treasury = h.payout(h.wallet(h.treasury_key), partial_fee)
  run(
    pay(partial),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(after_partial()),
        h.payout(h.wallet(h.lender_key), partial - partial_fee),
        Output { ..treasury, datum: NoDatum },
      ],
    ),
  )
}

test pay_principal_not_reduced() fail {
  run(
    pay(partial),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(
          LoanDatum { ..after_partial(), principal_left: 66_000_000_000 },
        ),
        h.payout(h.wallet(h.lender_key), partial - partial_fee),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    ),
  )
}

test pay_a_part_and_take_collateral() fail {
  run(
    pay(partial),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(
          LoanDatum { ..after_partial(), collateral_qty: usd(99_000) },
        ),
        h.payout(h.wallet(h.lender_key), partial - partial_fee),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    ),
  )
}

test pay_a_part_with_a_mint() fail {
  run(
    pay(partial),
    Transaction { ..partial_ok(), mint: h.mint_one("extra", 1) },
  )
}

test pay_last_payment_collateral_to_another_owner() fail {
  run(
    pay(full),
    Transaction {
      ..full_ok(),
      outputs: [
        returned(VerificationKey(h.stranger_key), usd(100_000)),
        h.payout(h.wallet(h.lender_key), 69_515_178_083),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    },
  )
}

test pay_last_payment_without_burning() fail {
  run(pay(full), Transaction { ..full_ok(), mint: assets.zero })
}

// A called loan whose partial payment clears the call.

fn called() -> LoanDatum {
  LoanDatum { ..h.loan_datum(), call_deadline: Some(h.now + h.day) }
}

fn clearing_tx(price_num: Int, refs: Bool) -> Transaction {
  let tx = pay_tx(
    called(),
    [
      h.loan_output(after_partial()),
      h.payout(h.wallet(h.lender_key), partial - partial_fee),
      h.payout(h.wallet(h.treasury_key), partial_fee),
    ],
  )
  if refs {
    with_refs(
      tx,
      [
        h.market_ref(h.market_settings()),
        h.issuer_ref(h.attestation(price_num, 10)),
      ],
    )
  } else {
    tx
  }
}

test pay_clears_a_call_when_healthy() {
  run(pay(partial), clearing_tx(9, True))
}

test pay_clears_a_call_while_unhealthy() fail {
  run(pay(partial), clearing_tx(8, True))
}

test pay_clears_a_call_without_settings() fail {
  run(pay(partial), clearing_tx(9, False))
}

test pay_keeps_the_call() {
  run(
    pay(partial),
    pay_tx(
      called(),
      [
        h.loan_output(
          LoanDatum { ..after_partial(), call_deadline: Some(h.now + h.day) },
        ),
        h.payout(h.wallet(h.lender_key), partial - partial_fee),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    ),
  )
}

// ----------------------------------------------------------- AddCollateral

fn add_tx(before: LoanDatum, after: LoanDatum) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.loan_input(before), h.collateral_input(usd(20_000))],
    outputs: [h.loan_output(after)],
  }
}

test add_collateral() {
  run(
    AddCollateral { loan_out_ix: 0 },
    add_tx(
      h.loan_datum(),
      LoanDatum { ..h.loan_datum(), collateral_qty: usd(120_000) },
    ),
  )
}

test add_collateral_clears_a_call_when_healthy() {
  run(
    AddCollateral { loan_out_ix: 0 },
    with_refs(
      add_tx(
        called(),
        LoanDatum { ..h.loan_datum(), collateral_qty: usd(120_000) },
      ),
      [h.market_ref(h.market_settings()), h.issuer_ref(h.attestation(9, 10))],
    ),
  )
}

test add_less_collateral() fail {
  run(
    AddCollateral { loan_out_ix: 0 },
    add_tx(
      h.loan_datum(),
      LoanDatum { ..h.loan_datum(), collateral_qty: usd(90_000) },
    ),
  )
}

test add_collateral_and_change_the_debt() fail {
  run(
    AddCollateral { loan_out_ix: 0 },
    add_tx(
      h.loan_datum(),
      LoanDatum {
        ..h.loan_datum(),
        collateral_qty: usd(120_000),
        interest_left: 0,
      },
    ),
  )
}

// -------------------------------------------------------------------- Call

fn call_tx(loan: LoanDatum, next: LoanDatum, price_num: Int) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.loan_input(loan)],
    outputs: [h.loan_output(next)],
    reference_inputs: [
      h.market_ref(h.market_settings()),
      h.issuer_ref(h.attestation(price_num, 10)),
    ],
  }
}

fn deadline() -> Option<Int> {
  Some(h.later + 3 * h.day)
}

test call_an_unhealthy_loan() {
  run(
    Call { loan_out_ix: 0 },
    call_tx(
      h.loan_datum(),
      LoanDatum { ..h.loan_datum(), call_deadline: deadline() },
      9,
    ),
  )
}

test call_a_healthy_loan() fail {
  run(
    Call { loan_out_ix: 0 },
    call_tx(
      h.loan_datum(),
      LoanDatum { ..h.loan_datum(), call_deadline: deadline() },
      10,
    ),
  )
}

test call_a_called_loan() fail {
  run(
    Call { loan_out_ix: 0 },
    call_tx(
      called(),
      LoanDatum { ..h.loan_datum(), call_deadline: deadline() },
      9,
    ),
  )
}

test call_at_a_stale_price() fail {
  let tx = call_tx(
    h.loan_datum(),
    LoanDatum { ..h.loan_datum(), call_deadline: deadline() },
    9,
  )
  run(
    Call { loan_out_ix: 0 },
    with_refs(
      tx,
      [
        h.market_ref(h.market_settings()),
        h.issuer_ref(
          IssuerAttestation { ..h.attestation(9, 10), price_valid_until: h.now },
        ),
      ],
    ),
  )
}

test call_with_a_shorter_deadline() fail {
  run(
    Call { loan_out_ix: 0 },
    call_tx(
      h.loan_datum(),
      LoanDatum {
        ..h.loan_datum(),
        call_deadline: Some(h.later + 3 * h.day - 1),
      },
      9,
    ),
  )
}

test call_and_change_the_collateral() fail {
  run(
    Call { loan_out_ix: 0 },
    call_tx(
      h.loan_datum(),
      LoanDatum {
        ..h.loan_datum(),
        call_deadline: deadline(),
        collateral_qty: usd(90_000),
      },
      9,
    ),
  )
}

// --------------------------------------------------------------- Liquidate

fn liquidate() -> Action {
  Liquidate { lender_out_ix: 0, treasury_out_ix: 1, borrower_out_ix: 2 }
}

fn overdue() -> LoanDatum {
  LoanDatum { ..h.loan_datum(), due: h.now - 1 }
}

fn expired_call() -> LoanDatum {
  LoanDatum { ..h.loan_datum(), call_deadline: Some(h.now - 1) }
}

fn liquidate_tx(
  loan: LoanDatum,
  price_num: Int,
  to_lender: Int,
  fee: Int,
  surplus: Int,
) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.loan_input(loan)],
    reference_inputs: [
      h.market_ref(h.market_settings()),
      h.issuer_ref(h.attestation(price_num, 10)),
    ],
    outputs: [
      h.payout(h.wallet(h.lender_key), to_lender),
      h.payout(h.wallet(h.treasury_key), fee),
      h.payout(h.wallet(h.borrower_key), surplus),
    ],
    mint: h.mint_one(h.loan_id(), -1),
    extra_signatories: [h.liquidator_key],
  }
}

test liquidate_overdue_and_healthy() {
  run(
    liquidate(),
    liquidate_tx(overdue(), 10, 69_515_178_083, partial_fee, 20_094_246_575),
  )
}

test liquidate_after_an_expired_call() {
  run(
    liquidate(),
    liquidate_tx(expired_call(), 9, 69_515_178_083, partial_fee, 11_094_246_575),
  )
}

test liquidate_with_a_sale_under_the_debt() {
  run(liquidate(), liquidate_tx(overdue(), 6, usd(54_000), 0, 0))
}

test liquidate_signer_not_in_liquidators() fail {
  run(
    liquidate(),
    signed(
      liquidate_tx(overdue(), 10, 69_515_178_083, partial_fee, 20_094_246_575),
      h.stranger_key,
    ),
  )
}

test liquidate_healthy_and_not_overdue() fail {
  run(
    liquidate(),
    liquidate_tx(
      h.loan_datum(),
      10,
      69_515_178_083,
      partial_fee,
      20_094_246_575,
    ),
  )
}

test liquidate_unhealthy_but_never_called() fail {
  run(
    liquidate(),
    liquidate_tx(h.loan_datum(), 9, 69_515_178_083, partial_fee, 11_094_246_575),
  )
}

test liquidate_before_the_deadline() fail {
  run(
    liquidate(),
    liquidate_tx(called(), 9, 69_515_178_083, partial_fee, 11_094_246_575),
  )
}

test liquidate_a_call_cured_by_the_price() fail {
  run(
    liquidate(),
    liquidate_tx(
      expired_call(),
      10,
      69_515_178_083,
      partial_fee,
      20_094_246_575,
    ),
  )
}

test liquidate_lender_one_unit_short() fail {
  run(
    liquidate(),
    liquidate_tx(overdue(), 10, 69_515_178_082, partial_fee, 20_094_246_575),
  )
}

test liquidate_surplus_not_paid() fail {
  run(
    liquidate(),
    liquidate_tx(overdue(), 10, 69_515_178_083, partial_fee, 20_094_246_574),
  )
}

test liquidate_without_burning() fail {
  run(
    liquidate(),
    Transaction {
      ..liquidate_tx(overdue(), 10, 69_515_178_083, partial_fee, 20_094_246_575),
      mint: assets.zero,
    },
  )
}

test liquidate_borrower_and_lender_in_one_output() fail {
  run(
    Liquidate { lender_out_ix: 0, treasury_out_ix: 1, borrower_out_ix: 0 },
    liquidate_tx(overdue(), 10, 69_515_178_083, partial_fee, 20_094_246_575),
  )
}

// ------------------------------------------------------------ every action

test two_loan_inputs() fail {
  let tx = partial_ok()
  let other = h.loan_input(h.loan_datum())
  run(
    pay(partial),
    Transaction {
      ..tx,
      inputs: [
        h.loan_input(h.loan_datum()),
        Input { ..other, output_reference: h.ref("loan 2", 0) },
      ],
    },
  )
}

test a_loan_input_with_no_nft() fail {
  let loan_in = h.loan_input(h.loan_datum())
  run(
    pay(partial),
    Transaction {
      ..partial_ok(),
      inputs: [
        Input {
          ..loan_in,
          output: Output {
            ..loan_in.output,
            value: assets.add(
              loan_in.output.value,
              h.market_hash,
              h.loan_id(),
              -1,
            ),
          },
        },
      ],
    },
  )
}

test a_pool_input_in_a_payment() fail {
  run(
    pay(partial),
    Transaction {
      ..partial_ok(),
      inputs: [h.loan_input(h.loan_datum()), h.pool_input(usd(1))],
    },
  )
}

test a_mint_the_action_does_not_state() fail {
  run(
    AddCollateral { loan_out_ix: 0 },
    Transaction {
      ..add_tx(
        h.loan_datum(),
        LoanDatum { ..h.loan_datum(), collateral_qty: usd(120_000) },
      ),
      mint: h.mint_one("extra", 1),
    },
  )
}

// ------------------------------------------------------- spend, mint, publish

test spend_with_the_market_withdrawal() {
  market.spend(
    h.cfg(),
    None,
    Void,
    h.pool_ref(),
    manage_tx(h.pool_output(usd(1), h.pool_datum())),
  )
}

test spend_without_the_market_withdrawal() fail {
  market.spend(
    h.cfg(),
    None,
    Void,
    h.pool_ref(),
    Transaction {
      ..manage_tx(h.pool_output(usd(1), h.pool_datum())),
      withdrawals: [],
    },
  )
}

test mint_with_the_market_withdrawal() {
  market.mint(h.cfg(), Void, h.market_hash, open_ok())
}

test mint_without_the_market_withdrawal() fail {
  market.mint(
    h.cfg(),
    Void,
    h.market_hash,
    Transaction { ..open_ok(), withdrawals: [] },
  )
}

// ------------------------------------------------- rules covered on purpose
// Each test below fails only through the rule its name gives: the mutation
// pass found that no earlier test depended on it.

test pay_more_than_the_debt_into_a_negative_loan() fail {
  run(
    pay(full + 1),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(
          LoanDatum { ..h.loan_datum(), principal_left: -1, interest_left: 0 },
        ),
        h.payout(h.wallet(h.lender_key), full + 1),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    ),
  )
}

test call_and_add_lovelace() fail {
  let tx = call_tx(
    h.loan_datum(),
    LoanDatum { ..h.loan_datum(), call_deadline: deadline() },
    9,
  )
  expect [out] = tx.outputs
  run(
    Call { loan_out_ix: 0 },
    Transaction {
      ..tx,
      outputs: [Output { ..out, value: assets.add(out.value, "", "", 1) }],
    },
  )
}

test liquidate_self_loan_lender_and_borrower_in_one_output() fail {
  let loan = LoanDatum { ..overdue(), lender: h.wallet(h.borrower_key) }
  run(
    Liquidate { lender_out_ix: 0, treasury_out_ix: 1, borrower_out_ix: 0 },
    Transaction {
      ..liquidate_tx(loan, 10, 69_515_178_083, partial_fee, 0),
      outputs: [
        h.payout(h.wallet(h.borrower_key), 69_515_178_083),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    },
  )
}

test liquidate_surplus_to_another_address() fail {
  let tx = liquidate_tx(
    overdue(),
    10,
    69_515_178_083,
    partial_fee,
    20_094_246_575,
  )
  run(
    liquidate(),
    Transaction {
      ..tx,
      outputs: [
        h.payout(h.wallet(h.lender_key), 69_515_178_083),
        h.payout(h.wallet(h.treasury_key), partial_fee),
        h.payout(h.wallet(h.stranger_key), 20_094_246_575),
      ],
    },
  )
}

test pay_lender_is_the_treasury_and_one_output_serves_both() fail {
  let loan = LoanDatum { ..h.loan_datum(), lender: h.wallet(h.treasury_key) }
  run(
    Pay {
      amount: partial,
      next_out_ix: 0,
      lender_out_ix: 1,
      treasury_out_ix: 1,
    },
    pay_tx(
      loan,
      [
        h.loan_output(
          LoanDatum { ..after_partial(), lender: h.wallet(h.treasury_key) },
        ),
        h.payout(h.wallet(h.treasury_key), partial - partial_fee),
      ],
    ),
  )
}

test pay_a_loan_whose_datum_id_is_not_its_nft() fail {
  let loan = LoanDatum { ..h.loan_datum(), id: "other" }
  run(
    pay(full),
    Transaction {
      ..full_ok(),
      inputs: [
        Input {
          ..h.loan_input(h.loan_datum()),
          output: Output {
            ..h.loan_output(h.loan_datum()),
            datum: InlineDatum(loan),
          },
        },
      ],
    },
  )
}

test pay_moves_a_call_deadline() fail {
  let tx = clearing_tx(9, True)
  run(
    pay(partial),
    Transaction {
      ..tx,
      outputs: [
        h.loan_output(
          LoanDatum {
            ..after_partial(),
            call_deadline: Some(h.now + 2 * h.day),
          },
        ),
        h.payout(h.wallet(h.lender_key), partial - partial_fee),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    },
  )
}

test pay_last_payment_return_without_the_loan_id() fail {
  let back = returned(VerificationKey(h.borrower_key), usd(100_000))
  run(
    pay(full),
    Transaction {
      ..full_ok(),
      outputs: [
        Output { ..back, datum: NoDatum },
        h.payout(h.wallet(h.lender_key), 69_515_178_083),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    },
  )
}

test liquidate_borrower_is_the_treasury_and_one_output_serves_both() fail {
  let loan = LoanDatum { ..overdue(), borrower: h.wallet(h.treasury_key) }
  run(
    Liquidate { lender_out_ix: 0, treasury_out_ix: 1, borrower_out_ix: 1 },
    Transaction {
      ..liquidate_tx(loan, 10, 69_515_178_083, partial_fee, 0),
      outputs: [
        h.payout(h.wallet(h.lender_key), 69_515_178_083),
        h.payout(h.wallet(h.treasury_key), 20_094_246_575),
      ],
    },
  )
}

test pay_last_payment_returns_less_collateral() fail {
  run(
    pay(full),
    Transaction {
      ..full_ok(),
      outputs: [
        returned(VerificationKey(h.borrower_key), usd(100_000) - 1),
        h.payout(h.wallet(h.lender_key), 69_515_178_083),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    },
  )
}

test pay_last_payment_keeps_the_lovelace() fail {
  let back = returned(VerificationKey(h.borrower_key), usd(100_000))
  run(
    pay(full),
    Transaction {
      ..full_ok(),
      outputs: [
        Output { ..back, value: assets.add(back.value, "", "", -1) },
        h.payout(h.wallet(h.lender_key), 69_515_178_083),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    },
  )
}

test open_mints_another_name_than_the_pool_nft() fail {
  run(
    Open { pool_out_ix: 0 },
    Transaction { ..open_ok(), mint: h.mint_one("other", 1) },
  )
}

// ------------------------------------------------------ edge cases at bounds
// Each boundary of the spec, tried on both sides where it has two: exactly
// at the limit, and one unit past it.

// Open and Manage: the pool datum's own bounds.

test open_a_zero_rate_pool() {
  run(
    Open { pool_out_ix: 0 },
    open_tx(
      h.pool_output(
        usd(100_000),
        PoolDatum { ..h.pool_datum(), rate_bps_year: 0 },
      ),
      h.mint_one(h.pool_id(), 1),
    ),
  )
}

test open_a_negative_rate_pool() fail {
  run(
    Open { pool_out_ix: 0 },
    open_tx(
      h.pool_output(
        usd(100_000),
        PoolDatum { ..h.pool_datum(), rate_bps_year: -1 },
      ),
      h.mint_one(h.pool_id(), 1),
    ),
  )
}

test manage_take_every_usdrf_and_keep_the_pool() {
  run(
    Manage { pool_out_ix: Some(0) },
    manage_tx(h.pool_output(0, h.pool_datum())),
  )
}

test manage_change_to_a_zero_max_term() fail {
  run(
    Manage { pool_out_ix: Some(0) },
    manage_tx(
      h.pool_output(
        usd(100_000),
        PoolDatum { ..h.pool_datum(), max_term_ms: 0 },
      ),
    ),
  )
}

// Borrow.

/// A demo borrow from a pool with other terms, in and out.
fn borrow_from(pool: PoolDatum, cash: Int, loan: LoanDatum) -> Transaction {
  let pool_in = h.pool_input(cash)
  Transaction {
    ..borrow_tx(h.pool_output(cash - loan.principal_left, pool), loan),
    inputs: [
      Input { ..pool_in, output: h.pool_output(cash, pool) },
      h.collateral_input(usd(100_000)),
    ],
  }
}

test borrow_zero() fail {
  run(
    borrow(0, demo_term),
    borrow_tx(
      h.pool_output(usd(100_000), h.pool_datum()),
      LoanDatum { ..h.loan_datum(), principal_left: 0, interest_left: 0 },
    ),
  )
}

test borrow_for_a_zero_term() fail {
  run(
    borrow(demo_amount, 0),
    borrow_tx(
      h.pool_output(usd(34_000), h.pool_datum()),
      LoanDatum { ..h.loan_datum(), interest_left: 0, due: h.later },
    ),
  )
}

test borrow_for_exactly_the_pool_max_term() {
  run(
    borrow(demo_amount, demo_term),
    borrow_from(
      PoolDatum { ..h.pool_datum(), max_term_ms: demo_term },
      usd(100_000),
      h.loan_datum(),
    ),
  )
}

test borrow_one_ms_over_the_pool_max_term() fail {
  run(
    borrow(demo_amount, demo_term),
    borrow_from(
      PoolDatum { ..h.pool_datum(), max_term_ms: demo_term - 1 },
      usd(100_000),
      h.loan_datum(),
    ),
  )
}

test borrow_every_usdrf_in_the_pool() {
  run(
    borrow(demo_amount, demo_term),
    borrow_from(h.pool_datum(), demo_amount, h.loan_datum()),
  )
}

test borrow_from_a_zero_rate_pool() {
  run(
    borrow(demo_amount, demo_term),
    borrow_from(
      PoolDatum { ..h.pool_datum(), rate_bps_year: 0 },
      usd(100_000),
      LoanDatum { ..h.loan_datum(), interest_left: 0 },
    ),
  )
}

test borrow_with_a_range_of_exactly_ten_minutes() {
  let loan = h.loan_datum()
  run(
    borrow(demo_amount, demo_term),
    Transaction {
      ..borrow_tx(
        h.pool_output(usd(34_000), h.pool_datum()),
        LoanDatum { ..loan, due: h.now + 600_000 + demo_term },
      ),
      validity_range: interval.between(h.now, h.now + 600_000),
    },
  )
}

test borrow_with_no_upper_bound() fail {
  run(
    borrow(demo_amount, demo_term),
    Transaction { ..borrow_ok(), validity_range: interval.after(h.now) },
  )
}

test borrow_at_the_last_ms_of_the_price() {
  run(
    borrow(demo_amount, demo_term),
    with_refs(
      borrow_ok(),
      [
        h.market_ref(h.market_settings()),
        h.issuer_ref(
          IssuerAttestation {
            ..h.attestation(1, 1),
            price_valid_until: h.later,
          },
        ),
      ],
    ),
  )
}

test borrow_one_ms_after_the_price_expires() fail {
  run(
    borrow(demo_amount, demo_term),
    with_refs(
      borrow_ok(),
      [
        h.market_ref(h.market_settings()),
        h.issuer_ref(
          IssuerAttestation {
            ..h.attestation(1, 1),
            price_valid_until: h.later - 1,
          },
        ),
      ],
    ),
  )
}

test borrow_at_a_zero_price() fail {
  run(
    borrow(demo_amount, demo_term),
    with_refs(
      borrow_ok(),
      [h.market_ref(h.market_settings()), h.issuer_ref(h.attestation(0, 1))],
    ),
  )
}

test borrow_without_the_issuer_settings() fail {
  run(
    borrow(demo_amount, demo_term),
    with_refs(borrow_ok(), [h.market_ref(h.market_settings())]),
  )
}

test borrow_a_loan_born_called() fail {
  run(
    borrow(demo_amount, demo_term),
    borrow_tx(
      h.pool_output(usd(34_000), h.pool_datum()),
      LoanDatum { ..h.loan_datum(), call_deadline: Some(h.later) },
    ),
  )
}

test borrow_with_no_collateral() fail {
  run(
    borrow(1, demo_term),
    borrow_tx(
      h.pool_output(usd(100_000) - 1, h.pool_datum()),
      LoanDatum {
        ..h.loan_datum(),
        principal_left: 1,
        interest_left: 1,
        collateral_qty: 0,
      },
    ),
  )
}

test borrow_from_two_pools() fail {
  let tx = borrow_ok()
  let second = h.pool_input(usd(100_000))
  run(
    borrow(demo_amount, demo_term),
    Transaction {
      ..tx,
      inputs: [
        Input { ..second, output_reference: h.ref("pool", 1) },
        ..tx.inputs
      ],
    },
  )
}

// Pay.

test pay_exactly_the_interest() {
  run(
    pay(3_905_753_425),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(LoanDatum { ..h.loan_datum(), interest_left: 0 }),
        h.payout(h.wallet(h.lender_key), 3_905_753_425 - partial_fee),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    ),
  )
}

/// The fee of one unit of interest rounds to zero: no treasury output.
test pay_one_unit_with_no_treasury_output() {
  run(
    pay(1),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(
          LoanDatum { ..h.loan_datum(), interest_left: 3_905_753_424 },
        ),
        h.payout(h.wallet(h.lender_key), 1),
      ],
    ),
  )
}

test pay_after_the_due_date() {
  let late = LoanDatum { ..h.loan_datum(), due: h.now - 1 }
  run(
    pay(partial),
    pay_tx(
      late,
      [
        h.loan_output(LoanDatum { ..after_partial(), due: h.now - 1 }),
        h.payout(h.wallet(h.lender_key), partial - partial_fee),
        h.payout(h.wallet(h.treasury_key), partial_fee),
      ],
    ),
  )
}

test pay_the_whole_debt_of_a_called_loan() {
  let tx = full_ok()
  run(pay(full), Transaction { ..tx, inputs: [h.loan_input(called())] })
}

test pay_a_zero_fee_loan_in_full_with_no_treasury_output() {
  let free = LoanDatum { ..h.loan_datum(), fee_bps: 0 }
  run(
    pay(full),
    Transaction {
      ..pay_tx(
        free,
        [
          returned(VerificationKey(h.borrower_key), usd(100_000)),
          h.payout(h.wallet(h.lender_key), full),
        ],
      ),
      mint: h.mint_one(h.loan_id(), -1),
    },
  )
}

test pay_the_treasury_one_unit_short() fail {
  run(
    pay(partial),
    pay_tx(
      h.loan_datum(),
      [
        h.loan_output(after_partial()),
        h.payout(h.wallet(h.lender_key), partial - partial_fee),
        h.payout(h.wallet(h.treasury_key), partial_fee - 1),
      ],
    ),
  )
}

// AddCollateral.

test add_collateral_to_a_called_loan_keeps_the_call() {
  run(
    AddCollateral { loan_out_ix: 0 },
    add_tx(called(), LoanDatum { ..called(), collateral_qty: usd(100_001) }),
  )
}

test add_collateral_clears_a_call_while_still_unhealthy() fail {
  run(
    AddCollateral { loan_out_ix: 0 },
    with_refs(
      add_tx(
        called(),
        LoanDatum { ..h.loan_datum(), collateral_qty: usd(101_000) },
      ),
      [h.market_ref(h.market_settings()), h.issuer_ref(h.attestation(8, 10))],
    ),
  )
}

test add_one_unit_of_collateral() {
  run(
    AddCollateral { loan_out_ix: 0 },
    add_tx(
      h.loan_datum(),
      LoanDatum { ..h.loan_datum(), collateral_qty: usd(100_000) + 1 },
    ),
  )
}

// Call: at 0.9 the limit is exactly 63,000.

fn at_debt(debt: Int) -> LoanDatum {
  LoanDatum { ..h.loan_datum(), principal_left: debt, interest_left: 0 }
}

test call_a_loan_exactly_at_the_limit() fail {
  run(
    Call { loan_out_ix: 0 },
    call_tx(
      at_debt(usd(63_000)),
      LoanDatum { ..at_debt(usd(63_000)), call_deadline: deadline() },
      9,
    ),
  )
}

test call_a_loan_one_unit_over_the_limit() {
  run(
    Call { loan_out_ix: 0 },
    call_tx(
      at_debt(usd(63_000) + 1),
      LoanDatum { ..at_debt(usd(63_000) + 1), call_deadline: deadline() },
      9,
    ),
  )
}

test call_with_a_longer_deadline() fail {
  run(
    Call { loan_out_ix: 0 },
    call_tx(
      h.loan_datum(),
      LoanDatum {
        ..h.loan_datum(),
        call_deadline: Some(h.later + 3 * h.day + 1),
      },
      9,
    ),
  )
}

test call_without_a_liquidator_or_any_signer() {
  let tx = call_tx(
    h.loan_datum(),
    LoanDatum { ..h.loan_datum(), call_deadline: deadline() },
    9,
  )
  run(Call { loan_out_ix: 0 }, Transaction { ..tx, extra_signatories: [] })
}

// Liquidate: `lower` must be strictly past the due date or the deadline.

test liquidate_exactly_at_the_due_date() fail {
  run(
    liquidate(),
    liquidate_tx(
      LoanDatum { ..h.loan_datum(), due: h.now },
      10,
      69_515_178_083,
      partial_fee,
      20_094_246_575,
    ),
  )
}

test liquidate_exactly_at_the_call_deadline() fail {
  run(
    liquidate(),
    liquidate_tx(
      LoanDatum { ..h.loan_datum(), call_deadline: Some(h.now) },
      9,
      69_515_178_083,
      partial_fee,
      11_094_246_575,
    ),
  )
}

test liquidate_at_a_stale_price() {
  run(
    liquidate(),
    with_refs(
      liquidate_tx(overdue(), 10, 69_515_178_083, partial_fee, 20_094_246_575),
      [
        h.market_ref(h.market_settings()),
        h.issuer_ref(
          IssuerAttestation { ..h.attestation(10, 10), price_valid_until: 0 },
        ),
      ],
    ),
  )
}

test liquidate_with_a_second_signer_in_the_list() {
  let tx = liquidate_tx(
    overdue(),
    10,
    69_515_178_083,
    partial_fee,
    20_094_246_575,
  )
  run(
    liquidate(),
    Transaction { ..tx, extra_signatories: [h.stranger_key, h.liquidator_key] },
  )
}

test liquidate_with_an_empty_liquidators_list() fail {
  run(
    liquidate(),
    with_refs(
      liquidate_tx(overdue(), 10, 69_515_178_083, partial_fee, 20_094_246_575),
      [
        h.market_ref(MarketSettings { ..h.market_settings(), liquidators: [] }),
        h.issuer_ref(h.attestation(10, 10)),
      ],
    ),
  )
}

/// At 0.6 the sale does not cover the principal: no interest, no fee, no surplus.
test liquidate_under_water_with_no_treasury_output() {
  let tx = liquidate_tx(overdue(), 6, usd(54_000), 0, 0)
  expect [lender, _, borrower] = tx.outputs
  run(
    Liquidate { lender_out_ix: 0, treasury_out_ix: 0, borrower_out_ix: 1 },
    Transaction { ..tx, outputs: [lender, borrower] },
  )
}
