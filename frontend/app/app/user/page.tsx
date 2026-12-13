"use client";

import Link from "next/link";

import type { MarketSnapshot } from "../../../lib/market";
import { AssetChip, Avatar, Hero, Amount, Notice, Row, Sheet, StatusChip, Top } from "../ui";
import { capOf, date, Gate, heldOf, money, MovementRows, owing, owned, perUnit, useActivity, usePlan, type Owned } from "./shared";
import "./user.css";

/** Home: balance, what can be borrowed, what is owed, assets and the latest movements. */
export default function Home() {
  return (
    <>
      <Top eyebrow="Hello" title="Your wallet" avatar={<Avatar letter="U" />} />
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
  return (
    <div className="l-wide u-stack">
      {risky && <Risk o={risky} />}
      <div className="u-home">
        <Hero label={`Your ${t.ticker} balance`} actions={[
          { label: "Send", icon: "send", href: "/app/user/send" },
          { label: "Receive", icon: "receive", href: "/app/user/receive" },
          { label: "Borrow", icon: "borrow", href: "/app/user/borrow", primary: true },
          { label: "Pay", icon: "pay", href: debt.length ? "/app/user/pay" : "/app/user/loan" },
        ]}>
          <Amount value={money(me.stable, t)} currency={t.ticker} size={44} />
          <p className="u-onhero">You can borrow up to {t.ticker} {money(cap, t)} with your assets, without selling them.</p>
          {total > 0n && <Link className="u-onhero u-owe" href="/app/user/loan">You owe {t.ticker} {money(total, t)}{plan?.rows[0] && <> · next suggested payment {date(plan.rows[0].due)}</>}</Link>}
        </Hero>
        <Sheet title={total > 0n ? "Your loans" : "Borrow without selling"} className="u-summary">
          {total > 0n ? <>
            <p className="l-p">You owe <b>{t.ticker} {money(total, t)}</b>{plan && <>, about {t.ticker} {plan.payment.toFixed(2)} a month on the suggested plan</>}.</p>
            <div className="u-chips">{debt.map((o) => <StatusChip key={o.line.id} tone={o.line.state === "healthy" ? "ok" : o.line.state === "watch" ? "warn" : "bad"}>{o.m.name} line</StatusChip>)}</div>
            <div className="l-btns"><Link className="l-btn" href="/app/user/pay">Pay</Link><Link className="l-btn alt" href="/app/user/loan">See loan</Link></div>
          </> : <>
            <p className="l-p">Lock an asset you hold and get dollars now. Up to <b>{t.ticker} {money(cap, t)}</b> today.</p>
            <Link className="l-btn" href="/app/user/borrow">Simulate a loan</Link>
          </>}
        </Sheet>
      </div>
      <div className="u-home">
        <Sheet title={<span className="u-h">Your assets <Link className="u-more" href="/app/user/assets">See all</Link></span>}>
          {s.markets.map((m) => {
            const held = heldOf(s, m);
            return <Row key={m.ticker} chip={<AssetChip ticker={m.ticker} />} name={m.name} sub={`${money(held, m.collateral)} ${m.ticker}`}
              value={m.price ? `USD ${money((held * perUnit(m)) / 10n ** BigInt(m.collateral.decimals), t)}` : "No price"} />;
          })}
        </Sheet>
        <Sheet title={<span className="u-h">Movements <Link className="u-more" href="/app/user/activity">See all</Link></span>}>
          <MovementRows list={activity} t={t} />
        </Sheet>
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
