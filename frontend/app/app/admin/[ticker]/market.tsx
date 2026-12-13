"use client";
// One market for the operator: price and status, the frozen explainer, line health, lines to watch, rules and the operator actions.

import { useState } from "react";
import { t as tr } from "../../../../lib/i18n";
import { ago, byRisk, slugOf, type MarketColumn, type MarketSnapshot } from "../../../../lib/market";
import { percent } from "../../shell";
import { Amount, AssetChip, Chip, Empty, HealthBar, Hero, Mini, Notice, Row, Segmented, Sheet, StatusChip, Tech, Top } from "../../ui";
import { Liquidate, PublishPrice, Reserve, Settings, SETTINGS, showSetting, time } from "../actions";
import { Flow, health, lines, owner, priceText, TONE, usd, WithSnapshot } from "../shared";

const ACTIONS = { price: "Price", risk: "Buybacks", settings: "Rules", reserve: "Reserve" } as const;
type ActionKey = keyof typeof ACTIONS;

function Detail({ s, m }: { s: MarketSnapshot; m: MarketColumn }) {
  const [act, setAct] = useState<ActionKey>("price");
  const [edit, setEdit] = useState(false);
  const t = s.tokens.stable, p = m.pool, { current, pending } = m.settings;
  const fresh = Boolean(m.price?.fresh);
  const since = m.price ? ago(s.asOf - m.price.created) : null;
  const watch = byRisk(m.lines).filter((l) => l.state !== "healthy");
  const shown = watch.length ? watch : byRisk(m.lines).slice(0, 5);
  const Panel = { price: PublishPrice, risk: Liquidate, settings: Settings, reserve: Reserve }[act];
  const minis = (
    <div className="l-two">
      <Mini icon={<AssetChip ticker={t.ticker} />} label={tr("Lent")} value={`${t.ticker} ${usd(p?.borrowed ?? 0n, t)}`} />
      <Mini icon="assets" label={tr("Loans")} value={m.lines.length} />
    </div>
  );
  return (
    <>
      <Top back="/app/admin" title={tr(m.name)} />
      <div className="a-col a-mk">
          <Hero>
            <div className="l-between a-wrap">
              <p className="l-label">{tr("Price")}</p>
              <StatusChip tone={fresh ? "ok" : "bad"}>{fresh ? tr("Price up to date") : m.price ? tr("No fresh price for {since}", { since: since ?? "" }) : tr("No price yet")}</StatusChip>
            </div>
            <Amount value={priceText(s, m)} currency="USD" />
            {!m.price && <p className="l-hint">{tr("No price published yet")}</p>}
          </Hero>
          {minis}
          {!fresh && (
            <Notice tone="bad" title={tr("This market is paused")}>
              {tr("The operator publishes the {ticker} price, and the market accepts one for {n} hours. No fresh price arrived in that time, so the contract stops new spending, taking collateral back and liquidations. Repaying, adding collateral and closing a line still work. It resumes on its own once a fresh price is published.", { ticker: m.ticker, n: Number(current.oracleMaxAgeMs) / 3_600_000 })}
            </Notice>
          )}
          <Sheet>
            <p className="l-label">{tr("Health")}</p>
            <HealthBar {...health(m)} />
          </Sheet>
          <section className="a-col a-sec" aria-label={tr("To watch")}>
            <div className="l-sech"><h2 className="l-h2">{watch.length || m.lines.length === 0 ? tr("To watch") : tr("Largest lines")}</h2></div>
            {m.lines.length === 0 ? <Empty title={tr("No open lines")} /> : <>
              <section className="l-sheet lst">
                {shown.map((l) => (
                  <Row key={l.id} name={owner(l.ownerKey)} sub={tr("Owes {amount}", { amount: `${t.ticker} ${usd(l.debt, t)}` })}
                    value={<Chip tone={TONE[l.state] === "ok" ? undefined : (TONE[l.state] as "warn" | "bad")}>{percent(l.ltvBps)}</Chip>} />
                ))}
              </section>
            </>}
          </section>
          <Tech label={tr("Market rules")} rows={[
            [tr("Lines"), `${lines(m.lines.length)}, ${p ? tr("{amount} of {total}", { amount: `${t.ticker} ${usd(p.borrowed, t)}`, total: usd(p.cash + p.borrowed, t) }) : `${t.ticker} 0`}`],
            [tr("Pool use"), p ? percent(p.utilizationBps) : tr("No pool yet")],
            [tr("Price expires"), m.price ? time(m.price.expiry) : tr("No price yet")],
            ...SETTINGS.map(([label, key, kind]): [string, string] => [tr(label),
              pending && pending[key] !== current[key] ? tr("{now} → {next} from {time}", { now: showSetting(current, key, kind), next: showSetting(pending, key, kind), time: time(pending.applyAfter) }) : showSetting(current, key, kind)]),
          ]} />
          <button type="button" className="l-btn a-edit" aria-expanded={edit} onClick={() => setEdit(!edit)}>{tr("Edit rules")}</button>
          {edit && <section className="a-col" aria-label={tr("Operator actions")}>
            <Segmented label={tr("Action")} value={act} onChange={setAct} options={(Object.keys(ACTIONS) as ActionKey[]).map((k) => ({ value: k, label: tr(ACTIONS[k]) }))} />
            <Flow key={act} success={() => ({
              title: tr("{ticker} {action}: done", { ticker: m.ticker, action: tr(ACTIONS[act]).toLowerCase() }),
              subtitle: tr("On-chain for {ticker}. The market is read again.", { ticker: m.ticker }),
              actions: [{ label: tr("Back to markets"), href: "/app/admin" }],
            })}>
              <Panel s={s} m={m} />
            </Flow>
          </section>}
      </div>
    </>
  );
}

export function Market({ slug }: { slug: string }) {
  return (
    <WithSnapshot>{(s) => {
      const m = s.markets.find((x) => slugOf(x.ticker) === slug);
      return m ? <Detail s={s} m={m} /> : <><Top back="/app/admin" title={tr("Market")} /><Empty title={tr("No {slug} market in this deployment", { slug })} /></>;
    }}</WithSnapshot>
  );
}
