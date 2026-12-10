"use client";

import { short } from "../../../lib/assets";
import type { MarketSettings } from "../../../lib/market";
import { Actions, amount, day, Health, percent, txUrl, View } from "../shell";

const hours = (ms: number) => `${ms / 3_600_000} hours`;
const days = (ms: number) => `${ms / 86_400_000} days`;
const SETTINGS: [string, (s: MarketSettings) => string][] = [
  ["Most debt against collateral", (s) => percent(s.maxLtvBps)],
  ["Rate a year", (s) => percent(s.rateBpsYear)],
  ["Our share of interest", (s) => percent(s.feeBps)],
  ["Liquidation discount", (s) => percent(s.liquidationDiscountBps)],
  ["Time to cure a call", (s) => hours(s.graceMs)],
  ["Longest loan", (s) => days(s.maxTermMs)],
  ["Liquidators", (s) => s.liquidators.map((key) => short(key, 8, 4)).join(", ")],
];

export default function AdminView() {
  return (
    <View title="Operator desk" lead="For the operator: the market's risk settings, every loan, and the protocol's activity." actions={["Propose settings", "Apply settings", "Call", "Liquidate"]}>
      {({ tokens, settings: { current, pending }, loans, activity }) => (
        <>
          <section className="card">
            <h3>Market settings</h3>
            <div className="scroll">
              <table>
                <thead><tr><th>Setting</th><th>Current</th><th>Pending</th></tr></thead>
                <tbody>
                  {SETTINGS.map(([label, show]) => (
                    <tr key={label}><td>{label}</td><td className="mono">{show(current)}</td><td className="mono">{pending && show(pending) !== show(current) ? show(pending) : "–"}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">{pending ? `A change is waiting and can be applied from ${day(pending.applyAfter)}.` : "No change is waiting."}</p>
            <Actions need="operator" labels={["Propose settings", "Apply settings"]} />
          </section>

          <section className="card">
            <h3>Loans</h3>
            {loans.length === 0 ? <p className="hint">No open loan.</p> : (
              <div className="scroll">
                <table>
                  <thead><tr><th>Loan</th><th>Borrower</th><th className="num">Debt</th><th className="num">Of value</th><th>Health</th></tr></thead>
                  <tbody>
                    {loans.map((loan) => (
                      <tr key={loan.id}>
                        <td className="mono">{short(loan.id, 6, 4)}</td>
                        <td className="mono" title={loan.borrower}>{short(loan.borrower, 10, 4)}</td>
                        <td className="num">{amount(loan.debt, tokens.stable)}</td>
                        <td className="num">{percent(loan.ltvBps)}</td>
                        <td><Health state={loan.state} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <h2>Can be called or liquidated</h2>
          {loans.every((loan) => !loan.liquidation) && <p className="hint">Every loan is healthy.</p>}
          {loans.map((loan) => loan.liquidation && (
            <section className="card" key={loan.id}>
              <h3>Loan <span className="mono">{short(loan.id, 6, 4)}</span> <Health state={loan.state} /></h3>
              <dl className="facts">
                <div><dt>The buyer pays</dt><dd>{amount(loan.liquidation.pays, tokens.stable)}</dd></div>
                <div><dt>The buyer receives</dt><dd>{amount(loan.liquidation.receives, tokens.collateral)}</dd></div>
                <div><dt>Goes to the pool</dt><dd>{amount(loan.liquidation.toPool, tokens.stable)}</dd></div>
                <div><dt>Goes back to the borrower</dt><dd>{amount(loan.liquidation.surplus, tokens.stable)}</dd></div>
                {loan.callDeadline && <div><dt>The borrower can cure until</dt><dd>{day(loan.callDeadline)}</dd></div>}
              </dl>
              {loan.state === "callable" ? <Actions need="operator" labels={["Call"]} /> : <Actions need="liquidator" labels={["Liquidate"]} />}
            </section>
          ))}

          <section className="card">
            <h3>Activity</h3>
            {activity.length === 0 ? <p className="hint">No transaction yet.</p> : (
              <div className="scroll">
                <table>
                  <thead><tr><th>When</th><th>Action</th><th>Detail</th><th>Transaction</th></tr></thead>
                  <tbody>
                    {activity.map((entry) => (
                      <tr key={entry.txHash}>
                        <td>{day(entry.at)}</td><td>{entry.action}</td><td>{entry.detail}</td>
                        <td><a className="mono" href={txUrl(entry.txHash)} target="_blank" rel="noreferrer">{short(entry.txHash, 6, 4)}</a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </View>
  );
}
