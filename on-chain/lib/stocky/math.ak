//// The protocol's formulas: pure functions of integers. `off-chain/src/quote.ts`
//// implements the same ones with `bigint` and is tested on the same cases.

use aiken/fuzz
use aiken/math
use stocky/types.{IssuerAttestation, MarketSettings, PoolDatum}

pub const year_ms = 31_536_000_000

pub const bps = 10_000

pub fn settings_usable(s: MarketSettings) -> Bool {
  and {
    s.max_ltv_bps > 0,
    s.max_ltv_bps <= bps,
    s.fee_bps >= 0,
    s.fee_bps <= bps,
    s.liquidation_discount_bps >= 0,
    s.liquidation_discount_bps < bps,
    s.grace_ms > 0,
    s.max_term_ms > 0,
  }
}

pub fn attestation_usable(a: IssuerAttestation) -> Bool {
  a.price_num > 0 && a.price_den > 0
}

pub fn pool_usable(p: PoolDatum) -> Bool {
  p.rate_bps_year >= 0 && p.max_term_ms > 0
}

/// Simple interest for the whole term, rounded up.
pub fn interest(amount: Int, rate_bps_year: Int, term_ms: Int) -> Int {
  let den = bps * year_ms
  ( amount * rate_bps_year * term_ms + den - 1 ) / den
}

pub fn is_healthy(
  debt: Int,
  collateral_qty: Int,
  a: IssuerAttestation,
  max_ltv_bps: Int,
) -> Bool {
  debt * a.price_den * bps <= collateral_qty * a.price_num * max_ltv_bps
}

/// `(interest_part, principal_part)`: interest first.
pub fn split_payment(amount: Int, interest_left: Int) -> (Int, Int) {
  let interest_part = math.min(amount, interest_left)
  (interest_part, amount - interest_part)
}

/// Our share of an interest payment, rounded down.
pub fn fee(interest_part: Int, fee_bps: Int) -> Int {
  interest_part * fee_bps / bps
}

/// What the liquidator pays for the whole collateral, rounded down.
pub fn sale_amount(
  collateral_qty: Int,
  a: IssuerAttestation,
  discount_bps: Int,
) -> Int {
  collateral_qty * a.price_num * ( bps - discount_bps ) / ( a.price_den * bps )
}

/// `(to_lender, interest_part, surplus)`: principal first.
pub fn split_liquidation(
  sale: Int,
  principal_left: Int,
  interest_left: Int,
) -> (Int, Int, Int) {
  let to_lender = math.min(sale, principal_left + interest_left)
  let principal_part = math.min(to_lender, principal_left)
  (to_lender, to_lender - principal_part, sale - to_lender)
}

// ------------------------------------------------------------------ tests
// The demo table of the spec, in base units (6 decimals).

const day_ms = 86_400_000

fn price(num: Int, den: Int) -> IssuerAttestation {
  IssuerAttestation {
    holders: [],
    price_num: num,
    price_den: den,
    valuation_ref: "",
    price_valid_until: 0,
  }
}

test demo_interest() {
  interest(66_000_000_000, 1200, 180 * day_ms) == 3_905_753_425
}

test demo_loan_is_under_the_limit() {
  is_healthy(69_905_753_425, 100_000_000_000, price(1, 1), 7000)
}

test the_limit_is_inclusive() {
  is_healthy(70_000_000_000, 100_000_000_000, price(1, 1), 7000) && !is_healthy(
    70_000_000_001,
    100_000_000_000,
    price(1, 1),
    7000,
  )
}

test demo_full_payment() {
  let (i, p) = split_payment(69_905_753_425, 3_905_753_425)
  let f = fee(i, 1000)
  and {
    i == 3_905_753_425,
    p == 66_000_000_000,
    f == 390_575_342,
    69_905_753_425 - f == 69_515_178_083,
  }
}

test partial_payment_is_interest_first() {
  split_payment(1_000_000_000, 3_905_753_425) == (1_000_000_000, 0)
}

test demo_price_drop_makes_the_loan_callable() {
  !is_healthy(69_905_753_425, 100_000_000_000, price(9, 10), 7000)
}

test demo_liquidation_at_0_9() {
  let sale = sale_amount(100_000_000_000, price(9, 10), 1000)
  let (to_lender, i, surplus) = split_liquidation(
    sale,
    66_000_000_000,
    3_905_753_425,
  )
  and {
    sale == 81_000_000_000,
    to_lender == 69_905_753_425,
    fee(i, 1000) == 390_575_342,
    surplus == 11_094_246_575,
  }
}

test demo_liquidation_at_0_6() {
  let sale = sale_amount(100_000_000_000, price(6, 10), 1000)
  let (to_lender, i, surplus) = split_liquidation(
    sale,
    66_000_000_000,
    3_905_753_425,
  )
  and {
    sale == 54_000_000_000,
    to_lender == 54_000_000_000,
    i == 0,
    surplus == 0,
  }
}

test interest_of_one_unit_rounds_up() {
  interest(1, 1200, day_ms) == 1
}

test zero_rate_is_zero_interest() {
  interest(66_000_000_000, 0, 180 * day_ms) == 0
}

test fee_rounds_down() {
  fee(9, 1000) == 0 && fee(10, 1000) == 1
}

test sale_rounds_down_on_an_uneven_price() {
  sale_amount(10, price(1, 3), 1000) == 3
}

