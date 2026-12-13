//// `market`: one isolated lending market per synthetic asset. One shared pool
//// UTxO holds the USDrf that providers deposit for share tokens. Each credit
//// line is one UTxO at this script's address, with its cards and an
//// open-ended debt on a borrow index; its collateral sits apart, in vaults at
//// the CIP-113 PLB owned by this script, whose datum is the line id. Every
//// rule lives in the `withdraw` handler, which runs once per transaction;
//// `spend` and `mint` only ask for that withdrawal.
//// Spec: `spec/lending.md`, `spec/card.md` (which wins where they disagree).

use aiken/cbor
use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{blake2b_256}
use aiken/interval.{Finite, Interval, IntervalBound}
use aiken/primitive/bytearray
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
  Action, AddCollateral, Card, CloseLine, Collect, Create, Deposit, GenericData,
  LineDatum, Liquidate, ManageLine, MarketConfig, MarketSettings, OpenLine,
  OracleDatum, PoolDatum, Repay, Spend, Sync, Withdraw, WithdrawCollateral,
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
    let (pools, lines) = market_inputs(self, own)
    let vaults = vault_inputs(self, cfg, own)
    let minted = self.mint |> assets.tokens(own) |> dict.to_pairs
    when action is {
      Create { pool_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [] = pools
        expect [] = lines
        expect [] = vaults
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
        expect [] = lines
        expect [] = vaults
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
        expect [] = lines
        expect [] = vaults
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

      OpenLine { line_out_ix, vault_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [] = pools
        expect [] = lines
        expect [] = vaults
        expect Some(first) = list.head(self.inputs)
        let id = id_of(first.output_reference)
        expect Some(line_out) = list.at(self.outputs, line_out_ix)
        expect Some(vault_out) = list.at(self.outputs, vault_out_ix)
        let line = line_output(line_out, own, id)
        let qty = vault_output(vault_out, cfg, own, id)
        and {
          minted == [Pair(id, 1)],
          qty > 0,
          line.debt_norm == 0,
          line.due > lower,
          line.collateral_qty == qty,
          line.lovelace == assets.lovelace_of(line_out.value) + assets.lovelace_of(
            vault_out.value,
          ),
          list.all(
            line.cards,
            fn(c) { c.spent == 0 && c.period_start == lower },
          ),
          is_authorized(line.owner, self.extra_signatories, self.withdrawals),
        }
      }

      ManageLine { line_out_ix } -> {
        expect [] = pools
        expect [line_in] = lines
        expect [] = vaults
        let (id, line) = line_of(line_in, own)
        expect Some(out) = list.at(self.outputs, line_out_ix)
        let next = line_output(out, own, id)
        and {
          is_authorized(line.owner, self.extra_signatories, self.withdrawals),
          minted == [],
          out.value == line_in.output.value,
          next == LineDatum {
            ..line,
            credit_limit: next.credit_limit,
            period_ms: next.period_ms,
            cards: next.cards,
          },
        }
      }

      Spend { card_ix, amount, pool_out_ix, line_out_ix } -> {
        let (lower, upper) = bounds(self)
        expect [pool_in] = pools
        expect [line_in] = lines
        expect [] = vaults
        let (_, line) = line_of(line_in, own)
        let s = read_market(self, cfg)
        let price = read_price(self, s, upper)
        let (accrued_pool, cash) = accrued(pool_in, own, cfg, lower)
        let p = math.sync(accrued_pool, s)
        expect Some(card) = list.at(line.cards, card_ix)
        let (spent_base, period_start) = math.card_period(
          card,
          line.period_ms,
          lower,
        )
        let norm = math.norm_of_borrow(amount, p.index)
        let debt = math.debt_of(line.debt_norm + norm, p.index)
        let spent = Card { ..card, spent: spent_base + amount, period_start }
        and {
          is_authorized(card.holder, self.extra_signatories, self.withdrawals),
          !card.frozen,
          upper <= line.due,
          minted == [],
          amount > 0,
          amount <= cash,
          spent_base + amount <= card.limit,
          debt <= line.credit_limit,
          math.borrowable(debt, line.collateral_qty, price, s),
          next_line(
            self,
            own,
            line_out_ix,
            line_in,
            LineDatum {
              ..line,
              debt_norm: line.debt_norm + norm,
              cards: list.indexed_map(
                line.cards,
                fn(i, c) {
                  if i == card_ix {
                    spent
                  } else {
                    c
                  }
                },
              ),
            },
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

      Repay { amount, pool_out_ix, line_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [pool_in] = pools
        expect [line_in] = lines
        expect [] = vaults
        let (_, line) = line_of(line_in, own)
        let (p, _) = accrued(pool_in, own, cfg, lower)
        let debt = math.debt_of(line.debt_norm, p.index)
        let reduce = if amount == debt {
          line.debt_norm
        } else {
          math.norm_of_repay(amount, p.index)
        }
        and {
          minted == [],
          amount > 0,
          amount <= debt,
          reduce > 0,
          next_line(
            self,
            own,
            line_out_ix,
            line_in,
            LineDatum { ..line, debt_norm: line.debt_norm - reduce },
          ),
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

      AddCollateral { line_out_ix, vault_out_ix } -> {
        expect [] = pools
        expect [line_in] = lines
        let (id, line) = line_of(line_in, own)
        let held = vault_in(vaults, id)
        expect Some(out) = list.at(self.outputs, vault_out_ix)
        let qty = vault_output(out, cfg, own, id)
        and {
          minted == [],
          qty >= collateral_of(held, cfg),
          qty > line.collateral_qty,
          assets.lovelace_of(out.value) + assets.lovelace_of(
            line_in.output.value,
          ) >= line.lovelace,
          next_line(
            self,
            own,
            line_out_ix,
            line_in,
            LineDatum { ..line, collateral_qty: qty },
          ),
        }
      }

      WithdrawCollateral { qty, line_out_ix, vault_out_ix } -> {
        let (lower, upper) = bounds(self)
        expect [] = pools
        expect [line_in] = lines
        let (id, line) = line_of(line_in, own)
        let held = vault_in(vaults, id)
        let s = read_market(self, cfg)
        let price = read_price(self, s, upper)
        expect Some(pool_ref) = list.find(
          self.reference_inputs,
          fn(i) { assets.quantity_of(i.output.value, own, pool_name) == 1 },
        )
        let (p, _) = accrued(pool_ref, own, cfg, lower)
        expect Some(out) = list.at(self.outputs, vault_out_ix)
        let left = vault_output(out, cfg, own, id)
        and {
          is_authorized(line.owner, self.extra_signatories, self.withdrawals),
          minted == [],
          qty > 0,
          left == collateral_of(held, cfg) - qty,
          left > 0,
          assets.lovelace_of(out.value) + assets.lovelace_of(
            line_in.output.value,
          ) >= line.lovelace,
          math.borrowable(math.debt_of(line.debt_norm, p.index), left, price, s),
          next_line(
            self,
            own,
            line_out_ix,
            line_in,
            LineDatum { ..line, collateral_qty: left },
          ),
        }
      }

      CloseLine { owner_out_ix } -> {
        expect [] = pools
        expect [line_in] = lines
        let (id, line) = line_of(line_in, own)
        let held = collateral_of(vault_in(vaults, id), cfg)
        expect Some(out) = list.at(self.outputs, owner_out_ix)
        and {
          is_authorized(line.owner, self.extra_signatories, self.withdrawals),
          line.debt_norm == 0,
          minted == [Pair(id, -1)],
          held >= line.collateral_qty,
          out.address == Address(Script(cfg.plb), Some(Inline(line.owner))),
          collateral_of(out.value, cfg) >= held,
          out.datum == InlineDatum(id),
        }
      }

      Liquidate { pool_out_ix, borrower_out_ix } -> {
        let (lower, upper) = bounds(self)
        expect [pool_in] = pools
        expect [line_in] = lines
        let (id, line) = line_of(line_in, own)
        let held = collateral_of(vault_in(vaults, id), cfg)
        let s = read_market(self, cfg)
        let price = read_price(self, s, upper)
        let (accrued_pool, _) = accrued(pool_in, own, cfg, lower)
        let p = math.sync(accrued_pool, s)
        let debt = math.debt_of(line.debt_norm, p.index)
        let (taken, to_pool, fee, shortfall) = math.seize(
          line.collateral_qty,
          price,
          debt,
          s,
        )
        let rest = line.collateral_qty - taken
        expect Some(b) = list.at(self.outputs, borrower_out_ix)
        and {
          is_authorized(cfg.buyer, self.extra_signatories, self.withdrawals),
          minted == [Pair(id, -1)],
          held >= line.collateral_qty,
          or {
            math.liquidatable(debt, line.collateral_qty, price, s),
            math.defaulted(debt, line.due, s, lower),
          },
          borrower_out_ix != pool_out_ix,
          b.datum == InlineDatum(id),
          assets.lovelace_of(b.value) >= line.lovelace,
          or {
            and {
              b.address == Address(Script(cfg.plb), Some(Inline(line.owner))),
              collateral_of(b.value, cfg) >= rest,
            },
            // The owner can no longer hold the collateral: its value instead.
            and {
              b.address == line.borrower,
              stable_of(b.value, cfg) >= rest * price / s.oracle_scale,
            },
          },
          next_pool(
            self,
            cfg,
            pool_out_ix,
            pool_in,
            to_pool + fee,
            PoolDatum {
              ..p,
              borrowed_norm: p.borrowed_norm - line.debt_norm,
              reserve: math.absorb(p.reserve, shortfall) + fee,
            },
          ),
        }
      }

      Sync { pool_out_ix } -> {
        let (lower, _) = bounds(self)
        expect [pool_in] = pools
        expect [] = lines
        expect [] = vaults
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
        expect [] = lines
        expect [] = vaults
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

/// Line ids: the hash of the OpenLine's first input reference, so unique.
pub fn id_of(ref: OutputReference) -> ByteArray {
  blake2b_256(cbor.serialise(ref))
}

/// The inputs at the market's payment credential, split into those holding
/// the pool NFT and the rest. Every one of the rest must be a line
/// (`line_of`), so a UTxO sent there without a line NFT is never spendable.
fn market_inputs(
  self: Transaction,
  own: ByteArray,
) -> (List<Input>, List<Input>) {
  self.inputs
    |> list.filter(fn(i) { i.output.address.payment_credential == Script(own) })
    |> list.partition(
        fn(i) { assets.quantity_of(i.output.value, own, pool_name) == 1 },
      )
}

fn vault_inputs(
  self: Transaction,
  cfg: MarketConfig,
  own: ByteArray,
) -> List<Input> {
  list.filter(
    self.inputs,
    fn(i) { i.output.address == vault_address(cfg, own) },
  )
}

pub fn vault_address(cfg: MarketConfig, own: ByteArray) -> Address {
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

/// The line's id and datum: exactly one market token, a 32-byte name (so
/// never `pool` nor `share`), and a datum whose id is that name.
fn line_of(input: Input, own: ByteArray) -> (ByteArray, LineDatum) {
  expect [Pair(id, 1)] = input.output.value
    |> assets.tokens(own)
    |> dict.to_pairs
  expect bytearray.length(id) == 32
  expect InlineDatum(raw) = input.output.datum
  expect line: LineDatum = raw
  expect line.id == id
  (id, line)
}

/// A line output: at the market's address with no stake credential, only
/// lovelace and its NFT, no reference script, a usable inline datum.
fn line_output(out: Output, own: ByteArray, id: ByteArray) -> LineDatum {
  expect out.address == Address(Script(own), None)
  expect out.reference_script == None
  expect assets.quantity_of(out.value, own, id) == 1
  expect only_holds(out.value, [(own, id)])
  expect InlineDatum(raw) = out.datum
  expect line: LineDatum = raw
  expect line.id == id
  expect line.credit_limit >= 0
  expect line.period_ms > 0
  expect list.length(line.cards) <= math.max_cards
  expect list.all(line.cards, fn(c) { c.limit >= 0 && c.spent >= 0 })
  line
}

/// The output at `ix` continues the line: same value, exactly `datum`.
fn next_line(
  self: Transaction,
  own: ByteArray,
  ix: Int,
  line_in: Input,
  datum: LineDatum,
) -> Bool {
  expect Some(out) = list.at(self.outputs, ix)
  and {
    out.value == line_in.output.value,
    line_output(out, own, datum.id) == datum,
  }
}

/// What the vault inputs hold together. Each must carry the line's id.
fn vault_in(vaults: List<Input>, id: ByteArray) -> Assets {
  list.foldl(
    vaults,
    assets.zero,
    fn(i, total) {
      expect i.output.datum == InlineDatum(id)
      assets.merge(total, i.output.value)
    },
  )
}

/// A vault output: the vault address, only lovelace and the collateral, the
/// line id as inline datum, no reference script. Returns its collateral.
fn vault_output(
  out: Output,
  cfg: MarketConfig,
  own: ByteArray,
  id: ByteArray,
) -> Int {
  expect out.address == vault_address(cfg, own)
  expect out.reference_script == None
  expect only_holds(out.value, [cfg.collateral])
  expect out.datum == InlineDatum(id)
  collateral_of(out.value, cfg)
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

test deposit_with_a_line_input() fail {
  run(
    Deposit { amount: usd(1_000), pool_out_ix: 0 },
    Transaction {
      ..deposit_ok(),
      inputs: [
        h.pool_input(usd(100_100), h.pool_datum()),
        h.line_input(h.line_datum()),
      ],
    },
  )
}

/// Lines live at the pool's payment credential: only the pool NFT makes an
/// input the pool.
test deposit_into_a_line_input_counted_as_the_pool() fail {
  let line = h.line_input(h.line_datum())
  run(
    Deposit { amount: usd(1_000), pool_out_ix: 0 },
    Transaction {
      ..deposit_ok(),
      inputs: [
        Input {
          ..line,
          output: Output {
            ..line.output,
            value: assets.add(
              line.output.value,
              h.stable_policy,
              h.stable_name,
              usd(100_100),
            ),
            datum: InlineDatum(h.pool_datum()),
          },
        },
      ],
    },
  )
}

test deposit_with_a_stray_utxo_at_the_market() fail {
  run(
    Deposit { amount: usd(1_000), pool_out_ix: 0 },
    Transaction {
      ..deposit_ok(),
      inputs: [
        h.pool_input(usd(100_100), h.pool_datum()),
        Input {
          output_reference: h.ref("stray", 0),
          output: Output {
            address: h.pool_address(),
            value: assets.from_lovelace(2_000_000),
            datum: NoDatum,
            reference_script: None,
          },
        },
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

// ------------------------------------------------------------------- lines
// Rosa's line of `spec/card.md`: 1,000 USDrf against 1 lXAU at 2,000, cards
// for her mother (500), her brother (200) and herself (300), 30-day periods.

fn with_refs(self: Transaction, refs: List<Input>) -> Transaction {
  Transaction { ..self, reference_inputs: refs }
}

fn with_card(line: LineDatum, ix: Int, card: Card) -> LineDatum {
  LineDatum {
    ..line,
    cards: list.indexed_map(
      line.cards,
      fn(i, c) {
        if i == ix {
          card
        } else {
          c
        }
      },
    ),
  }
}

fn rosa_vault() -> Input {
  h.vault_input(usd(1), h.line_id(), "vault")
}

fn other_line_id() -> ByteArray {
  h.id_of(h.ref("other", 0))
}

/// The demo pool, at index 1, with `norm` lent to lines.
fn pool_with(norm: Int) -> PoolDatum {
  PoolDatum { ..h.pool_datum(), borrowed_norm: norm }
}

// ---------------------------------------------------------------- OpenLine

fn open_tx(line: LineDatum, vault: Output) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      Input {
        ..h.collateral_input(h.borrower_key, usd(1)),
        output_reference: h.open_ref(),
      },
    ],
    outputs: [h.line_output(line), vault],
    mint: h.mint_one(h.line_id(), 1),
    extra_signatories: [h.borrower_key],
  }
}

fn open_with(line: LineDatum) -> Transaction {
  open_tx(line, h.vault_output(usd(1), h.line_id()))
}

fn open_ok() -> Transaction {
  open_with(h.line_datum())
}

const open = OpenLine { line_out_ix: 0, vault_out_ix: 1 }

test open_rosas_line() {
  run(open, open_ok())
}

test open_without_the_owner() fail {
  run(open, Transaction { ..open_ok(), extra_signatories: [h.stranger_key] })
}

test open_already_due() fail {
  run(open, open_with(LineDatum { ..h.line_datum(), due: h.now }))
}

test open_with_debt() fail {
  run(open, open_with(LineDatum { ..h.line_datum(), debt_norm: 1 }))
}

test open_with_a_card_already_spent() fail {
  run(
    open,
    open_with(
      with_card(
        h.line_datum(),
        0,
        Card { ..h.card(h.mother_key, 500), spent: 1 },
      ),
    ),
  )
}

test open_with_a_card_period_started_in_the_past() fail {
  run(
    open,
    open_with(
      with_card(
        h.line_datum(),
        0,
        Card { ..h.card(h.mother_key, 500), period_start: h.now - 1 },
      ),
    ),
  )
}

test open_with_nine_cards() fail {
  let c = h.card(h.mother_key, 10)
  run(
    open,
    open_with(
      LineDatum { ..h.line_datum(), cards: [c, c, c, c, c, c, c, c, c] },
    ),
  )
}

test open_with_eight_cards() {
  let c = h.card(h.mother_key, 10)
  run(
    open,
    open_with(LineDatum { ..h.line_datum(), cards: [c, c, c, c, c, c, c, c] }),
  )
}

test open_recording_more_collateral_than_the_vault() fail {
  run(open, open_with(LineDatum { ..h.line_datum(), collateral_qty: usd(2) }))
}

test open_with_no_collateral() fail {
  run(
    open,
    open_tx(
      LineDatum { ..h.line_datum(), collateral_qty: 0 },
      h.vault_output(0, h.line_id()),
    ),
  )
}

test open_with_a_vault_of_another_id() fail {
  run(open, open_tx(h.line_datum(), h.vault_output(usd(1), other_line_id())))
}

test open_with_a_third_token_in_the_vault() fail {
  run(
    open,
    open_tx(h.line_datum(), with_token(h.vault_output(usd(1), h.line_id()))),
  )
}

test open_with_an_id_not_from_the_first_input() fail {
  let t = open_ok()
  run(
    open,
    Transaction {
      ..t,
      inputs: [
        Input {
          ..h.collateral_input(h.borrower_key, usd(1)),
          output_reference: h.ref("other", 0),
        },
      ],
    },
  )
}

test open_understating_the_lovelace() fail {
  run(open, open_with(LineDatum { ..h.line_datum(), lovelace: 3_999_999 }))
}

test open_with_a_line_at_a_staked_address() fail {
  let line = h.line_output(h.line_datum())
  run(
    open,
    Transaction {
      ..open_ok(),
      outputs: [
        Output {
          ..line,
          address: Address(
            Script(h.market_hash),
            Some(Inline(VerificationKey(h.stranger_key))),
          ),
        },
        h.vault_output(usd(1), h.line_id()),
      ],
    },
  )
}

test open_minting_a_second_nft() fail {
  run(
    open,
    Transaction {
      ..open_ok(),
      mint: assets.add(h.mint_one(h.line_id(), 1), h.market_hash, "x", 1),
    },
  )
}

// -------------------------------------------------------------- ManageLine

fn manage_tx(next: LineDatum, signer: ByteArray) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.line_input(h.line_datum())],
    outputs: [h.line_output(next)],
    extra_signatories: [signer],
  }
}

/// The brother's card frozen, a fourth card issued, the line lowered to 800.
fn managed() -> LineDatum {
  LineDatum {
    ..h.line_datum(),
    credit_limit: usd(800),
    cards: [
      h.card(h.mother_key, 500),
      Card { ..h.card(h.brother_key, 200), frozen: True },
      h.card(h.borrower_key, 300),
      h.card(h.stranger_key, 100),
    ],
  }
}

const manage = ManageLine { line_out_ix: 0 }

test manage_freezing_a_card_and_issuing_another() {
  run(manage, manage_tx(managed(), h.borrower_key))
}

/// Manage reads no time: it needs no validity range.
test manage_without_a_range() {
  run(
    manage,
    Transaction {
      ..manage_tx(managed(), h.borrower_key),
      validity_range: interval.everything,
    },
  )
}

test manage_by_a_card_holder() fail {
  run(manage, manage_tx(managed(), h.mother_key))
}

test manage_changing_the_debt() fail {
  run(
    manage,
    manage_tx(LineDatum { ..managed(), debt_norm: usd(1) }, h.borrower_key),
  )
}

test manage_extending_the_due_date() fail {
  run(
    manage,
    manage_tx(LineDatum { ..managed(), due: h.due + 1 }, h.borrower_key),
  )
}

test manage_changing_the_collateral() fail {
  run(
    manage,
    manage_tx(LineDatum { ..managed(), collateral_qty: usd(2) }, h.borrower_key),
  )
}

test manage_changing_the_owner() fail {
  run(
    manage,
    manage_tx(
      LineDatum { ..managed(), owner: VerificationKey(h.stranger_key) },
      h.borrower_key,
    ),
  )
}

test manage_to_nine_cards() fail {
  let c = h.card(h.mother_key, 10)
  run(
    manage,
    manage_tx(
      LineDatum { ..h.line_datum(), cards: [c, c, c, c, c, c, c, c, c] },
      h.borrower_key,
    ),
  )
}

test manage_to_a_negative_limit() fail {
  run(
    manage,
    manage_tx(
      with_card(
        h.line_datum(),
        0,
        Card { ..h.card(h.mother_key, 0), limit: -1 },
      ),
      h.borrower_key,
    ),
  )
}

test manage_to_a_zero_period() fail {
  run(
    manage,
    manage_tx(LineDatum { ..h.line_datum(), period_ms: 0 }, h.borrower_key),
  )
}

test manage_taking_the_vault() fail {
  let t = manage_tx(managed(), h.borrower_key)
  run(manage, Transaction { ..t, inputs: [rosa_vault(), ..t.inputs] })
}

// ------------------------------------------------------------------- Spend

/// Card `ix` of `line` spends `amount` at index 1, signed by `signer`; the
/// pool and the line move exactly as the rules say.
fn spend_tx(
  line: LineDatum,
  ix: Int,
  amount: Int,
  signer: ByteArray,
) -> Transaction {
  expect Some(card) = list.at(line.cards, ix)
  let (base, start) = math.card_period(card, line.period_ms, h.now)
  let next = with_card(
    line,
    ix,
    Card { ..card, spent: base + amount, period_start: start },
  )
  Transaction {
    ..h.base(),
    inputs: [
      h.pool_input(usd(100_100), pool_with(line.debt_norm)),
      h.line_input(line),
    ],
    reference_inputs: h.refs(),
    outputs: [
      h.pool_output(usd(100_100) - amount, pool_with(line.debt_norm + amount)),
      h.line_output(LineDatum { ..next, debt_norm: line.debt_norm + amount }),
    ],
    extra_signatories: [signer],
  }
}

fn spend(ix: Int, amount: Int) -> Action {
  Spend { card_ix: ix, amount, pool_out_ix: 0, line_out_ix: 1 }
}

fn mother_spends_35() -> Transaction {
  spend_tx(h.line_datum(), 0, usd(35), h.mother_key)
}

fn owing_965() -> LineDatum {
  LineDatum { ..h.line_datum(), debt_norm: usd(965) }
}

test spend_the_mother_pays_35_at_the_pharmacy() {
  run(spend(0, usd(35)), mother_spends_35())
}

/// The range ends at `later`, five minutes after `now`.
test spend_up_to_the_due_date() {
  let line = LineDatum { ..h.line_datum(), due: h.later }
  run(spend(0, usd(35)), spend_tx(line, 0, usd(35), h.mother_key))
}

test spend_after_the_due_date() fail {
  let line = LineDatum { ..h.line_datum(), due: h.later - 1 }
  run(spend(0, usd(35)), spend_tx(line, 0, usd(35), h.mother_key))
}

test spend_the_whole_card_limit() {
  run(spend(0, usd(500)), spend_tx(h.line_datum(), 0, usd(500), h.mother_key))
}

test spend_up_to_the_credit_limit() {
  run(spend(0, usd(35)), spend_tx(owing_965(), 0, usd(35), h.mother_key))
}

test spend_the_owner_on_her_own_card() {
  run(spend(2, usd(300)), spend_tx(h.line_datum(), 2, usd(300), h.borrower_key))
}

test spend_over_the_card_limit() fail {
  // The brother spent 190: 20 more is 210, over his 200.
  let line = with_card(
    h.line_datum(),
    1,
    Card { ..h.card(h.brother_key, 200), spent: usd(190) },
  )
  run(spend(1, usd(20)), spend_tx(line, 1, usd(20), h.brother_key))
}

test spend_the_rest_of_the_card_limit() {
  let line = with_card(
    h.line_datum(),
    1,
    Card { ..h.card(h.brother_key, 200), spent: usd(190) },
  )
  run(spend(1, usd(10)), spend_tx(line, 1, usd(10), h.brother_key))
}

test spend_over_the_credit_limit() fail {
  run(
    spend(0, usd(35)),
    spend_tx(
      LineDatum { ..h.line_datum(), debt_norm: usd(990) },
      0,
      usd(35),
      h.mother_key,
    ),
  )
}

test spend_with_a_frozen_card() fail {
  let line = with_card(
    h.line_datum(),
    0,
    Card { ..h.card(h.mother_key, 500), frozen: True },
  )
  run(spend(0, usd(35)), spend_tx(line, 0, usd(35), h.mother_key))
}

test spend_signed_by_another_card_holder() fail {
  run(spend(0, usd(35)), spend_tx(h.line_datum(), 0, usd(35), h.brother_key))
}

test spend_signed_by_the_owner_on_someone_elses_card() fail {
  run(spend(0, usd(35)), spend_tx(h.line_datum(), 0, usd(35), h.borrower_key))
}

/// The mother used her 500 last period; 30 days on she spends again.
test spend_after_the_period_resets() {
  let line = with_card(
    h.line_datum(),
    0,
    Card {
      ..h.card(h.mother_key, 500),
      spent: usd(500),
      period_start: h.now - h.period_ms,
    },
  )
  run(spend(0, usd(35)), spend_tx(line, 0, usd(35), h.mother_key))
}

test spend_one_ms_before_the_period_resets() fail {
  let line = with_card(
    h.line_datum(),
    0,
    Card {
      ..h.card(h.mother_key, 500),
      spent: usd(500),
      period_start: h.now - h.period_ms + 1,
    },
  )
  run(spend(0, usd(35)), spend_tx(line, 0, usd(35), h.mother_key))
}

test spend_resetting_the_period_by_hand() fail {
  // The period has not ended, but the line output records a fresh one.
  let line = with_card(
    h.line_datum(),
    0,
    Card {
      ..h.card(h.mother_key, 500),
      spent: usd(500),
      period_start: h.now - h.period_ms + 1,
    },
  )
  let t = spend_tx(line, 0, usd(35), h.mother_key)
  run(
    spend(0, usd(35)),
    Transaction {
      ..t,
      outputs: [
        h.pool_output(usd(100_065), pool_with(usd(35))),
        h.line_output(
          with_card(
            LineDatum { ..line, debt_norm: usd(35) },
            0,
            Card { ..h.card(h.mother_key, 500), spent: usd(35) },
          ),
        ),
      ],
    },
  )
}

/// With 1,000 owed, lXAU at 1,400: 1,000 > 1 x 1,400 x 70%, the cards stop.
test spend_when_the_price_stops_the_cards() fail {
  run(
    spend(0, usd(35)),
    with_refs(
      spend_tx(owing_965(), 0, usd(35), h.mother_key),
      [h.market_ref(h.settings()), h.price_ref(1_400_000_000)],
    ),
  )
}

test spend_at_an_old_price() fail {
  run(
    spend(0, usd(35)),
    with_refs(
      mother_spends_35(),
      [
        h.market_ref(h.settings()),
        h.oracle_ref(math.demo_price, h.later - h.hour - 1, h.now + h.hour),
      ],
    ),
  )
}

test spend_without_syncing_a_new_rate() fail {
  run(
    spend(0, usd(35)),
    with_refs(
      mother_spends_35(),
      [
        h.market_ref(MarketSettings { ..h.settings(), rate_bps_year: 1200 }),
        h.price_ref(math.demo_price),
      ],
    ),
  )
}

test spend_zero() fail {
  run(spend(0, 0), spend_tx(h.line_datum(), 0, 0, h.mother_key))
}

test spend_a_card_that_does_not_exist() fail {
  run(spend(3, usd(35)), mother_spends_35())
}

test spend_taking_more_from_the_pool() fail {
  run(
    spend(0, usd(35)),
    Transaction {
      ..mother_spends_35(),
      outputs: [
        h.pool_output(usd(100_065) - 1, pool_with(usd(35))),
        h.line_output(
          with_card(
            LineDatum { ..h.line_datum(), debt_norm: usd(35) },
            0,
            Card { ..h.card(h.mother_key, 500), spent: usd(35) },
          ),
        ),
      ],
    },
  )
}

test spend_recording_less_debt() fail {
  run(
    spend(0, usd(35)),
    Transaction {
      ..mother_spends_35(),
      outputs: [
        h.pool_output(usd(100_065), pool_with(usd(35))),
        h.line_output(
          with_card(
            LineDatum { ..h.line_datum(), debt_norm: usd(35) - 1 },
            0,
            Card { ..h.card(h.mother_key, 500), spent: usd(35) },
          ),
        ),
      ],
    },
  )
}

test spend_raising_another_cards_limit() fail {
  run(
    spend(0, usd(35)),
    Transaction {
      ..mother_spends_35(),
      outputs: [
        h.pool_output(usd(100_065), pool_with(usd(35))),
        h.line_output(
          with_card(
            with_card(
              LineDatum { ..h.line_datum(), debt_norm: usd(35) },
              0,
              Card { ..h.card(h.mother_key, 500), spent: usd(35) },
            ),
            1,
            h.card(h.brother_key, 900),
          ),
        ),
      ],
    },
  )
}

test spend_taking_the_vault() fail {
  let t = mother_spends_35()
  run(
    spend(0, usd(35)),
    Transaction { ..t, inputs: [rosa_vault(), ..t.inputs] },
  )
}

test spend_from_a_fake_line_without_the_nft() fail {
  let t = mother_spends_35()
  let line = h.line_input(h.line_datum())
  run(
    spend(0, usd(35)),
    Transaction {
      ..t,
      inputs: [
        h.pool_input(usd(100_100), pool_with(0)),
        Input {
          ..line,
          output: Output {
            ..line.output,
            value: assets.from_lovelace(2_000_000),
          },
        },
      ],
    },
  )
}

/// A share token is a market token anyone can get: it must not pass for a
/// line NFT, or a datum with any collateral could borrow.
test spend_from_a_fake_line_holding_a_share_token() fail {
  let fake = LineDatum {
    ..h.line_datum(),
    id: share_name,
    collateral_qty: usd(1_000),
  }
  run(spend(0, usd(500)), spend_tx(fake, 0, usd(500), h.mother_key))
}

test spend_from_a_line_input_passed_as_the_pool() fail {
  let t = mother_spends_35()
  run(
    spend(0, usd(35)),
    Transaction { ..t, inputs: [h.line_input(h.line_datum())] },
  )
}

test spend_with_two_line_inputs() fail {
  let t = mother_spends_35()
  let line = h.line_input(h.line_datum())
  run(
    spend(0, usd(35)),
    Transaction {
      ..t,
      inputs: [
        Input { ..line, output_reference: h.ref("line 2", 0) },
        ..t.inputs
      ],
    },
  )
}

// ------------------------------------------------------------------- Repay
// The family spent 225; 30 days later at 8% Rosa owes 226.479453.

const owed = 226_479_453

fn month_old_pool() -> PoolDatum {
  PoolDatum { ..pool_with(usd(225)), last_accrual: h.now - h.period_ms }
}

fn owing_225() -> LineDatum {
  LineDatum { ..h.line_datum(), debt_norm: usd(225) }
}

fn repay_tx(amount: Int, reduce: Int, line_out: LineDatum) -> Transaction {
  let p = math.accrue(month_old_pool(), h.now)
  Transaction {
    ..h.base(),
    inputs: [
      h.pool_input(usd(99_875), month_old_pool()),
      h.line_input(owing_225()),
    ],
    outputs: [
      h.pool_output(
        usd(99_875) + amount,
        PoolDatum { ..p, borrowed_norm: usd(225) - reduce },
      ),
      h.line_output(line_out),
    ],
  }
}

fn repay(amount: Int) -> Action {
  Repay { amount, pool_out_ix: 0, line_out_ix: 1 }
}

fn repay_all_ok() -> Transaction {
  repay_tx(owed, usd(225), h.line_datum())
}

test repay_the_whole_debt_leaves_the_line_open() {
  run(repay(owed), repay_all_ok())
}

test repay_a_part() {
  let reduce = math.norm_of_repay(
    usd(100),
    math.accrue(month_old_pool(), h.now).index,
  )
  run(
    repay(usd(100)),
    repay_tx(
      usd(100),
      reduce,
      LineDatum { ..owing_225(), debt_norm: usd(225) - reduce },
    ),
  )
}

test repay_only_what_was_spent_as_if_it_were_everything() fail {
  run(repay(usd(225)), repay_tx(usd(225), usd(225), h.line_datum()))
}

test repay_more_than_the_debt() fail {
  run(repay(owed + 1), repay_tx(owed + 1, usd(225), h.line_datum()))
}

test repay_zero() fail {
  run(repay(0), repay_tx(0, 0, owing_225()))
}

test repay_all_and_burn_the_line() fail {
  run(
    repay(owed),
    Transaction { ..repay_all_ok(), mint: h.mint_one(h.line_id(), -1) },
  )
}

test repay_resetting_a_card() fail {
  run(
    repay(owed),
    repay_tx(
      owed,
      usd(225),
      with_card(
        h.line_datum(),
        1,
        Card { ..h.card(h.brother_key, 200), limit: usd(900) },
      ),
    ),
  )
}

test repay_taking_the_vault() fail {
  let t = repay_all_ok()
  run(repay(owed), Transaction { ..t, inputs: [rosa_vault(), ..t.inputs] })
}

test repay_without_the_pool() fail {
  run(
    repay(owed),
    Transaction { ..repay_all_ok(), inputs: [h.line_input(owing_225())] },
  )
}

// ---------------------------------------------------------- AddCollateral

fn add_tx(vaults: List<Input>, qty: Int) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      h.line_input(h.line_datum()),
      h.collateral_input(h.stranger_key, usd(1)),
      ..vaults
    ],
    outputs: [
      h.line_output(LineDatum { ..h.line_datum(), collateral_qty: qty }),
      h.vault_output(qty, h.line_id()),
    ],
  }
}

const add = AddCollateral { line_out_ix: 0, vault_out_ix: 1 }

test add_collateral_by_anyone() {
  run(add, add_tx([rosa_vault()], usd(2)))
}

/// Adding collateral reads no time: it needs no validity range.
test add_collateral_without_a_range() {
  run(
    add,
    Transaction {
      ..add_tx([rosa_vault()], usd(2)),
      validity_range: interval.everything,
    },
  )
}

test add_collateral_sweeping_an_extra_vault() {
  run(
    add,
    add_tx([rosa_vault(), h.vault_input(usd(1), h.line_id(), "extra")], usd(2)),
  )
}

test add_collateral_leaving_less_than_the_vaults_held() fail {
  run(
    add,
    add_tx(
      [rosa_vault(), h.vault_input(usd(1), h.line_id(), "extra")],
      usd(2) - 1,
    ),
  )
}

test add_no_collateral() fail {
  run(add, add_tx([rosa_vault()], usd(1)))
}

test add_collateral_with_a_vault_of_another_line() fail {
  run(
    add,
    add_tx(
      [rosa_vault(), h.vault_input(usd(1), other_line_id(), "other")],
      usd(3),
    ),
  )
}

test add_collateral_changing_the_debt() fail {
  let t = add_tx([rosa_vault()], usd(2))
  run(
    add,
    Transaction {
      ..t,
      outputs: [
        h.line_output(
          LineDatum { ..h.line_datum(), collateral_qty: usd(2), debt_norm: 1 },
        ),
        h.vault_output(usd(2), h.line_id()),
      ],
    },
  )
}

test add_collateral_taking_the_vaults_lovelace() fail {
  let t = add_tx([rosa_vault()], usd(2))
  let v = h.vault_output(usd(2), h.line_id())
  run(
    add,
    Transaction {
      ..t,
      outputs: [
        h.line_output(LineDatum { ..h.line_datum(), collateral_qty: usd(2) }),
        Output {
          ..v,
          value: assets.from_lovelace(1_000_000)
            |> assets.add(h.collateral_policy, h.collateral_name, usd(2)),
        },
      ],
    },
  )
}

// ----------------------------------------------------- WithdrawCollateral
// Rosa owes 1,000 against 2 lXAU at 2,000: 0.714286 lXAU is the least that
// keeps the line under 70%.

fn backed() -> LineDatum {
  LineDatum { ..h.line_datum(), debt_norm: usd(1_000), collateral_qty: usd(2) }
}

fn take_tx(left: Int, signer: ByteArray) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      h.line_input(backed()),
      h.vault_input(usd(2), h.line_id(), "vault"),
    ],
    reference_inputs: [
      h.pool_input(usd(99_100), pool_with(usd(1_000))),
      ..h.refs()
    ],
    outputs: [
      h.line_output(LineDatum { ..backed(), collateral_qty: left }),
      h.vault_output(left, h.line_id()),
    ],
    extra_signatories: [signer],
  }
}

fn take(qty: Int) -> Action {
  WithdrawCollateral { qty, line_out_ix: 0, vault_out_ix: 1 }
}

test withdraw_collateral_down_to_the_limit() {
  run(take(usd(2) - 714_286), take_tx(714_286, h.borrower_key))
}

test withdraw_collateral_leaving_the_line_unborrowable() fail {
  run(take(usd(2) - 714_285), take_tx(714_285, h.borrower_key))
}

test withdraw_collateral_by_a_card_holder() fail {
  run(take(usd(1)), take_tx(usd(1), h.mother_key))
}

test withdraw_collateral_disagreeing_with_qty() fail {
  run(take(usd(1) - 1), take_tx(usd(1), h.borrower_key))
}

test withdraw_all_the_collateral() fail {
  run(take(usd(2)), take_tx(0, h.borrower_key) |> with_refs(h.refs()))
}

test withdraw_collateral_without_the_pool() fail {
  run(take(usd(1)), take_tx(usd(1), h.borrower_key) |> with_refs(h.refs()))
}

test withdraw_collateral_at_an_old_price() fail {
  run(
    take(usd(1)),
    take_tx(usd(1), h.borrower_key)
      |> with_refs(
          [
            h.pool_input(usd(99_100), pool_with(usd(1_000))),
            h.market_ref(h.settings()),
            h.oracle_ref(math.demo_price, h.now - 2 * h.hour, h.now + h.hour),
          ],
        ),
  )
}

test withdraw_collateral_spending_the_pool() fail {
  let t = take_tx(usd(1), h.borrower_key)
  run(
    take(usd(1)),
    Transaction {
      ..t,
      inputs: [h.pool_input(usd(99_100), pool_with(usd(1_000))), ..t.inputs],
    },
  )
}

// --------------------------------------------------------------- CloseLine

fn returned(owner: Credential, qty: Int) -> Output {
  Output {
    address: h.plb_of(owner),
    value: assets.from_lovelace(2_000_000)
      |> assets.add(h.collateral_policy, h.collateral_name, qty),
    datum: InlineDatum(h.line_id()),
    reference_script: None,
  }
}

fn close_ok() -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [h.line_input(h.line_datum()), rosa_vault()],
    outputs: [returned(VerificationKey(h.borrower_key), usd(1))],
    mint: h.mint_one(h.line_id(), -1),
    extra_signatories: [h.borrower_key],
  }
}

