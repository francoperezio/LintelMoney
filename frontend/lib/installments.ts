// A suggested repayment plan for a line: equal monthly payments (French schedule) at the market's yearly rate.
// UI only: the line repays any time; the chain checks only its due date (`due`, set at opening from the chosen term). Figures are dollars as numbers, for display.

export type Installment = { n: number; due: Date; payment: number; interest: number; principal: number; balance: number };
export type Schedule = { payment: number; total: number; interest: number; rows: Installment[] };

export const TERMS = [3, 6, 12, 18, 24] as const;

/** `start` plus `months`, on the same day capped at 28 so every month has it. */
export function addMonths(start: Date, months: number): Date {
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, Math.min(start.getUTCDate(), 28)));
}

/** `debt` repaid in `months` equal payments at `rateBpsYear`, the first one month after `start`. */
export function schedule(debt: number, rateBpsYear: number, months: number, start = new Date()): Schedule {
  if (!(debt > 0) || months < 1) return { payment: 0, total: 0, interest: 0, rows: [] };
  const r = rateBpsYear / 10_000 / 12;
  const payment = r === 0 ? debt / months : (debt * r) / (1 - (1 + r) ** -months);
  const rows: Installment[] = [];
  let balance = debt;
  for (let n = 1; n <= months; n++) {
    const interest = balance * r;
    const principal = n === months ? balance : payment - interest;
    balance = n === months ? 0 : balance - principal;
    rows.push({ n, due: addMonths(start, n), payment: principal + interest, interest, principal, balance });
  }
  const total = rows.reduce((a, x) => a + x.payment, 0);
  return { payment, total, interest: total - debt, rows };
}