test settings_usable_bounds() {
  let s = MarketSettings {
    max_ltv_bps: 7000,
    fee_bps: 1000,
    liquidation_discount_bps: 1000,
    grace_ms: 1,
    max_term_ms: 1,
    liquidators: [],
  }
  and {
    settings_usable(s),
    !settings_usable(MarketSettings { ..s, max_ltv_bps: 0 }),
    !settings_usable(MarketSettings { ..s, max_ltv_bps: 10_001 }),
    !settings_usable(MarketSettings { ..s, fee_bps: -1 }),
    !settings_usable(MarketSettings { ..s, liquidation_discount_bps: 10_000 }),
    !settings_usable(MarketSettings { ..s, grace_ms: 0 }),
    !settings_usable(MarketSettings { ..s, max_term_ms: 0 }),
  }
}

test attestation_needs_a_positive_price() {
  attestation_usable(price(1, 1)) && !attestation_usable(price(0, 1)) && !attestation_usable(
    price(1, 0),
  )
}

// ------------------------------------------------------------- properties
// The same formulas over random inputs: each property is an invariant the
// validator leans on, checked on many cases instead of the demo ones.

fn amount() -> Fuzzer<Int> {
  fuzz.int_between(0, 1_000_000_000_000_000)
}

fn qty() -> Fuzzer<Int> {
  fuzz.int_between(1, 1_000_000_000_000_000)
}

fn rate() -> Fuzzer<Int> {
  fuzz.int_between(0, 100_000)
}

fn term() -> Fuzzer<Int> {
  fuzz.int_between(0, 10 * year_ms)
}

fn ratio() -> Fuzzer<(Int, Int)> {
  fuzz.both(fuzz.int_between(1, 1_000_000), fuzz.int_between(1, 1_000_000))
}

fn bps_value() -> Fuzzer<Int> {
  fuzz.int_between(0, bps)
}

/// Rounded up: never under the exact interest, and less than one unit over.
test prop_interest_rounds_up_by_less_than_one_unit(
  (a, r, t) via fuzz.tuple3(amount(), rate(), term()),
) {
  let exact = a * r * t
  let den = bps * year_ms
  let i = interest(a, r, t)
  i * den >= exact && ( i - 1 ) * den < exact
}

test prop_interest_grows_with_amount_rate_and_term(
  (a, r, t) via fuzz.tuple3(amount(), rate(), term()),
) {
  let i = interest(a, r, t)
  and {
    interest(a + 1, r, t) >= i,
    interest(a, r + 1, t) >= i,
    interest(a, r, t + 1) >= i,
  }
}

test prop_zero_amount_rate_or_term_is_zero_interest(
  (a, r, t) via fuzz.tuple3(amount(), rate(), term()),
) {
  interest(0, r, t) == 0 && interest(a, 0, t) == 0 && interest(a, r, 0) == 0
}

/// A payment splits into two non-negative parts that add up, interest first.
test prop_payment_split_adds_up(
  (paid, interest_left) via fuzz.both(amount(), amount()),
) {
  let (i, p) = split_payment(paid, interest_left)
  and {
    i + p == paid,
    i >= 0,
    p >= 0,
    i <= interest_left,
    p == 0 || i == interest_left,
  }
}

/// The fee is rounded down and never more than the interest it comes from.
test prop_fee_is_rounded_down_and_bounded(
  (i, f) via fuzz.both(amount(), bps_value()),
) {
  let x = fee(i, f)
  and {
    x >= 0,
    x <= i,
    x * bps <= i * f,
    ( x + 1 ) * bps > i * f,
  }
}

/// The lender gets at most the debt, the borrower the rest; nothing is lost.
test prop_liquidation_split_adds_up(
  (sale, principal, interest_left) via fuzz.tuple3(amount(), amount(), amount()),
) {
  let (to_lender, i, surplus) = split_liquidation(
    sale,
    principal,
    interest_left,
  )
  let debt = principal + interest_left
  and {
    to_lender + surplus == sale,
    to_lender <= debt,
    to_lender <= sale,
    surplus >= 0,
    i >= 0,
    i <= interest_left,
    to_lender - i <= principal,
    surplus == 0 || to_lender == debt,
  }
}

/// The liquidator never pays more than the collateral is worth, and a bigger
/// discount never makes them pay more.
test prop_sale_is_under_the_value_and_falls_with_the_discount(
  (q, (num, den), d) via fuzz.tuple3(qty(), ratio(), fuzz.int_between(0, 9_998)),
) {
  let a = price(num, den)
  let s = sale_amount(q, a, d)
  and {
    s >= 0,
    s * den <= q * num,
    sale_amount(q, a, d + 1) <= s,
  }
}

/// Health only improves with less debt, more collateral or a higher price.
test prop_health_is_monotonic(
  (debt, q, (num, den)) via fuzz.tuple3(amount(), qty(), ratio()),
) {
  let a = price(num, den)
  if is_healthy(debt, q, a, 7000) {
    and {
      is_healthy(debt - 1, q, a, 7000),
      is_healthy(debt, q + 1, a, 7000),
      is_healthy(debt, q, price(num + 1, den), 7000),
      is_healthy(debt, q, a, 7001),
    }
  } else {
    !is_healthy(debt + 1, q, a, 7000) && !is_healthy(debt, q - 1, a, 7000)
  }
}

/// Zero debt is always healthy; with a 100% LTV the limit is the full value.
test prop_health_bounds((q, (num, den)) via fuzz.both(qty(), ratio())) {
  let a = price(num, den)
  let value_floor = q * num / den
  and {
    is_healthy(0, q, a, 1),
    is_healthy(value_floor, q, a, bps),
    !is_healthy(value_floor + 1, q, a, bps),
  }
}