const close = CloseLine { owner_out_ix: 0 }

test close_a_paid_line() {
  run(close, close_ok())
}

test close_with_debt() fail {
  run(
    close,
    Transaction {
      ..close_ok(),
      inputs: [
        h.line_input(LineDatum { ..h.line_datum(), debt_norm: 1 }),
        rosa_vault(),
      ],
    },
  )
}

test close_by_a_card_holder() fail {
  run(close, Transaction { ..close_ok(), extra_signatories: [h.mother_key] })
}

test close_returning_the_collateral_to_another_owner() fail {
  run(
    close,
    Transaction {
      ..close_ok(),
      outputs: [returned(VerificationKey(h.stranger_key), usd(1))],
    },
  )
}

test close_without_burning_the_nft() fail {
  run(close, Transaction { ..close_ok(), mint: assets.zero })
}

test close_leaving_the_vault_behind() fail {
  run(
    close,
    Transaction {
      ..close_ok(),
      inputs: [
        h.line_input(h.line_datum()),
        h.collateral_input(h.borrower_key, usd(1)),
      ],
    },
  )
}

test close_with_a_vault_of_another_line() fail {
  run(
    close,
    Transaction {
      ..close_ok(),
      inputs: [
        h.line_input(h.line_datum()),
        rosa_vault(),
        h.vault_input(usd(1), other_line_id(), "other"),
      ],
      outputs: [returned(VerificationKey(h.borrower_key), usd(2))],
    },
  )
}

