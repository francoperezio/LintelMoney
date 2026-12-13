//// The protocol's formulas: pure functions of integers and of `PoolDatum`.
//// Each pool action is a transition of the datum built from these, so a later
//// batch action can fold the same functions over many requests.
//// `off-chain/src/quote.ts` implements the same ones with `bigint` and is
//// tested on the same cases. Rounding always favors the pool.

use aiken/fuzz
use aiken/math
use cardano/address.{VerificationKey}
use stocky/types.{Card, MarketSettings, PoolDatum}

pub const year_ms = 31_536_000_000

pub const bps = 10_000

/// The index unit: an index of `ray` is 1.
pub const ray = 1_000_000_000_000_000_000

/// Highest rate the settings may hold: 1000% a year.
pub const max_rate_bps = 100_000

fn ceil_div(a: Int, b: Int) -> Int {
  ( a + b - 1 ) / b
}

pub fn settings_usable(s: MarketSettings) -> Bool {
  and {
    s.rate_bps_year >= 0,
    s.rate_bps_year <= max_rate_bps,
    s.fee_bps >= 0,
    s.fee_bps <= bps,
    s.max_ltv_bps > 0,
    s.max_ltv_bps < s.liquidation_threshold_bps,
    s.liquidation_threshold_bps <= bps,
    s.liquidation_bonus_bps >= 0,
    s.liquidation_fee_bps >= 0,
    // At the threshold the collateral covers the debt, the bonus and the fee.
    s.liquidation_threshold_bps * (
      bps + s.liquidation_bonus_bps + s.liquidation_fee_bps
    ) < bps * bps,
    s.oracle_scale > 0,
    s.oracle_max_age_ms > 0,
    s.grace_ms >= 0,
  }
}

// ------------------------------------------------------------------ index

/// `norm * index`, in USDrf, rounded down.
pub fn borrowed_down(norm: Int, index: Int) -> Int {
  norm * index / ray
}

/// A debt now: `norm * index`, rounded up.
pub fn debt_of(norm: Int, index: Int) -> Int {
  ceil_div(norm * index, ray)
}

/// The normalized debt a new loan of `amount` records, rounded up.
pub fn norm_of_borrow(amount: Int, index: Int) -> Int {
  ceil_div(amount * ray, index)
}

/// The normalized debt a partial payment of `amount` clears, rounded down.
pub fn norm_of_repay(amount: Int, index: Int) -> Int {
  amount * ray / index
}

/// Moves the index to `t` at the pool's rate; `fee_bps` of the interest goes
/// to the reserve. A `t` at or before the last accrual changes nothing.
pub fn accrue(p: PoolDatum, t: Int) -> PoolDatum {
  if t <= p.last_accrual {
    p
  } else {
    let growth = ceil_div(
      p.index * p.rate_bps_year * ( t - p.last_accrual ),
      bps * year_ms,
    )
    let index = p.index + growth
    let interest = borrowed_down(p.borrowed_norm, index) - borrowed_down(
      p.borrowed_norm,
      p.index,
    )
    PoolDatum {
      ..p,
      index,
      last_accrual: t,
      reserve: p.reserve + interest * p.fee_bps / bps,
    }
  }
}

/// The settings' rate and fee, from now on.
pub fn sync(p: PoolDatum, s: MarketSettings) -> PoolDatum {
  PoolDatum { ..p, rate_bps_year: s.rate_bps_year, fee_bps: s.fee_bps }
}

// ----------------------------------------------------------------- shares

/// What the providers own, with the borrowed part rounded up.
pub fn assets_up(p: PoolDatum, cash: Int) -> Int {
  cash + debt_of(p.borrowed_norm, p.index) - p.reserve
}

/// What the providers own, with the borrowed part rounded down.
pub fn assets_down(p: PoolDatum, cash: Int) -> Int {
  cash + borrowed_down(p.borrowed_norm, p.index) - p.reserve
}

/// Shares a deposit of `amount` mints, rounded down.
pub fn shares_for(amount: Int, p: PoolDatum, cash: Int) -> Int {
  amount * p.total_shares / assets_up(p, cash)
}

/// USDrf that burning `shares` pays, rounded down.
pub fn withdrawal_for(shares: Int, p: PoolDatum, cash: Int) -> Int {
  shares * assets_down(p, cash) / p.total_shares
}

