"use client";

import { Actions, amount, percent, View } from "../shell";

const ACTIONS = ["Mint test USDrf", "Deposit", "Withdraw"];

export default function ProviderView() {
  return (
    <View title="Lend to the pool" lead="For anyone with USDrf: deposit, earn the interest borrowers pay, withdraw." actions={ACTIONS}>
      {({ tokens, pool, settings, wallet }) => (
        <>
          <section className="card">
            <h3>The pool</h3>
            <dl className="facts">
              <div><dt>Cash</dt><dd>{amount(pool.cash, tokens.stable)}</dd></div>
              <div><dt>Lent out</dt><dd>{amount(pool.outstanding, tokens.stable)}</dd></div>
              <div><dt>Share price</dt><dd>{amount(pool.sharePrice, tokens.stable)} per {tokens.share.ticker}</dd></div>
              <div><dt>Rate borrowers pay</dt><dd>{percent(settings.current.rateBpsYear)} a year</dd></div>
            </dl>
          </section>
          <section className="card">
            <h3>Your position</h3>
            {wallet ? (
              <dl className="facts">
                <div><dt>{tokens.share.ticker}</dt><dd>{amount(wallet.shares, tokens.share)}</dd></div>
                <div><dt>Worth</dt><dd>{amount(wallet.sharesValue, tokens.stable)}</dd></div>
                <div><dt>{tokens.stable.ticker} in your wallet</dt><dd>{amount(wallet.stable, tokens.stable)}</dd></div>
              </dl>
            ) : <p className="hint">Connect Lace to see your {tokens.share.ticker} and what it is worth.</p>}
            <Actions labels={ACTIONS} />
          </section>
        </>
      )}
    </View>
  );
}
