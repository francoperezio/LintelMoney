"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { CardRef } from "../../lib/actions";
import { short } from "../../lib/assets";
import { ago, borrowers, byRisk, marketFlag, scoped, slugOf, type LineState, type MarketColumn, type MarketSnapshot } from "../../lib/market";
import { Card, Panel, perToken, whole } from "./session";
import { DoneContext, MarketIx, percent, TxLink, useApp } from "./shell";

// Manage market: every market in one row (/app/admin), one market (/app/admin/<ticker>)
// and every borrower across markets (/app/admin/borrowers). Reading needs no wallet;
// each button opens the existing panel of its task below, for the market it sits on.

const TONE: Record<LineState, string> = { healthy: "ok", watch: "warn", liquidatable: "bad" };
const WORDS: Record<LineState, string> = { healthy: "Healthy", watch: "Near the threshold", liquidatable: "Past the threshold" };
type Open = (ref: CardRef, label: string) => void;

const lent = (m: MarketColumn) => m.pool && { borrowed: m.pool.borrowed, total: m.pool.cash + m.pool.borrowed, used: Number(m.pool.utilizationBps) / 100 };
const ltvs = (m: MarketColumn) => `LTV ${percent(m.settings.current.maxLtvBps)} / ${percent(m.settings.current.liquidationThresholdBps)}`;
const lines = (n: number) => `${n} line${n === 1 ? "" : "s"}`;
const owner = (key: string) => <b className="mono" title={key}>{short(key, 6, 4)}</b>;

/** The market's price as USDrf per whole token, or a dash. */
function PriceOf({ s, m }: { s: MarketSnapshot; m: MarketColumn }) {
  if (!m.price) return <span className="big">—</span>;
  return <span className="big">{whole(perToken(scoped(s, m), m.price.price), s.tokens.stable)}</span>;
}
const Dot = ({ fresh }: { fresh: boolean }) => <i className={`dot ${fresh ? "ok" : "bad"}`} aria-label={fresh ? "Fresh" : "Stale"} />;

function Switch({ on }: { on: "markets" | "borrowers" }) {
  return (
    <nav className="switch" aria-label="View">
      <Link href="/app/admin" aria-current={on === "markets" ? "page" : undefined}>Markets</Link>
      <Link href="/app/admin/borrowers" aria-current={on === "borrowers" ? "page" : undefined}>Borrowers</Link>
    </nav>
  );
}

function Markets({ s, open }: { s: MarketSnapshot; open: Open }) {
  const { block } = useApp();
  const op = block("operator");
  const next = s.markets.find((m) => !m.pool);
  const t = s.tokens.stable;
  return (
    <>
      <header className="title"><h1>Manage market</h1><Switch on="markets" /></header>
      <div className="markets">
        {s.markets.map((m) => {
          const flag = marketFlag(m), l = lent(m);
          return (
            <Link key={m.ix} href={`/app/admin/${slugOf(m.ticker)}`} className="card market">
              <span className="head"><span className="ticker">{m.ticker}</span><span className="hint">{m.name}</span></span>
              <span className="kv"><small>Price</small><span className="price"><PriceOf s={s} m={m} />{m.price && <><Dot fresh={m.price.fresh} /><small>{ago(s.asOf - m.price.created)}</small></>}</span></span>
              <span className="kv"><small>Lent</small><span className="big">{l ? <>{whole(l.borrowed, t)} <span className="hint">/ {whole(l.total, t)}</span></> : "—"}</span>
                <span className="meter" aria-hidden="true"><i style={{ width: `${l?.used ?? 0}%` }} /></span></span>
              <span className="foot mono"><span>{lines(m.lines.length)}</span><span>{m.pool ? percent(m.pool.rateBpsYear) : percent(m.settings.current.rateBpsYear)}</span><span>{ltvs(m)}</span></span>
              <span className={`flag ${flag.tone}`}>{flag.text}</span>
            </Link>
          );
        })}
      </div>
      <div className="actions">
        <button className="dashed" disabled={Boolean(op) || !next} onClick={() => next && open({ card: "create", market: next.ix }, `Open the ${next.ticker} market`)}>+ Open a market</button>
        <span className="hint">{op ? op.reason : !next ? "Every market in the deployment has its pool. A new one starts from the CLI (just market-deploy)." : `Next: ${next.ticker}`}</span>
      </div>
    </>
  );
}

