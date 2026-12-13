"use client";

import Link from "next/link";
import { useState } from "react";

import { Icon } from "../icons";

import { formatShort } from "../../../lib/assets";
import { t as tr } from "../../../lib/i18n";
import type { MarketSnapshot } from "../../../lib/market";
import { AssetChip, AssetStack, Avatar, Chip, Hero, Amount, Notice, Pattern, Row } from "../ui";
import { capOf, date, fmt, Gate, heldOf, money, movAmount, MovementRows, num, owing, owned, perUnit, useActivity, type Owned } from "./shared";
import "./user.css";

/** Home: greeting, the folder card (your loan or what you can borrow · your assets), the assets and featured cards, movements. */
export default function Home() {
  return (
    <>
      <header className="l-top u-hello l-wide l-only-m"><Avatar letter="U" /><span>{tr("Hello")}</span></header>
      <header className="l-top l-wide l-only-d"><div><p className="l-label">{tr("Home")}</p><h1 className="l-h1">{tr("Hello")}</h1></div></header>
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const t = s.tokens.stable;
  const debt = owing(s), first = debt[0];
  const total = debt.reduce((a, o) => a + o.line.debt, 0n);
  const cap = s.markets.reduce((a, m) => a + capOf(s, m).cap, 0n);
  const risky = owned(s).find((o) => o.line.state !== "healthy");
  const activity = useActivity(s, 4);
  const [tab, setTab] = useState<"home" | "assets">("home");
  const [open, setOpen] = useState(false);
  const worth = (m: MarketSnapshot["markets"][number]) => m.price ? (heldOf(s, m) * perUnit(m)) / 10n ** BigInt(m.collateral.decimals) : 0n;
  const assets = s.markets.reduce((a, m) => a + worth(m), 0n);
  const ltv = first ? Number(first.line.ltvBps) / 100 : 0;
  const latest = Array.isArray(activity) ? activity[0] : undefined;
  return (
    <div className="l-wide u-stack">
      {risky && <Risk o={risky} />}
      <div className="l-dg2 u-home">
        <div>
          <div className="u-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "home"} onClick={() => setTab("home")}>{tr("Home")}</button>
            <button type="button" role="tab" aria-selected={tab === "assets"} onClick={() => setTab("assets")}>{tr("Assets")}<span className="u-dots" aria-hidden="true"><i className="au" /><i className="ag" /><i className="sp" /></span></button>
          </div>
          {tab === "home" ? (
            <Hero label={<Link className="u-lnk" href={total > 0n ? "/app/user/loan" : "/app/user/borrow"}>{total > 0n ? tr("Your loan") : tr("You can borrow")} <Icon name="chevron" size={14} /></Link>} actions={[
              { label: tr("Borrow"), icon: "borrow", href: "/app/user/borrow", primary: true },
              { label: tr("Repay"), icon: "repay", href: debt.length ? "/app/user/pay" : "/app/user/loan" },
              { label: tr("Collateral"), icon: "loan", href: COLLATERAL },
              { label: "Send", icon: "send", href: "/app/user/send" },
            ]}>
              <Amount value={fmt(num(total > 0n ? total : cap, t))} currency={t.ticker} after />
              <div>
                {total > 0n
                  ? <Chip tone={first?.line.state === "liquidatable" ? "bad" : first?.line.state === "watch" ? "warn" : undefined} href={COLLATERAL}><Icon name="loan" size={14} />{tr("Collateral at {n} %", { n: ltv.toFixed(0) })}<span className="ch"><Icon name="chevron" size={14} /></span></Chip>
                  : <Chip><Icon name="loan" size={14} />{tr("No loans")}</Chip>}
              </div>
            </Hero>
          ) : (
            <Hero label={tr("Your assets")}>
              <Amount value={money(assets, t)} currency="USD" />
              <div>{s.markets.map((m) => <Row key={m.ticker} chip={<AssetChip ticker={m.ticker} />} name={m.name} sub={`${money(heldOf(s, m), m.collateral)} ${m.ticker}`} value={m.price ? `USD ${money(worth(m), t)}` : tr("No price")} />)}</div>
            </Hero>
          )}
        </div>
        <div className="u-side">
          <div className="u-two">
            <Link className="l-sheet u-tile" href="/app/user/assets"><AssetStack tickers={s.markets.map((m) => m.ticker)} /><span><small>{tr("Your assets")}</small><b>USD {formatShort(assets, t.decimals, 0)}</b></span></Link>
            <Link className="l-feat" href="/app/user/borrow"><Pattern /><b>{cap >= 100n * 10n ** BigInt(t.decimals) ? <>{tr("Borrow {amount}", { amount: money(cap, t) })}<br />{tr("{ticker} more", { ticker: t.ticker })}</> : <>{tr("Simulate")}<br />{tr("a loan")}</>}</b><span>{tr("Simulate")}</span></Link>
          </div>
          <section className="l-sheet u-movs l-only-m" data-open={open}>
            <button type="button" className="u-movs-h" aria-expanded={open} onClick={() => setOpen(!open)}>
              <Icon name="activity" /><b>{tr("Activity")}</b><small>{!open && latest ? `${date(latest.time)} ${movAmount(latest, t)}` : ""}</small><Icon name="chevron" size={18} />
            </button>
            <div className="u-movs-l"><MovementRows list={activity} t={t} /><Link className="u-more" href="/app/user/activity">{tr("See all")}</Link></div>
          </section>
          <section className="l-sheet lst u-movd l-only-d">
            <div className="l-sech"><h2 className="l-h2">{tr("Activity")}</h2><Link className="u-more" href="/app/user/activity">{tr("See all")}</Link></div>
            <div><MovementRows list={Array.isArray(activity) ? activity.slice(0, 3) : activity} t={t} /></div>
          </section>
        </div>
      </div>
    </div>
  );
}

const COLLATERAL = "/app/user/loan?view=collateral";

/** The banner for the first line in watch or past the liquidation line. */
function Risk({ o }: { o: Owned }) {
  const bad = o.line.state === "liquidatable";
  return (
    <Notice tone={bad ? "bad" : "warn"} title={bad ? tr("Part of your {name} can be sold", { name: o.m.name }) : tr("Your {name} line is in watch", { name: o.m.name })}
      action={<Link className="l-btn sm" href="/app/user/loan">{tr("See what to do")}</Link>}>
      {bad ? tr("The price fell past the sell line. Pay part of the loan or add collateral now.") : tr("The price fell. Add collateral or pay part of the loan and spending works again.")}
    </Notice>
  );
}
