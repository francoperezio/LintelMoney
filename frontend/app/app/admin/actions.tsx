"use client";
// Operator actions on one market: publish the price, liquidate, propose/apply settings, sync and collect the reserve.
// Moved from session.tsx's price, risk, settings and reserve cards; the builders are the same.

import { settingsUsable } from "../../../lib/quote";
import { useState } from "react";
import { dateLocale, t as tr } from "../../../lib/i18n";
import { scoped, type MarketColumn, type MarketSettings, type MarketSnapshot } from "../../../lib/market";
import { amount, percent, Sign } from "../shell";
import { ListRows, Sheet } from "../ui";
import { owner } from "./shared";

export const SETTINGS: [string, keyof MarketSettings, "pct" | "ms"][] = [
  ["Borrow rate a year", "rateBpsYear", "pct"],
  ["Protocol fee, of interest", "feeBps", "pct"],
  ["Borrow limit (max LTV)", "maxLtvBps", "pct"],
  ["Liquidation threshold", "liquidationThresholdBps", "pct"],
  ["Buyback discount", "liquidationBonusBps", "pct"],
  ["Lintel fee on a buyback", "liquidationFeeBps", "pct"],
  ["Grace after the due date", "graceMs", "ms"],
  ["Oldest price accepted", "oracleMaxAgeMs", "ms"],
];
export const showSetting = (s: MarketSettings, key: keyof MarketSettings, kind: "pct" | "ms") => (kind === "pct" ? percent(s[key] as bigint) : `${Number(s[key]) / 3_600_000} h`);
export const time = (ms: number) => new Date(ms).toLocaleString(dateLocale(), { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";

function Field({ label, value, set }: { label: string; value: string; set: (v: string) => void }) {
  return <label className="a-field"><span className="l-label">{label}</span><input className="l-input" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} /></label>;
}

export function PublishPrice({ s, m }: { s: MarketSnapshot; m: MarketColumn }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const set = scoped(s, m).settings.current;
  const usd = Number(text.replace(/,/g, ""));
  const ok = text.trim() !== "" && Number.isFinite(usd) && usd > 0;
  async function coingecko() {
    if (!m.source) return;
    setNote(tr("Asking CoinGecko…"));
    try { const { setup } = await import("stocky-off-chain"); setText(String(await setup.fetchUsd(m.source))); setNote(null); }
    catch (e) { setNote(tr("CoinGecko did not answer: {error}", { error: (e as Error).message })); }
  }
  const [from, fromEnd] = tr(", from CoinGecko's {id} price").split("{id}");
  return (
    <Sheet title={tr("Publish the {ticker} price", { ticker: m.ticker })}>
      <p className="l-hint">{tr("A mock feed in Charli3's datum format")}{m.source ? <>{from}<span className="l-mono">{m.source}</span>{fromEnd}</> : ""}{tr(". The market accepts a price for {n} hours.", { n: Number(set.oracleMaxAgeMs) / 3_600_000 })}</p>
      <Field label={tr("USD per {ticker}", { ticker: m.ticker })} value={text} set={setText} />
      {m.source && <button type="button" className="l-btn sm alt" onClick={() => void coingecko()}>{tr("Use CoinGecko's price")}</button>}
      {note && <p className="l-hint" role="status">{note}</p>}
      <Sign need="operator" label={tr("Publish the price")} market={m.ix} problem={ok ? null : tr("Type a price in USD")}
        build={async (st, setup) => st.build("oracle-publish", await setup.publishPriceParts(st, setup.priceFrom(usd, set.oracleScale)))} />
    </Sheet>
  );
}

export function Liquidate({ s, m }: { s: MarketSnapshot; m: MarketColumn }) {
  const set = scoped(s, m).settings.current, t = s.tokens.stable;
  const risky = m.lines.filter((l) => l.state === "liquidatable");
  if (risky.length === 0) return <Sheet title={tr("Buybacks")}><p className="l-hint">{tr(m.price?.fresh ? "No line is past the liquidation threshold or in default." : "No line is past the liquidation threshold or in default, and the price is stale.")}</p></Sheet>;
  return (
    <Sheet title={tr("Buybacks")}>
      <p className="l-hint">{tr("Only the issuer buys back, from its own view. It pays the debt and Lintel's {fee} fee, and takes {ticker} worth the debt plus its {bonus} buyback discount and the fee; the rest stays with the owner.", { fee: percent(set.liquidationFeeBps), ticker: m.ticker, bonus: percent(set.liquidationBonusBps) })}</p>
      {risky.map((l) => (
        <div className="a-sub" key={l.id}>
          <ListRows rows={[
            [tr("Owner"), owner(l.ownerKey)],
            [tr("Why"), l.defaulted ? tr("Past due") : tr("Past the liquidation line")],
            [tr("To the pool"), amount(l.liquidation.toPool, t)],
            [tr("Lintel fee"), amount(l.liquidation.fee, t)],
            l.liquidation.shortfall > 0n && [tr("Shortfall"), amount(l.liquidation.shortfall, t)],
            [tr("The issuer takes"), amount(l.liquidation.taken, m.collateral)],
            [tr("The owner keeps"), amount(l.liquidation.kept, m.collateral)],
          ]} />
        </div>
      ))}
    </Sheet>
  );
}

export function Settings({ s, m }: { s: MarketSnapshot; m: MarketColumn }) {
  const { current, pending } = m.settings;
  const [form, setForm] = useState<Record<string, string>>({});
  const base = pending ?? current;
  const next = { ...base } as MarketSettings;
  let numbers = true;
  for (const [, key, kind] of SETTINGS) {
    const v = (form[key] ?? "").trim().replace(",", ".");
    if (!v) continue;
    if (!Number.isFinite(Number(v))) { numbers = false; continue; }
    (next as Record<string, unknown>)[key] = BigInt(Math.round(Number(v) * (kind === "pct" ? 100 : 3_600_000)));
  }
  // The validator's usability rule (spec/lending.md, Settings); the builder would fail otherwise.
  const usable = settingsUsable(next);
  const changed = SETTINGS.some(([, key]) => next[key] !== base[key]);
  const ready = pending ? s.asOf > pending.applyAfter + 65_000 : false;
  return (
    <Sheet title={tr("Rules")}>
      <p className="l-hint">{tr("Blank fields keep their value. A change waits the delay before it can be applied.")}</p>
      <div className="a-fields">{SETTINGS.map(([label, key, kind]) => <Field key={key} label={tr("{label} ({unit}), now {value}", { label: tr(label), unit: kind === "pct" ? "%" : tr("hours"), value: showSetting(base, key, kind) })} value={form[key] ?? ""} set={(v) => setForm((f) => ({ ...f, [key]: v }))} />)}</div>
      <Sign need="operator" label={tr("Propose the rules")} market={m.ix}
        problem={!numbers ? tr("Use numbers only") : !usable ? tr("The validator would not accept these values") : !changed ? tr("Change at least one field") : null}
        build={async (st, setup) => st.build("market-propose", await setup.proposeMarketParts(st, next))} />
      {pending && <div className="a-sub">
        <p className="l-hint">{tr("The pending change can be applied from {time}. Then sync the pool so it takes the new rate.", { time: time(pending.applyAfter) })}</p>
        <Sign need="operator" label={tr("Apply the rules")} market={m.ix} problem={ready ? null : tr("The delay has not passed")} build={async (st, setup) => st.build("market-apply", await setup.applyMarketParts(st))} />
      </div>}
    </Sheet>
  );
}

export function Reserve({ s, m }: { s: MarketSnapshot; m: MarketColumn }) {
  const p = m.pool, set = m.settings.current, t = s.tokens.stable;
  if (!p) return <Sheet title={tr("Reserve")}><p className="l-hint">{tr("No pool yet.")}</p></Sheet>;
  const behind = p.rateBpsYear !== set.rateBpsYear || p.feeBps !== set.feeBps;
  const take = p.reserve < p.cash ? p.reserve : p.cash;
  return (
    <Sheet title={tr("Reserve")}>
      <ListRows rows={[
        [tr("Pool rate"), behind ? tr("{rate}, rules say {rules}", { rate: percent(p.rateBpsYear), rules: percent(set.rateBpsYear) }) : percent(p.rateBpsYear)],
        [tr("Fee reserve"), amount(p.reserve, t)],
      ]} />
      <Sign label={tr("Sync the pool")} market={m.ix} problem={behind ? null : tr("The pool already runs the rules' rate")} build={(st) => st.sync()} />
      <Sign label={tr("Collect {amount}", { amount: amount(take, t) })} market={m.ix} problem={take > 0n ? null : tr("Nothing to collect yet")} build={(st) => st.collect()} />
    </Sheet>
  );
}