function Detail({ s, m, open }: { s: MarketSnapshot; m: MarketColumn; open: Open }) {
  const { block } = useApp();
  const op = block("operator"), holder = block("holder"), wallet = block("wallet");
  const t = s.tokens.stable, p = m.pool, set = m.settings.current;
  const past = m.lines.filter((l) => l.state === "liquidatable").length, near = m.lines.filter((l) => l.state === "watch").length;
  const fee = p ? (p.reserve < p.cash ? p.reserve : p.cash) : 0n;
  const tick = (bps: bigint) => `${Math.min(100, Number(bps) / 100)}%`;
  const go = (card: CardRef["card"], label: string, id?: string) => open({ card, market: m.ix, ...(id && { id }) }, label);
  return (
    <>
      <Link href="/app/admin" className="back">← Markets</Link>
      <header className="market-head">
        <div><h1 className="huge">{m.ticker}</h1><span className="hint">{m.name}</span></div>
        <div className="side">
          <div className="quote">
            <span className="huge-price"><PriceOf s={s} m={m} /> <small className="hint">{t.ticker}</small></span>
            <span className="hint">{m.price ? <><Dot fresh={m.price.fresh} /> {m.price.fresh ? `published ${ago(s.asOf - m.price.created)} ago` : `stale, published ${ago(s.asOf - m.price.created)} ago`}</> : "No price yet"}</span>
          </div>
          <button className="primary" disabled={Boolean(op)} title={op?.reason} onClick={() => go("price", `Update the ${m.ticker} price`)}>Update price</button>
        </div>
      </header>
      {op && <p className="hint">{op.reason}: the price and the settings stay read only.</p>}
      <section className="band" aria-label="Pool">
        {[
          ["In the pool", p ? whole(p.cash, t) : "—", p ? `${t.ticker} ready to lend` : "No pool yet"],
          ["Lent", p ? whole(p.borrowed, t) : "—", p ? `${percent(p.utilizationBps)} of the pool` : ""],
          ["Lines", String(m.lines.length), `${past} past, ${near} near the threshold`],
          ["Deposit APY", p ? percent(p.supplyRateBps) : "—", "at today's use"],
        ].map(([label, value, caption]) => <div className="stat" key={label}><span>{label}</span><strong>{value}</strong>{caption && <small>{caption}</small>}</div>)}
      </section>
      <section className="borrowers" aria-label="Borrowers">
        <div className="legend spread"><span className="mono label">Borrowers · closest to the threshold first</span><span>| spending stops {percent(set.maxLtvBps)} &nbsp; | sold {percent(set.liquidationThresholdBps)}</span></div>
        {m.lines.length === 0 && <p className="hint">No open lines.</p>}
        {byRisk(m.lines).map((l) => (
          <div className="borrower" key={l.id}>
            <span className="who">{owner(l.ownerKey)}<small className="hint">{whole(l.collateralQty, m.collateral)} {m.ticker} locked</small></span>
            <span className="owes">{whole(l.debt, t)}</span>
            <span className="health">
              <span className="gauge" role="img" aria-label={`Debt against value ${percent(l.ltvBps)}`}>
                <i className={TONE[l.state]} style={{ width: tick(l.ltvBps) }} />
                <b className="stop" style={{ left: tick(set.maxLtvBps) }} /><b style={{ left: tick(set.liquidationThresholdBps) }} />
              </span>
              <span className={TONE[l.state]}>{percent(l.ltvBps)}</span>
            </span>
            <span className="act">{l.state === "liquidatable" && <button className="danger" disabled={Boolean(holder)} title={holder?.reason} onClick={() => go("risk", `Liquidate ${short(l.ownerKey, 6, 4)}`, l.id)}>Liquidate</button>}</span>
          </div>
        ))}
      </section>
      <section className="settings-bar" aria-label="Settings">
        <span className="facts-inline">
          <span>Rate <b>{percent(set.rateBpsYear)}</b></span><span>Fee <b>{percent(set.feeBps)}</b></span>
          <span>Stops <b>{percent(set.maxLtvBps)}</b></span><span>Sold <b>{percent(set.liquidationThresholdBps)}</b></span>
        </span>
        <span className="actions">
          <button disabled={!p || Boolean(wallet)} title={wallet?.reason ?? (p ? undefined : "No pool yet")} onClick={() => go("reserve", `Collect the ${m.ticker} fee`)}>Collect {whole(fee, t)} fee</button>
          <button disabled={Boolean(op)} title={op?.reason} onClick={() => go("settings", `Change the ${m.ticker} settings`)}>Change</button>
        </span>
      </section>
    </>
  );
}