// --------------------------------------------------------------- Liquidate
// Rosa owes 1,000 against 1 lXAU. At 1,240 the line is past the threshold
// (1,000 > 1,240 x 80%). The issuer pays 1,000 to the pool and the 1% fee
// (10) to the reserve, and takes 1,060 of collateral: 0.854838 lXAU. Rosa
// keeps 0.145162 lXAU and her 4 ADA.

fn underwater() -> LineDatum {
  LineDatum { ..h.line_datum(), debt_norm: usd(1_000) }
}

fn liquidate_tx(
  price: Int,
  pool_out: Output,
  borrower_out: Output,
  vaults: List<Input>,
) -> Transaction {
  Transaction {
    ..h.base(),
    inputs: [
      h.pool_input(usd(99_100), pool_with(usd(1_000))),
      h.line_input(underwater()),
      wallet_input(h.issuer_key, "issuer"),
      ..vaults
    ],
    reference_inputs: [h.market_ref(h.settings()), h.price_ref(price)],
    outputs: [pool_out, borrower_out],
    mint: h.mint_one(h.line_id(), -1),
    extra_signatories: [h.issuer_key],
  }
}

fn liquidated(cash: Int, reserve: Int) -> Output {
  h.pool_output(cash, PoolDatum { ..pool_with(0), reserve })
}