// ------------------------------------------------------------------- risk

/// `debt <= value * limit_bps`, with value = qty * price / scale.
pub fn within(
  debt: Int,
  qty: Int,
  price: Int,
  scale: Int,
  limit_bps: Int,
) -> Bool {
  debt * bps * scale <= qty * price * limit_bps
}

pub fn borrowable(debt: Int, qty: Int, price: Int, s: MarketSettings) -> Bool {
  within(debt, qty, price, s.oracle_scale, s.max_ltv_bps)
}

pub fn liquidatable(debt: Int, qty: Int, price: Int, s: MarketSettings) -> Bool {
  !within(debt, qty, price, s.oracle_scale, s.liquidation_threshold_bps)
}

/// Past `due` plus the grace, with debt left.
pub fn defaulted(debt: Int, due: Int, s: MarketSettings, lower: Int) -> Bool {
  debt > 0 && lower > due + s.grace_ms
}

/// `(taken, to_pool, fee, shortfall)` of a liquidation of `qty` owing `debt`.
/// The buyer pays `to_pool + fee` and takes `taken` of the collateral; the
/// owner keeps `qty - taken`. The buyer earns `debt * bonus` and the owner
/// pays the fee, when the collateral is worth enough:
/// - worth `debt * (1 + bonus + fee)` or more: the buyer takes that much,
///   rounded down, and pays the debt and the fee;
/// - worth `debt * (1 + bonus)` or more: the buyer takes it all and pays its
///   value less its bonus, the debt first and the rest as the fee;
/// - less: the buyer takes it all and pays its value over `1 + bonus`, all to
///   the pool, and the rest of the debt is the shortfall.
pub fn seize(
  qty: Int,
  price: Int,
  debt: Int,
  s: MarketSettings,
) -> (Int, Int, Int, Int) {
  let worth = qty * price * bps
  let scale = s.oracle_scale
  let with_bonus = debt * ( bps + s.liquidation_bonus_bps )
  let full = with_bonus + debt * s.liquidation_fee_bps
  if worth >= full * scale {
    (
      full * scale / ( bps * price ),
      debt,
      debt * s.liquidation_fee_bps / bps,
      0,
    )
  } else if worth >= with_bonus * scale {
    let value = qty * price / scale
    (qty, debt, value - debt - debt * s.liquidation_bonus_bps / bps, 0)
  } else {
    let paid = worth / ( scale * ( bps + s.liquidation_bonus_bps ) )
    (qty, paid, 0, debt - paid)
  }
}

/// The reserve absorbs bad debt first, down to zero.
pub fn absorb(reserve: Int, shortfall: Int) -> Int {
  math.max(0, reserve - shortfall)
}

// ------------------------------------------------------------------ cards

/// Most cards a line may hold.
pub const max_cards = 8

/// `(spent_base, period_start')` of a card spending at `lower`: a new period
/// starts, from zero, once the last one has run `period_ms`.
pub fn card_period(card: Card, period_ms: Int, lower: Int) -> (Int, Int) {
  if lower >= card.period_start + period_ms {
    (0, lower)
  } else {
    (card.spent, card.period_start)
  }
}

// ------------------------------------------------------------------ tests
// The demo table of the spec, in base units (6 decimals). lXAU at 2,000.

pub const usd = 1_000_000

pub const day_ms = 86_400_000

pub fn demo_settings() -> MarketSettings {
  MarketSettings {
    rate_bps_year: 800,
    fee_bps: 1000,
    max_ltv_bps: 7000,
    liquidation_threshold_bps: 8000,
    liquidation_bonus_bps: 500,
    liquidation_fee_bps: 100,
    oracle_policy: #"",
    oracle_name: "OracleFeed",
    oracle_scale: 1_000_000,
    oracle_max_age_ms: 3_600_000,
    grace_ms: 7 * day_ms,
  }
}

/// 2,000 USDrf per lXAU, times the scale.
pub const demo_price = 2_000_000_000