function People({ s }: { s: MarketSnapshot }) {
  const t = s.tokens.stable, all = borrowers(s.markets);
  const owed = all.reduce((sum, b) => sum + b.owed, 0n);
  return (
    <>
      <header className="title"><h1>Manage market</h1><Switch on="borrowers" /></header>
      <section className="totals" aria-label="Totals">
        <div className="stat"><span>Owed across markets</span><strong>{whole(owed, t)}</strong></div>
        <div className="stat"><span>Borrowers</span><strong>{all.length}</strong></div>
        <div className="stat"><span>At risk</span><strong className="bad">{all.filter((b) => b.worst !== "healthy").length}</strong></div>
      </section>
      <section className="people" aria-label="Borrowers">
        <span className="mono label">Riskiest line first</span>
        {all.length === 0 && <p className="hint">No open lines in any market.</p>}
        {all.map((b) => (
          <Link key={b.owner} className="person" href={`/app/admin/${slugOf(b.lines[0]!.market.ticker)}`}>
            <span className="who"><i className={`dot ${TONE[b.worst]}`} aria-label={WORDS[b.worst]} />{owner(b.owner)}</span>
            <span className="chips">{b.lines.map(({ market, line }) => (
              <span className="chip" key={line.id}><b>{market.ticker}</b><span className="hint">{line.debt ? whole(line.debt, t) : "nothing owed"}</span><span className={TONE[line.state]}>{percent(line.ltvBps)}</span></span>
            ))}</span>
            <span className="total">{whole(b.owed, t)}</span>
          </Link>
        ))}
      </section>
    </>
  );
}

/** `sub`: a market's ticker in lower case, "borrowers", or none for every market. */
export function Manage({ sub }: { sub?: string }) {
  const { market } = useApp();
  const [opened, setOpened] = useState<{ ref: CardRef; label: string; n: number } | null>(null);
  const [done, setDone] = useState<{ label: string; hash: string } | null>(null);
  const n = useRef(0);
  const here = useRef<HTMLDivElement>(null);
  useEffect(() => { if (opened) here.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [opened]);

  if (market.status !== "live") return <div className="page wide"><Panel view="admin" /></div>;
  const s = market.snapshot;
  // `n` remounts the panel, so opening the same task again starts it fresh.
  const open: Open = (ref, label) => { setDone(null); setOpened({ ref, label, n: ++n.current }); };
  const m = sub && sub !== "borrowers" ? s.markets.find((x) => slugOf(x.ticker) === sub) : undefined;
  let screen: ReactNode;
  if (!sub) screen = <Markets s={s} open={open} />;
  else if (sub === "borrowers") screen = <People s={s} />;
  else screen = m ? <Detail s={s} m={m} open={open} /> : <><Link href="/app/admin" className="back">← Markets</Link><p className="hint">No {sub} market in this deployment.</p></>;

  return (
    <DoneContext.Provider value={(label, hash) => setDone({ label, hash })}>
      <div className="page wide manage">
        {screen}
        {opened && (
          <div ref={here} className="opened">
            <button className="quiet close" onClick={() => { setOpened(null); setDone(null); }} aria-label={`Close ${opened.label}`}>Close</button>
            <MarketIx.Provider value={opened.ref.market ?? 0}>
              <Card key={opened.n} item={opened.ref} open={open} />
            </MarketIx.Provider>
            {done && <p className="card note done"><strong>{done.label}: done.</strong> It is on-chain (<TxLink hash={done.hash} />) and the market is read again.</p>}
          </div>
        )}
      </div>
    </DoneContext.Provider>
  );
}
