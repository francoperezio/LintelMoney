"use client";

import { short } from "../../../lib/assets";
import { Actions, amount, day, Health, percent, View } from "../shell";

const VERIFY = "Get verified and receive test STKY-APT";

export default function UserView() {
  return (
    <View title="Borrow against your assets" lead="For a holder the issuer enabled: lock STKY-APT, take USDrf, pay it back." actions={[VERIFY, "Borrow", "Pay", "Add collateral"]}>
      {({ tokens, quote, loans, wallet }) => {
        const mine = wallet ? loans.filter((loan) => loan.borrower === wallet.address) : [];
        return (
          <>
            <section className="card">
              <h3>Your collateral</h3>
              {wallet ? (
                <dl className="facts">
                  <div><dt>{tokens.collateral.ticker}</dt><dd>{amount(wallet.collateral, tokens.collateral)}</dd></div>
                  <div><dt>Enabled by the issuer</dt><dd><span className={`tag ${wallet.roles.holder ? "ok" : "warn"}`}>{wallet.roles.holder ? "Enabled" : "Not enabled"}</span></dd></div>
                </dl>
              ) : <p className="hint">Connect Lace to see your {tokens.collateral.ticker} and whether the issuer enabled your wallet.</p>}
              {wallet && !wallet.roles.holder && <Actions labels={[VERIFY]} />}
            </section>

            {quote && (
              <section className="card">
                <h3>Borrow</h3>
                <div className="fields">
                  <label>Collateral ({tokens.collateral.ticker})<input readOnly value={amount(quote.collateralQty, tokens.collateral).split(" ")[0]} /></label>
                  <label>Amount ({tokens.stable.ticker})<input readOnly value={amount(quote.amount, tokens.stable).split(" ")[0]} /></label>
                  <label>Term (days)<input readOnly value={quote.termDays} /></label>
                </div>
                <dl className="facts">
                  <div><dt>Most you can borrow</dt><dd>{amount(quote.maxBorrow, tokens.stable)}</dd></div>
                  <div><dt>Interest</dt><dd>{amount(quote.interest, tokens.stable)}</dd></div>
                  <div><dt>Total to pay back</dt><dd>{amount(quote.debt, tokens.stable)}</dd></div>
                  <div><dt>Due</dt><dd>{day(quote.due)}</dd></div>
                </dl>
                <p className="hint">The amounts are fixed to one quote until the quote library is wired.</p>
                <Actions need="holder" labels={["Borrow"]} />
              </section>
            )}

            <h2>Your loans</h2>
            {!wallet && <p className="hint">Connect Lace to see your loans.</p>}
            {wallet && mine.length === 0 && <p className="hint">This wallet has no open loan.</p>}
            {mine.map((loan) => (
              <section className="card" key={loan.id}>
                <h3>Loan <span className="mono">{short(loan.id, 6, 4)}</span> <Health state={loan.state} /></h3>
                <dl className="facts">
                  <div><dt>Debt</dt><dd>{amount(loan.debt, tokens.stable)}</dd></div>
                  <div><dt>Collateral</dt><dd>{amount(loan.collateralQty, tokens.collateral)}</dd></div>
                  <div><dt>Debt against collateral value</dt><dd>{percent(loan.ltvBps)}</dd></div>
                  <div><dt>Due</dt><dd>{day(loan.due)}</dd></div>
                  <div><dt>Margin call deadline</dt><dd>{loan.callDeadline ? day(loan.callDeadline) : "Not called"}</dd></div>
                </dl>
                <Actions labels={["Pay", "Add collateral"]} />
              </section>
            ))}
          </>
        );
      }}
    </View>
  );
}