/// After the seed (100), a deposit of 100,000 and a loan of 60,000.
fn demo_pool() -> PoolDatum {
  PoolDatum {
    total_shares: 100_100 * usd,
    borrowed_norm: 60_000 * usd,
    index: ray,
    last_accrual: 0,
    reserve: 0,
    rate_bps_year: 800,
    fee_bps: 1000,
  }
}

const demo_cash = 40_100 * usd

test demo_deposit_mints_at_par() {
  let seeded = PoolDatum {
    total_shares: 100 * usd,
    borrowed_norm: 0,
    index: ray,
    last_accrual: 0,
    reserve: 0,
    rate_bps_year: 800,
    fee_bps: 1000,
  }
  shares_for(100_000 * usd, seeded, 100 * usd) == 100_000 * usd
}

test demo_loan_is_under_the_limit() {
  let norm = norm_of_borrow(60_000 * usd, ray)
  and {
    norm == 60_000 * usd,
    borrowable(debt_of(norm, ray), 50 * usd, demo_price, demo_settings()),
    borrowable(70_000 * usd, 50 * usd, demo_price, demo_settings()),
    !borrowable(70_000 * usd + 1, 50 * usd, demo_price, demo_settings()),
  }
}

test demo_one_year_at_8_percent() {
  let p = accrue(demo_pool(), year_ms)
  and {
    p.index == 1_080_000_000_000_000_000,
    debt_of(60_000 * usd, p.index) == 64_800 * usd,
    p.reserve == 480 * usd,
    assets_down(p, demo_cash) == 104_420 * usd,
    // Share value 1.043156 USDrf, rounded down.
    withdrawal_for(usd, p, demo_cash) == 1_043_156,
  }
}

test demo_rate_change_keeps_the_interest_already_accrued() {
  let a = accrue(demo_pool(), year_ms)
  let b = accrue(
    sync(a, MarketSettings { ..demo_settings(), rate_bps_year: 1200 }),
    2 * year_ms,
  )
  // 1.08 then 1.08 * 1.12
  b.index == 1_209_600_000_000_000_000
}

/// At 1,600 the 50 lXAU are worth 80,000: the issuer pays 64,800 and the 1%
/// fee (648) and takes 68,688 of collateral (42.93 lXAU); 7.07 lXAU stay.
test demo_liquidation_at_1600() {
  let s = demo_settings()
  let debt = 64_800 * usd
  let price = 1_600_000_000
  and {
    !liquidatable(debt, 50 * usd, demo_price, s),
    liquidatable(debt, 50 * usd, price, s),
    seize(50 * usd, price, debt, s) == (42_930_000, debt, 648 * usd, 0),
  }
}

/// At 1,200 they are worth 60,000, under 64,800 x 1.05: the issuer takes them
/// all for 60,000 / 1.05, and the reserve, then the providers, lose the rest.
test demo_liquidation_at_1200_hits_the_reserve_then_the_providers() {
  let (taken, to_pool, fee, shortfall) = seize(
    50 * usd,
    1_200_000_000,
    64_800 * usd,
    demo_settings(),
  )
  and {
    taken == 50 * usd,
    to_pool == 57_142_857_142,
    fee == 0,
    shortfall == 7_657_142_858,
    absorb(480 * usd, shortfall) == 0,
    absorb(480 * usd, 100 * usd) == 380 * usd,
  }
}

/// Worth 1,055 against 1,000: past the bonus, short of the whole fee. The
/// issuer takes it all, keeps its 50, and the fee is the 5 left.
test the_fee_takes_only_what_the_bonus_leaves() {
  seize(1_055, 1_000_000, 1_000, demo_settings()) == (1_055, 1_000, 5, 0)
}

test the_liquidation_threshold_is_exclusive() {
  // value 100,000 at 2,000; threshold 80,000
  let s = demo_settings()
  !liquidatable(80_000 * usd, 50 * usd, demo_price, s) && liquidatable(
    80_000 * usd + 1,
    50 * usd,
    demo_price,
    s,
  )
}