/// The rest of the collateral and the line's 4 ADA back to Rosa's PLB.
fn kept(qty: Int) -> Output {
  Output {
    address: h.plb_of(VerificationKey(h.borrower_key)),
    value: assets.from_lovelace(4_000_000)
      |> assets.add(h.collateral_policy, h.collateral_name, qty),
    datum: InlineDatum(h.line_id()),
    reference_script: None,
  }
}

/// The rest of the collateral's value in USDrf and the 4 ADA, to her wallet.
fn kept_in_usdrf(qty: Int) -> Output {
  Output {
    ..h.payout(h.wallet(h.borrower_key), qty, h.line_id()),
    value: assets.from_lovelace(4_000_000)
      |> assets.add(h.stable_policy, h.stable_name, qty),
  }
}

const liquidate = Liquidate { pool_out_ix: 0, borrower_out_ix: 1 }

const paid = 100_110 * h.usd

const fee = 10 * h.usd

fn liquidate_ok() -> Transaction {
  liquidate_tx(
    1_240_000_000,
    liquidated(paid, fee),
    kept(145_162),
    [rosa_vault()],
  )
}

test liquidate_a_line_past_the_threshold() {
  run(liquidate, liquidate_ok())
}

/// 0.145162 lXAU at 1,240 is 180.000880 USDrf.
test liquidate_paying_rosa_the_rest_in_usdrf() {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [liquidated(paid, fee), kept_in_usdrf(180_000_880)],
    },
  )
}

