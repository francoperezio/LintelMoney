"use client";

import { short } from "../../../lib/assets";
import { Actions, amount, day, View } from "../shell";

const ACTIONS = ["Enable a holder", "Set the price", "Apply"];

export default function IssuerView() {
  return (
    <View title="Issuer desk" lead="For the issuer of STKY-APT: who may hold the token and what it is worth." actions={ACTIONS}>
      {({ tokens, issuer: { current, pending } }) => (
        <>
          <section className="card">
            <h3>Price</h3>
            <dl className="facts">
              <div><dt>Current price</dt><dd>{amount(current.price, tokens.stable)} per {tokens.collateral.ticker}</dd></div>
              <div><dt>Set on</dt><dd>{day(current.setAt)}</dd></div>
              <div><dt>Valid until</dt><dd>{day(current.priceValidUntil)}</dd></div>
              <div><dt>Valuation hash</dt><dd className="mono wrap">{current.valuationRef}</dd></div>
            </dl>
          </section>
          <section className="card">
            <h3>Pending price</h3>
            {pending ? (
              <dl className="facts">
                <div><dt>Pending price</dt><dd>{amount(pending.price, tokens.stable)} per {tokens.collateral.ticker}</dd></div>
                <div><dt>Proposed on</dt><dd>{day(pending.setAt)}</dd></div>
                <div><dt>Can be applied from</dt><dd>{day(pending.applyAfter)}</dd></div>
                <div><dt>Valid until</dt><dd>{day(pending.priceValidUntil)}</dd></div>
                <div><dt>Valuation hash</dt><dd className="mono wrap">{pending.valuationRef}</dd></div>
              </dl>
            ) : <p className="hint">No change is waiting.</p>}
          </section>
          <section className="card">
            <h3>Holders</h3>
            <p className="hint">Credentials that may own {tokens.collateral.ticker}: wallets after KYC, and scripts such as the market.</p>
            <ul className="list">
              {current.holders.map((holder) => <li key={holder} className="mono" title={holder}>{short(holder, 16, 8)}</li>)}
            </ul>
            <Actions need="issuer" labels={ACTIONS} />
          </section>
        </>
      )}
    </View>
  );
}