test card_period_resets_exactly_when_the_period_ends() {
  let card = Card {
    holder: VerificationKey(#""),
    limit: 500 * usd,
    spent: 35 * usd,
    period_start: 0,
    frozen: False,
  }
  and {
    card_period(card, 30 * day_ms, 30 * day_ms - 1) == (35 * usd, 0),
    card_period(card, 30 * day_ms, 30 * day_ms) == (0, 30 * day_ms),
  }
}

/// 225 spent, 30 days at 8%: about 226.48 owed.
test demo_thirty_days_of_interest_on_a_line() {
  let p = PoolDatum { ..demo_pool(), borrowed_norm: 225 * usd, last_accrual: 0 }
  debt_of(225 * usd, accrue(p, 30 * day_ms).index) == 226_479_453
}

test accrue_does_nothing_at_or_before_the_last_accrual() {
  let p = PoolDatum { ..demo_pool(), last_accrual: 1000 }
  accrue(p, 1000) == p && accrue(p, 999) == p
}

test accrue_one_ms_moves_the_index() {
  // ray * 800 / (10_000 * year_ms), rounded up
  accrue(demo_pool(), 1).index == ray + 2_536_784
}

test zero_rate_never_moves_the_index() {
  accrue(PoolDatum { ..demo_pool(), rate_bps_year: 0 }, 10 * year_ms).index == ray
}

/// Rounding costs the borrower at most one base unit each way.
test a_one_unit_loan_owes_two_and_a_one_unit_payment_clears_nothing() {
  let index = 1_080_000_000_000_000_000
  and {
    debt_of(norm_of_borrow(1, index), index) == 2,
    norm_of_repay(1, index) == 0,
    norm_of_repay(2, index) == 1,
  }
}

/// The collateral taken rounds down, in the owner's favor.
test seize_rounds_down_on_an_uneven_price() {
  let (taken, _, _, _) = seize(10, 3, 1, demo_settings())
  // 1 x 1.06 at 3 per 1,000,000 units: 353,333.33 units
  taken == 10 && seize(1_000_000, 3, 1, demo_settings()) == (353_333, 1, 0, 0)
}

test settings_usable_bounds() {
  let s = demo_settings()
  and {
    settings_usable(s),
    settings_usable(MarketSettings { ..s, rate_bps_year: 0, fee_bps: 0 }),
    settings_usable(
      MarketSettings {
        ..s,
        liquidation_threshold_bps: bps - 1,
        liquidation_bonus_bps: 0,
        liquidation_fee_bps: 0,
      },
    ),
    !settings_usable(MarketSettings { ..s, rate_bps_year: -1 }),
    !settings_usable(MarketSettings { ..s, rate_bps_year: max_rate_bps + 1 }),
    !settings_usable(MarketSettings { ..s, fee_bps: -1 }),
    !settings_usable(MarketSettings { ..s, fee_bps: bps + 1 }),
    !settings_usable(MarketSettings { ..s, max_ltv_bps: 0 }),
    !settings_usable(MarketSettings { ..s, max_ltv_bps: 8000 }),
    !settings_usable(MarketSettings { ..s, liquidation_threshold_bps: bps + 1 }),
    !settings_usable(MarketSettings { ..s, liquidation_bonus_bps: -1 }),
    !settings_usable(MarketSettings { ..s, liquidation_fee_bps: -1 }),
    // 80% x 1.25 is 100%: at the threshold nothing would be left
    settings_usable(MarketSettings { ..s, liquidation_bonus_bps: 2_399 }),
    !settings_usable(MarketSettings { ..s, liquidation_bonus_bps: 2_400 }),
    !settings_usable(MarketSettings { ..s, liquidation_fee_bps: 2_000 }),
    !settings_usable(MarketSettings { ..s, grace_ms: -1 }),
    !settings_usable(MarketSettings { ..s, oracle_scale: 0 }),
    !settings_usable(MarketSettings { ..s, oracle_max_age_ms: 0 }),
  }
}

// ------------------------------------------------------------- properties

fn amount() -> Fuzzer<Int> {
  fuzz.int_between(0, 1_000_000_000_000_000)
}

fn positive() -> Fuzzer<Int> {
  fuzz.int_between(1, 1_000_000_000_000_000)
}

fn index() -> Fuzzer<Int> {
  fuzz.int_between(ray, 100 * ray)
}

fn elapsed() -> Fuzzer<Int> {
  fuzz.int_between(0, 10 * year_ms)
}

fn pool() -> Fuzzer<PoolDatum> {
  fuzz.map4(
    positive(),
    amount(),
    index(),
    fuzz.both(fuzz.int_between(0, max_rate_bps), fuzz.int_between(0, bps)),
    fn(shares, norm, i, (rate, fee)) {
      PoolDatum {
        total_shares: shares,
        borrowed_norm: norm,
        index: i,
        last_accrual: 0,
        reserve: 0,
        rate_bps_year: rate,
        fee_bps: fee,
      }
    },
  )
}

/// The index and the reserve never fall, and the fee is at most the interest.
test prop_accrual_is_monotonic((p, t) via fuzz.both(pool(), elapsed())) {
  let q = accrue(p, t)
  let interest = borrowed_down(q.borrowed_norm, q.index) - borrowed_down(
    p.borrowed_norm,
    p.index,
  )
  and {
    q.index >= p.index,
    q.reserve >= p.reserve,
    q.reserve - p.reserve <= interest,
    q.last_accrual >= p.last_accrual,
    q.borrowed_norm == p.borrowed_norm,
    q.total_shares == p.total_shares,
  }
}

/// Accruing in two steps never gives less than in one: compounding.
test prop_accrual_compounds(
  (p, (a, b)) via fuzz.both(pool(), fuzz.both(elapsed(), elapsed())),
) {
  accrue(accrue(p, a), a + b).index >= accrue(p, a + b).index
}

/// A loan never records less debt than it lent, and repaying the whole debt
/// clears at least the whole normalized debt.
test prop_borrow_and_repay_round_against_the_borrower(
  (a, i) via fuzz.both(positive(), index()),
) {
  let norm = norm_of_borrow(a, i)
  let debt = debt_of(norm, i)
  and {
    debt >= a,
    norm_of_repay(debt, i) >= norm,
    norm_of_repay(a, i) <= norm,
  }
}

/// A deposit followed by a withdrawal of the shares it minted never returns
/// more than was deposited.
test prop_deposit_then_withdraw_never_gains(
  (p, (cash, a)) via fuzz.both(pool(), fuzz.both(amount(), positive())),
) {
  let up = assets_up(p, cash)
  if up <= 0 {
    True
  } else {
    let minted = shares_for(a, p, cash)
    let after = PoolDatum { ..p, total_shares: p.total_shares + minted }
    withdrawal_for(minted, after, cash + a) <= a
  }
}

/// A liquidation adds up: the pool gets at most the debt and the rest is the
/// shortfall, the buyer takes at most the collateral, and the fee is at most
/// its share of the debt and only when the debt is paid.
test prop_seize_adds_up(
  (q, price, d) via fuzz.tuple3(
    positive(),
    fuzz.int_between(1, 1_000_000_000_000),
    amount(),
  ),
) {
  let s = demo_settings()
  let (taken, to_pool, fee, shortfall) = seize(q, price, d, s)
  and {
    taken >= 0,
    taken <= q,
    to_pool >= 0,
    to_pool + shortfall == d,
    shortfall >= 0,
    fee >= 0,
    fee <= d * s.liquidation_fee_bps / bps + 1,
    fee == 0 || shortfall == 0,
    // the owner keeps collateral only when the debt and the fee are paid
    taken == q || shortfall == 0,
  }
}

test default_starts_after_the_grace() {
  let s = demo_settings()
  let due = 1_000
  and {
    !defaulted(1, due, s, due + s.grace_ms),
    defaulted(1, due, s, due + s.grace_ms + 1),
    !defaulted(0, due, s, due + s.grace_ms + 1),
  }
}

/// Borrowable implies not liquidatable: the threshold is above the limit.
test prop_borrowable_is_never_liquidatable(
  (debt, q, price) via fuzz.tuple3(amount(), positive(), positive()),
) {
  let s = demo_settings()
  !borrowable(debt, q, price, s) || !liquidatable(debt, q, price, s)
}

/// The buyer never pays more than the collateral it takes is worth.
test prop_the_buyer_pays_at_most_the_value(
  (q, price, d) via fuzz.tuple3(
    positive(),
    fuzz.int_between(1, 1_000_000_000_000),
    amount(),
  ),
) {
  let s = demo_settings()
  let (taken, to_pool, fee, _) = seize(q, price, d, s)
  taken < q || ( to_pool + fee ) * s.oracle_scale <= q * price
}