test liquidate_paying_rosa_one_unit_less_in_usdrf() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [liquidated(paid, fee), kept_in_usdrf(180_000_879)],
    },
  )
}

test liquidate_with_a_shortfall() {
  // At 1,000 the lXAU is worth less than 1,050: the issuer takes it all for
  // 1,000 / 1.05 = 952.380952, no fee, and 47.619048 is bad debt.
  run(
    liquidate,
    liquidate_tx(
      1_000_000_000,
      liquidated(usd(99_100) + 952_380_952, 0),
      kept_in_usdrf(0),
      [rosa_vault()],
    ),
  )
}

test liquidate_a_healthy_line() fail {
  run(
    liquidate,
    liquidate_tx(
      math.demo_price,
      liquidated(paid, fee),
      kept(470_000),
      [rosa_vault()],
    ),
  )
}

/// At 1,400 the cards stop, but nothing is sold: 1,000 <= 1,400 x 80%.
test liquidate_at_the_price_that_only_stops_the_cards() fail {
  run(
    liquidate,
    liquidate_tx(
      1_400_000_000,
      liquidated(paid, fee),
      kept(242_858),
      [rosa_vault()],
    ),
  )
}

test liquidate_returning_one_unit_less() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [liquidated(paid, fee), kept(145_161)],
    },
  )
}

