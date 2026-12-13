"use client";
// One market for the operator: price and status, the frozen explainer, line health, lines to watch, rules and the operator actions.

import { useState } from "react";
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
      <Mini icon={<AssetChip ticker={t.ticker} />} label="Lent" value={`${t.ticker} ${usd(p?.borrowed ?? 0n, t)}`} />
      <Mini icon="assets" label="Loans" value={m.lines.length} />
    </div>
  );
  return (
    <>
      <Top back="/app/admin" title={m.name} />
      <div className="a-col a-mk">
          <Hero>
            <div className="l-between a-wrap">
              <p className="l-label">Price</p>
              <StatusChip tone={fresh ? "ok" : "bad"}>{fresh ? "Price up to date" : m.price ? `No fresh price for ${since}` : "No price yet"}</StatusChip>
            </div>
            <Amount value={<Dec text={priceText(s, m)} />} currency="USD" />
            {!m.price && <p className="l-hint">No price published yet</p>}
          </Hero>
          {minis}
          {!fresh && (
            <Notice tone="bad" title="This market is paused">
              The operator publishes the {m.ticker} price, and the market accepts one for {Number(current.oracleMaxAgeMs) / 3_600_000} hours. No fresh price arrived in that time, so the contract stops new spending, taking collateral back and liquidations. Repaying, adding collateral and closing a line still work. It resumes on its own once a fresh price is published.
            </Notice>
          )}
          <Sheet>
            <p className="l-label">Health</p>
            <HealthBar {...health(m)} />
          </Sheet>
          <section className="a-col" aria-label="To watch">
            <div className="l-sech"><h2 className="l-h2">To watch</h2></div>
            {m.lines.length === 0 ? <Empty title="No open lines" /> : <>
              {watch.length === 0 && <p className="l-hint">No line near the threshold. The largest are below.</p>}
              <section className="l-sheet lst">
                {shown.map((l) => (
                  <Row key={l.id} name={owner(l.ownerKey)} sub={`Owes ${t.ticker} ${usd(l.debt, t)}`}
                    value={<Chip tone={TONE[l.state] === "ok" ? undefined : (TONE[l.state] as "warn" | "bad")}>{percent(l.ltvBps)}</Chip>} />
                ))}
              </section>
            </>}
          </section>
          <Tech label="Market rules" rows={[
            ["Lines", `${lines(m.lines.length)}, ${t.ticker} ${usd(p?.borrowed ?? 0n, t)}${p ? ` of ${usd(p.cash + p.borrowed, t)}` : ""}`],
            ["Pool use", p ? percent(p.utilizationBps) : "No pool yet"],
            ["Price expires", m.price ? time(m.price.expiry) : "No price yet"],
            ...SETTINGS.map(([label, key, kind]): [string, string] => [label,
              pending && pending[key] !== current[key] ? `${showSetting(current, key, kind)} → ${showSetting(pending, key, kind)} from ${time(pending.applyAfter)}` : showSetting(current, key, kind)]),
          ]} />
          <button type="button" className="l-btn a-edit" aria-expanded={edit} onClick={() => setEdit(!edit)}>Edit rules</button>
          {edit && <section className="a-col" aria-label="Operator actions">
            <Segmented label="Action" value={act} onChange={setAct} options={(Object.keys(ACTIONS) as ActionKey[]).map((k) => ({ value: k, label: ACTIONS[k] }))} />
            <Flow key={act} success={() => ({
              title: `${m.ticker} ${ACTIONS[act].toLowerCase()}: done`,
              subtitle: `On-chain for ${m.ticker}. The market is read again.`,
              actions: [{ label: "Back to markets", href: "/app/admin" }],
            })}>
              <Panel s={s} m={m} />
            </Flow>
          </section>}
      </div>
    </>
  );
}

/** A figure with its decimals dimmed, as "2,640" + ".00". */
function Dec({ text }: { text: string }) {
  const i = text.lastIndexOf(".");
  return i < 0 ? <>{text}</> : <>{text.slice(0, i)}<span className="a-dec">{text.slice(i)}</span></>;
}

export function Market({ slug }: { slug: string }) {
  return (
    <WithSnapshot>{(s) => {
      const m = s.markets.find((x) => slugOf(x.ticker) === slug);
      return m ? <Detail s={s} m={m} /> : <><Top back="/app/admin" title="Market" /><Empty title={`No ${slug} market in this deployment`} /></>;
    }}</WithSnapshot>
  );
}
