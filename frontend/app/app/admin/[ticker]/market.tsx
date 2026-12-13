"use client";
// One market for the operator: price and status, the frozen explainer, line health, lines to watch, rules and the operator actions.

import { useState } from "react";
import { ago, byRisk, slugOf, type MarketColumn, type MarketSnapshot } from "../../../../lib/market";
import { percent } from "../../shell";
import { Empty, ListRows, Notice, Segmented, Sheet, StatusChip, Tech, Top } from "../../ui";
import { HealthStack } from "../../ui/drawings";
import { Liquidate, PublishPrice, Reserve, Settings, SETTINGS, showSetting, time } from "../actions";
import { Flow, health, lines, owner, priceText, TONE, usd, WithSnapshot } from "../shared";

const ACTIONS = { price: "Publish price", risk: "Liquidate", settings: "Rules", reserve: "Reserve" } as const;
type ActionKey = keyof typeof ACTIONS;

function Detail({ s, m }: { s: MarketSnapshot; m: MarketColumn }) {
  const [act, setAct] = useState<ActionKey>("price");
  const t = s.tokens.stable, p = m.pool, { current, pending } = m.settings;
  const fresh = Boolean(m.price?.fresh);
  const since = m.price ? ago(s.asOf - m.price.created) : null;
  const h = health(m), watch = byRisk(m.lines).filter((l) => l.state !== "healthy");
  const shown = watch.length ? watch : byRisk(m.lines).slice(0, 5);
  const Panel = { price: PublishPrice, risk: Liquidate, settings: Settings, reserve: Reserve }[act];
  return (
    <>
      <Top back="/app/admin" eyebrow="Lintel" title={m.name === m.ticker ? m.ticker : `${m.name} (${m.ticker})`}
        right={<StatusChip tone={fresh ? "ok" : "bad"}>{fresh ? "Price fresh" : m.price ? `No fresh price for ${since}` : "No price yet"}</StatusChip>} />
      {!fresh && (
        <Notice tone="bad" title="This market is paused">
          The operator publishes the {m.ticker} price, and the market accepts one for {Number(current.oracleMaxAgeMs) / 3_600_000} hours. No fresh price arrived in that time, so the contract stops new spending, taking collateral back and liquidations. Repaying, adding collateral and closing a line still work. It resumes on its own once a fresh price is published.
        </Notice>
      )}
      <div className="a-cols l-wide">
        <div className="a-col">
          <Sheet title="Price">
            <p className="a-kpi">{t.ticker} {priceText(s, m)}</p>
            <p className="l-hint">{m.price ? `Per ${m.ticker}, published ${since} ago, expires ${time(m.price.expiry)}` : "No price published yet"}</p>
            <ListRows rows={p ? [["Lent from the pool", `${t.ticker} ${usd(p.borrowed, t)} of ${usd(p.cash + p.borrowed, t)}`], ["Pool use", percent(p.utilizationBps)]] : [["Pool", "No pool yet"]]} />
          </Sheet>
          <Sheet title="How the lines are">
            <HealthStack width={560} {...h} />
            <p className="l-hint">{lines(m.lines.length)}, {t.ticker} {usd(p?.borrowed ?? 0n, t)} borrowed.</p>
          </Sheet>
        </div>
        <Sheet title="Lines to watch" className="a-col">
          {m.lines.length === 0 ? <Empty title="No open lines" /> : <>
            {watch.length === 0 && <p className="l-hint">No line near the threshold. The largest are below.</p>}
            <table className="a-table">
              <thead><tr><th>Who</th><th className="num">Owes</th><th className="num">Against collateral</th></tr></thead>
              <tbody>{shown.map((l) => (
                <tr key={l.id}><td>{owner(l.ownerKey)}</td><td className="num">{usd(l.debt, t)}</td><td className="num"><StatusChip tone={TONE[l.state]}>{percent(l.ltvBps)}</StatusChip></td></tr>
              ))}</tbody>
            </table>
          </>}
        </Sheet>
      </div>
      <Tech label="Market rules" rows={SETTINGS.map(([label, key, kind]): [string, string] => [label,
        pending && pending[key] !== current[key] ? `${showSetting(current, key, kind)} → ${showSetting(pending, key, kind)} from ${time(pending.applyAfter)}` : showSetting(current, key, kind)])} />
      <section className="a-ops" aria-label="Operator actions">
        <h2 className="l-h2">Operator actions</h2>
        <Segmented label="Action" value={act} onChange={setAct} options={(Object.keys(ACTIONS) as ActionKey[]).map((k) => ({ value: k, label: ACTIONS[k] }))} />
        <Flow key={act} success={() => ({
          title: `${ACTIONS[act]}: done`,
          subtitle: `On-chain for ${m.ticker}. The market is read again.`,
          actions: [{ label: "Back to markets", href: "/app/admin" }],
        })}>
          <Panel s={s} m={m} />
        </Flow>
      </section>
    </>
  );
}

export function Market({ slug }: { slug: string }) {
  return (
    <WithSnapshot>{(s) => {
      const m = s.markets.find((x) => slugOf(x.ticker) === slug);
      return m ? <Detail s={s} m={m} /> : <><Top back="/app/admin" title="Market" /><Empty title={`No ${slug} market in this deployment`} /></>;
    }}</WithSnapshot>
  );
}
