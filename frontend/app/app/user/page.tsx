"use client";

import Link from "next/link";
import { useState } from "react";

import { Icon } from "../icons";

import type { MarketSnapshot } from "../../../lib/market";
import { AssetChip, AssetStack, Avatar, Chip, Hero, Amount, Notice, Pattern, Row } from "../ui";
import { capOf, date, Gate, heldOf, money, MovementRows, owing, owned, perUnit, useActivity, usePlan, type Owned } from "./shared";
import "./user.css";

/** Home: greeting, the folder card (your loan or what you can borrow · your assets), the assets and featured cards, movements. */
export default function Home() {
  return (
    <>
      <header className="l-top u-hello l-wide"><Avatar letter="U" /><span>Hello</span></header>
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const t = s.tokens.stable, me = s.wallet!;
  const debt = owing(s), first = debt[0];
  const total = debt.reduce((a, o) => a + o.line.debt, 0n);
  const cap = s.markets.reduce((a, m) => a + capOf(s, m).cap, 0n);
  const risky = owned(s).find((o) => o.line.state !== "healthy");
  const plan = usePlan(first);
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
      <div className="u-home">
        <div>
          <div className="u-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "home"} onClick={() => setTab("home")}>Home</button>
            <button type="button" role="tab" aria-selected={tab === "assets"} onClick={() => setTab("assets")}>Assets<span className="u-dots" aria-hidden="true"><i className="au" /><i className="ag" /><i className="sp" /></span></button>
          </div>
          {tab === "home" ? (
            <Hero label={<Link className="u-lnk" href={total > 0n ? "/app/user/loan" : "/app/user/borrow"}>{total > 0n ? "Your loan" : "You can borrow"} <Icon name="chevron" size={14} /></Link>} actions={[
              { label: "Borrow", icon: "borrow", href: "/app/user/borrow", primary: true },
              { label: "Pay", icon: "pay", href: debt.length ? "/app/user/pay" : "/app/user/loan" },
              { label: "Send", icon: "send", href: "/app/user/send" },
              { label: "Receive", icon: "receive", href: "/app/user/receive" },
            ]}>
              <Amount value={money(total > 0n ? total : cap, t)} currency={t.ticker} after />
              <div className="u-chips">
                {total > 0n
                  ? <Chip tone={first?.line.state === "liquidatable" ? "bad" : first?.line.state === "watch" ? "warn" : undefined} href="/app/user/loan"><Icon name="loan" size={14} />Loan at {ltv.toFixed(0)} % of collateral</Chip>
                  : <Chip><Icon name="loan" size={14} />No loans</Chip>}
                <Chip>Balance {t.ticker} {money(me.stable, t)}</Chip>
              </div>
              {plan?.rows[0] && <p className="l-hint">Next suggested payment {date(plan.rows[0].due)}</p>}
            </Hero>
          ) : (
            <Hero label="Your assets">
              <Amount value={money(assets, t)} currency="USD" />
              <div>{s.markets.map((m) => <Row key={m.ticker} chip={<AssetChip ticker={m.ticker} />} name={m.name} sub={`${money(heldOf(s, m), m.collateral)} ${m.ticker}`} value={m.price ? `USD ${money(worth(m), t)}` : "No price"} />)}</div>
            </Hero>
          )}
        </div>
        <div className="u-stack">
          <div className="u-two">
            <Link className="l-sheet u-tile" href="/app/user/assets"><AssetStack tickers={s.markets.map((m) => m.ticker)} /><span><small>Your assets</small><b>USD {money(assets, t)}</b></span></Link>
            <Link className="l-feat" href="/app/user/borrow"><Pattern /><b>{cap >= 100n * 10n ** BigInt(t.decimals) ? <>Borrow {money(cap, t)}<br />{t.ticker} more</> : <>Simulate<br />a loan</>}</b><span>Simulate</span></Link>
          </div>
          <section className="l-sheet u-movs" data-open={open}>
            <button type="button" className="u-movs-h" aria-expanded={open} onClick={() => setOpen(!open)}>
              <Icon name="activity" /><b>Movements</b><small>{!open && latest ? `${latest.title} · ${date(latest.time)}` : ""}</small><Icon name="chevron" size={18} />
            </button>
            <div className="u-movs-l"><MovementRows list={activity} t={t} /><Link className="u-more" href="/app/user/activity">See all</Link></div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** The banner for the first line in watch or past the liquidation line. */
function Risk({ o }: { o: Owned }) {
  const bad = o.line.state === "liquidatable";
  return (
    <Notice tone={bad ? "bad" : "warn"} title={bad ? `Part of your ${o.m.name} can be sold` : `Your ${o.m.name} line is in watch`}
      action={<Link className="l-btn sm" href="/app/user/loan">See what to do</Link>}>
      {bad ? "The price fell past the sell line. Pay part of the loan or add collateral now." : "The price fell. Add collateral or pay part of the loan and spending works again."}
    </Notice>
  );
}