test liquidate_paying_the_pool_one_unit_less() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [liquidated(paid - 1, fee), kept(145_162)],
    },
  )
}

test liquidate_without_the_fee() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [liquidated(usd(100_100), 0), kept(145_162)],
    },
  )
}

test liquidate_the_fee_outside_the_reserve() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [liquidated(paid, 0), kept(145_162)],
    },
  )
}

test liquidate_keeping_the_borrowers_lovelace() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [
        liquidated(paid, fee),
        Output {
          ..kept(145_162),
          value: assets.from_lovelace(2_000_000)
            |> assets.add(h.collateral_policy, h.collateral_name, 145_162),
        },
      ],
    },
  )
}

test liquidate_returning_to_someone_else() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [
        liquidated(paid, fee),
        Output {
          ..kept(145_162),
          address: h.plb_of(VerificationKey(h.stranger_key)),
        },
      ],
    },
  )
}

test liquidate_paying_the_rest_to_someone_else() fail {
  run(
    liquidate,
    Transaction {
      ..liquidate_ok(),
      outputs: [
        liquidated(paid, fee),
        Output {
          ..kept_in_usdrf(180_000_880),
          address: h.wallet(h.stranger_key),
        },
      ],
    },
  )
}

test liquidate_without_the_issuer() fail {
  run(liquidate, Transaction { ..liquidate_ok(), extra_signatories: [] })
}

