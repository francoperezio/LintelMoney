"use client";

import Link from "next/link";

import type { Movement } from "../../../../lib/activity";
import { dateLocale, t as tr } from "../../../../lib/i18n";
import type { MarketSnapshot } from "../../../../lib/market";
import { Icon } from "../../icons";
import { Mini, Sheet, Top } from "../../ui";
import { date, Gate, money, movAmount, MovementRows, movIcon, RECEIPT, useActivity } from "../shared";
import "../user.css";

/** Activity: what came in and went out over the latest transactions, then each one by day, opening its receipt. */
export default function Activity() {
  return (
    <>
      <Top title={tr("Activity")} />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const t = s.tokens.stable, list = useActivity(s, 30);
  if (!Array.isArray(list) || !list.length) return <Sheet className="l-wide"><MovementRows list={list} t={t} empty={tr("No movements yet. Borrow or receive dollars to start.")} /></Sheet>;
  const inn = list.reduce((a, x) => (x.net > 0n ? a + x.net : a), 0n), out = list.reduce((a, x) => (x.net < 0n ? a - x.net : a), 0n);
  const days: [string, Movement[]][] = [];
  for (const x of list) { const d = date(x.time), g = days.find((y) => y[0] === d); if (g) g[1].push(x); else days.push([d, [x]]); }
  return (
    <div className="l-wide u-px u-activity">
      <div className="l-two l-only-m">
        <Mini icon="add" label={tr("You received")} value={`${t.ticker} ${money(inn, t)}`} />
        <Mini icon="pay" label={tr("You paid")} value={`${t.ticker} ${money(out, t)}`} />
      </div>
      <div className="l-only-m u-px">
        {days.map(([d, xs]) => (
          <div key={d} className="u-px">
            <p className="l-day">{d}</p>
            <section className="l-sheet lst"><MovementRows list={xs} t={t} time /></section>
          </div>
        ))}
      </div>
      <section className="l-sheet tbl l-only-d">
        <table className="l-table">
          <thead><tr><th>{tr("Date")}</th><th>{tr("Transaction")}</th><th className="r">{tr("Amount")}</th></tr></thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.hash}>
                <td className="u-mut">{date(x.time)}, {new Date(x.time).toLocaleTimeString(dateLocale(), { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC</td>
                <td><Link className="u-mov" href={RECEIPT(x.hash)}><span className="l-ficha"><Icon name={movIcon(x)} size={16} /></span>{x.title}</Link></td>
                <td className="r u-b6">{movAmount(x, t)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
