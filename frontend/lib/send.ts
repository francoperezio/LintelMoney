// Send money: where the dollars can come from, in the order the screen lists them.
// Pure: reads the snapshot, computes nothing the library or quote.ts does not.
import { formatUnits } from "./assets";
import { debtLimit, lineAvailable, scoped, type Line, type LineCard, type MarketColumn, type MarketSnapshot } from "./market";
import { planOptions } from "./quote";

/** Allowances per line: mirrors MAX_CARDS in off-chain/src/lending.ts (kept here so the page bundle skips the library). */
export const MAX_CARDS = 8;

/** `market` is the column's `ix` (what Sign takes). A disabled source carries the reason. */
export type Source =
  | { kind: "allowance"; key: string; market: number; ticker: string; line: Line; ix: number; available: bigint; disabled?: string }
  /** `self`: the owner's own allowance on the line that can send the amount as is; null means step 1 adds or raises it. */
  | { kind: "line"; key: string; market: number; ticker: string; line: Line; rateBps: bigint; available: bigint; self: number | null;
      /** The new credit limit step 1 sets when only the limit stands in the way (collateral and pool cash cover the amount). */
      raise: bigint | null; disabled?: string }
  /** Open a line on `qty` of the asset (the plan of quote.ts), then send. */
  | { kind: "lock"; key: string; market: number; ticker: string; rateBps: bigint; qty: bigint; held: bigint; stopPrice: bigint; liquidationPrice: bigint; disabled?: string };

const usd = (s: MarketSnapshot, q: bigint) => `${formatUnits(q, s.tokens.stable.decimals)} ${s.tokens.stable.ticker}`;

/** Why the market cannot lend `amount` now, or undefined. */
function paused(s: MarketSnapshot, m: MarketColumn, amount: bigint): string | undefined {
  if (!m.pool) return "No pool yet";
  if (!m.price) return "No price yet";
  if (!m.price.fresh) return "Price is stale: spending paused";
  if (amount > m.pool.cash) return `The pool holds ${usd(s, m.pool.cash)}`;
}

/** Every source for `amount`, allowances first, then the wallet's lines, then one lock option per market (cheapest rate first). `limit`: the line a lock opens, at least `amount`. */
export function sendSources(s: MarketSnapshot, amount: bigint, limit = amount): Source[] {
  const me = s.wallet;
  if (!me) return [];
  const markets = s.markets.filter((m) => m.pool);
  const allowances: Source[] = markets.flatMap((m) => m.lines.filter((l) => l.ownerKey !== me.keyHash).flatMap((line) => line.cards.flatMap((c, ix) => {
    if (c.holder.hash !== me.keyHash) return [];
    const disabled = c.frozen ? "Frozen by the owner" : paused(s, m, amount) ?? (amount > c.available ? `${usd(s, c.available)} left this month` : undefined);
    return [{ kind: "allowance" as const, key: `allowance:${line.id}:${ix}`, market: m.ix, ticker: m.ticker, line, ix, available: c.available, disabled }];
  })));
  const lines: Source[] = markets.flatMap((m) => m.lines.filter((l) => l.ownerKey === me.keyHash).map((line) => {
    const sm = scoped(s, m), available = lineAvailable(sm, line);
    // The line grows as it is used: past its limit, step 1 raises it, as far as the collateral (max LTV) and the pool allow.
    const room = [debtLimit(sm, line.collateralQty) - line.debt, m.pool!.cash].reduce((a, b) => (a < b ? a : b));
    const raise = m.price?.fresh && amount > available && amount <= room ? lineFor(line.debt + amount, line.debt + amount, s.tokens.stable.decimals) : null;
    const self = raise ? -1 : line.cards.findIndex((c) => c.holder.hash === me.keyHash && !c.frozen && c.available >= amount);
    const full = self < 0 && !line.cards.some((c) => c.holder.hash === me.keyHash) && line.cards.length >= MAX_CARDS;
    const disabled = paused(s, m, amount) ?? (amount > available && !raise ? `${usd(s, room > 0n ? room : 0n)} can be drawn now: add collateral in Manage my line` : full ? `${MAX_CARDS} allowances in use: remove one in Manage my line` : undefined);
    return { kind: "line" as const, key: `line:${line.id}`, market: m.ix, ticker: m.ticker, line, rateBps: m.pool!.rateBpsYear, available, self: self < 0 ? null : self, raise, disabled };
  }));
  const held = (m: MarketColumn) => s.assets.find((a) => a.asset.unit === m.collateral.unit)?.held ?? 0n;
  // One line per asset per wallet: where the wallet owns a line, sending goes through it, never a second one.
  const owns = (m: MarketColumn) => m.lines.some((l) => l.ownerKey === me.keyHash);
  const { options } = planOptions(limit, markets.filter((m) => !owns(m)).map((m) => ({ name: String(m.ix), held: held(m), price: m.price?.price ?? 0n, settings: m.settings.current })));
  const locks: Source[] = options.map((o) => {
    const m = markets.find((x) => String(x.ix) === o.name)!;
    const disabled = !me.roles.holder ? "The issuer has not enabled your wallet" : paused(s, m, amount) ?? (o.enough || amount <= 0n ? undefined : `You hold ${formatUnits(o.held, m.collateral.decimals)} ${m.ticker}`);
    return { kind: "lock" as const, key: `lock:${m.ix}`, market: m.ix, ticker: m.ticker, rateBps: m.settings.current.rateBpsYear, qty: o.qty, held: o.held, stopPrice: o.stopPrice, liquidationPrice: o.liquidationPrice, disabled };
  });
  return [...allowances, ...lines, ...locks];
}

/**
 * The credit limit of a line opened to send `amount` (or the `limit` asked, if larger): rounded up to a whole
 * dollar, plus one. With a borrow index above 1 the debt rounds up past the amount drawn, so a limit of exactly
 * the amount would refuse the send. Only the amount sent is drawn.
 */
export function lineFor(amount: bigint, limit: bigint, decimals: number): bigint {
  const one = 10n ** BigInt(decimals), top = limit > amount ? limit : amount;
  return ((top + one - 1n) / one) * one + one;
}

/**
 * The line's allowances after making room for the owner to send `amount`: their own,
 * unfrozen and raised to fit, or a new one for the line's whole limit (so the next send is one step). Null when all `MAX_CARDS` are someone else's.
 */
export function selfCards(line: Line, key: string, amount: bigint): { cards: LineCard[]; ix: number } | null {
  const ix = line.cards.findIndex((c) => c.holder.hash === key);
  if (ix >= 0) {
    const c = line.cards[ix]!, need = c.spentNow + amount;
    return { ix, cards: line.datum.cards.map((d, i) => (i === ix ? { ...d, frozen: false, limit: d.limit > need ? d.limit : need } : d)) };
  }
  if (line.datum.cards.length >= MAX_CARDS) return null;
  return { ix: line.datum.cards.length, cards: [...line.datum.cards, { holder: { kind: "key", hash: key }, limit: amount > line.creditLimit ? amount : line.creditLimit, spent: 0n, periodStart: 0n, frozen: false }] };
}