test liquidate_signed_by_someone_else() fail {
  run(
    liquidate,
    Transaction { ..liquidate_ok(), extra_signatories: [h.liquidator_key] },
  )
}

test liquidate_without_burning_the_nft() fail {
  run(liquidate, Transaction { ..liquidate_ok(), mint: assets.zero })
}

test liquidate_leaving_the_vault_behind() fail {
  run(
    liquidate,
    liquidate_tx(1_240_000_000, liquidated(paid, fee), kept(145_162), []),
  )
}

test liquidate_with_a_vault_of_another_line() fail {
  run(
    liquidate,
    liquidate_tx(
      1_240_000_000,
      liquidated(paid, fee),
      kept(145_162),
      [rosa_vault(), h.vault_input(usd(1), other_line_id(), "other")],
    ),
  )
}

test liquidate_naming_the_pool_as_the_borrower_output() fail {
  run(
    Liquidate { pool_out_ix: 0, borrower_out_ix: 0 },
    Transaction { ..liquidate_ok(), outputs: [liquidated(paid, fee)] },
  )
}

/// Default: at 2,000 the line is healthy, but `now` is `late` past its due.
/// The issuer takes 1,060 of collateral, 0.53 lXAU; Rosa keeps 0.47.
fn defaulted_tx(late: Int) -> Transaction {
  let tx = liquidate_tx(
    math.demo_price,
    liquidated(paid, fee),
    kept(470_000),
    [rosa_vault()],
  )
  Transaction {
    ..tx,
    inputs: [
      h.pool_input(usd(99_100), pool_with(usd(1_000))),
      h.line_input(LineDatum { ..underwater(), due: h.now - late }),
      wallet_input(h.issuer_key, "issuer"),
      rosa_vault(),
    ],
  }
}

test liquidate_a_healthy_line_in_default() {
  run(liquidate, defaulted_tx(7 * math.day_ms + 1))
}

test liquidate_a_healthy_line_within_the_grace() fail {
  run(liquidate, defaulted_tx(7 * math.day_ms))
}

test liquidate_a_paid_line_past_due() fail {
  let tx = defaulted_tx(7 * math.day_ms + 1)
  run(
    liquidate,
    Transaction {
      ..tx,
      inputs: [
        h.pool_input(usd(99_100), pool_with(0)),
        h.line_input(
          LineDatum { ..h.line_datum(), due: h.now - 8 * math.day_ms },
        ),
        rosa_vault(),
      ],
      outputs: [h.pool_output(usd(99_100), pool_with(0)), kept(usd(1))],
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
