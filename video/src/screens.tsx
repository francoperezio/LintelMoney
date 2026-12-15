// The phone screens of the walkthrough, on mock values: the markup of frontend/app/app/user/* rebuilt with the app's own
// primitives (frontend/app/app/ui) and CSS, each one a pure function of the scene's frame. No chain, no wallet.

import type { CSSProperties, ReactNode } from "react";
import { Easing, interpolate } from "remotion";

import { Icon } from "../../frontend/app/app/icons";
import { Amount, AssetChip, AssetStack, Avatar, BarPicker, BigAmount, Chip, Chips, Gauge, GaugeLegend, Hero, Keypad, Knob, Mini, OptionCard, Pattern, Progress, Row, Sheet, SigningSheet, Split, StepTitle, Success, Tech, Top, assetColor, keypadApply } from "../../frontend/app/app/ui";
import { schedule, TERMS } from "../../frontend/lib/installments";

export type Tap = { at: number; sel: string; text?: string };
export type Pose = { x: number; y: number; s: number; ry: number; rz: number };
export type Scene = {
  dur: number; chapter: number; kicker: string; title: string; note: string; pose: Pose;
  /** A sub-screen has no bottom bar. `back` slides in from the left. */
  sub?: boolean; back?: boolean;
  taps: Tap[]; scroll?: (f: number) => number;
  screen: (f: number) => ReactNode; overlay?: (f: number) => ReactNode;
};

export const ease = (f: number, a: number, b: number) => interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
const roll = (f: number, at: number, from: number, to: number, dur = 14) => from + (to - from) * ease(f, at, at + dur);
/** A tap takes effect three frames after the finger lands. */
const hit = (f: number, at: number) => f >= at + 3;
const noop = () => {};

// ---- Mock values (the market's demo settings: 8% a year, borrow at 50%, warning 70%, liquidation 80%) ----
const T = "USDrf", RATE = 800, TARGET = 0.5, WARN = 0.7, SELL = 0.8;
const NOW = new Date(Date.UTC(2026, 11, 13));
const ASSETS = [
  { ticker: "lXAU", name: "Gold", held: 4.5, price: 4120 },
  { ticker: "lXAG", name: "Silver", held: 120, price: 51.5 },
  { ticker: "lBRKB", name: "Berkshire Hathaway B", held: 6, price: 498 },
];
const GOLD = ASSETS[0]!;
const worth = (a: (typeof ASSETS)[number]) => a.held * a.price, cap = (a: (typeof ASSETS)[number]) => worth(a) * TARGET;
const TOTAL = ASSETS.reduce((n, a) => n + worth(a), 0), CAP = ASSETS.reduce((n, a) => n + cap(a), 0);
const LOAN = 2500, SENT = 250, LOCKED = LOAN / (GOLD.price * TARGET), MONTHS = 12;
const PLAN = schedule(LOAN, RATE, MONTHS, NOW), PLAN2 = schedule(LOAN + SENT, RATE, MONTHS, NOW);
const TO = "addr_test1qr8m2k4x9v7c5lintel0demo3address9rosa7k2m9x4v8c6b5n3a2s1d0f9g8h7j6k5l4p3q2wz";
const HASH = "7c1e4b9a0d2f5e8b3a6c9d0e1f2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c";

const fmt = (n: number) => n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = (n: number) => Math.round(n).toLocaleString("en");
const qty = (n: number, places = 4) => (Math.floor(n * 10 ** places) / 10 ** places).toLocaleString("en", { maximumFractionDigits: places });
const date = (d: Date | number) => new Date(d).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const short = (v: string, head = 10, tail = 6) => `${v.slice(0, head)}…${v.slice(-tail)}`;
const TODAY = date(NOW);

type Mov = { icon: string; title: string; value: string; day?: string };
const MOVS: Mov[] = [{ icon: "receive", title: "Received tokens", value: "", day: date(Date.UTC(2026, 11, 12)) }];
const BORROWED: Mov[] = [{ icon: "receive", title: "Received from a line", value: `+${fmt(LOAN)}` }, { icon: "loan", title: "Opened a line", value: "" }, ...MOVS];
const AFTER_SEND: Mov[] = [{ icon: "send", title: "Sent", value: `−${fmt(SENT)}` }, ...BORROWED];

/** Home (frontend/app/app/user/page.tsx), phone layout. */
function Home({ tab = "home", loan, shown, ratio = 0, free, more, movs, open = false }: { tab?: "home" | "assets"; loan: boolean; shown: number; ratio?: number; free: typeof ASSETS; more: number; movs: Mov[]; open?: boolean }) {
  const assets = free.reduce((n, a) => n + worth(a), 0), latest = movs[0]!;
  return (
    <>
      <header className="l-top u-hello l-wide"><Avatar letter="U" /><span>Hello</span></header>
      <div className="l-wide u-stack">
        <div className="l-dg2 u-home">
          <div>
            <div className="u-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "home"}>Home</button>
              <button type="button" role="tab" aria-selected={tab === "assets"}>Assets<span className="u-dots" aria-hidden="true"><i className="au" /><i className="ag" /><i className="sp" /></span></button>
            </div>
            {tab === "home" ? (
              <Hero label={<a className="u-lnk">{loan ? "Your loan" : "You can borrow"} <Icon name="chevron" size={14} /></a>} actions={[
                { label: "Borrow", icon: "borrow", href: "#", primary: true }, { label: "Repay", icon: "repay", href: "#" },
                { label: "Collateral", icon: "loan", href: "#" }, { label: "Send", icon: "send", href: "#" },
              ]}>
                <Amount value={fmt(shown)} currency={T} after />
                <div>{loan
                  ? <Chip><Icon name="loan" size={14} />Collateral at {Math.round(ratio * 100)} %<span className="ch"><Icon name="chevron" size={14} /></span></Chip>
                  : <Chip><Icon name="loan" size={14} />No loans</Chip>}</div>
              </Hero>
            ) : (
              <Hero label="Your assets">
                <Amount value={fmt(shown)} currency="USD" />
                <div>{free.map((a) => <Row key={a.ticker} chip={<AssetChip ticker={a.ticker} />} name={a.name} sub={`${qty(a.held, 2)} ${a.ticker}`} value={`USD ${whole(worth(a))}`} />)}</div>
              </Hero>
            )}
          </div>
          <div className="u-side">
            <div className="u-two">
              <a className="l-sheet u-tile"><AssetStack tickers={ASSETS.map((a) => a.ticker)} /><span><small>Your assets</small><b>USD {whole(assets)}</b></span></a>
              <a className="l-feat"><Pattern /><b>Borrow {whole(more)}<br />{T} more</b><span>Simulate</span></a>
            </div>
            <section className="l-sheet u-movs" data-open={open}>
              <button type="button" className="u-movs-h" aria-expanded={open}><Icon name="activity" /><b>Activity</b><small>{open ? "" : `${latest.day ?? TODAY} ${latest.value}`}</small><Icon name="chevron" size={18} /></button>
              <div className="u-movs-l">
                {movs.slice(0, 4).map((x, i) => <Row key={i} chip={<span className="l-ficha"><Icon name={x.icon} size={18} /></span>} name={x.title} sub={x.day ?? TODAY} value={x.value} href="#" />)}
                <a className="u-more">See all</a>
              </div>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}

const BorrowTop = () => <header className="l-top sub"><button type="button" className="l-back u-b-back"><Icon name="back" /></button><div><h1 className="l-h1">Borrow</h1></div></header>;

/** The pinned action of a signing screen: the button, and "Signing" under it while the sheet is up. */
function SignRow({ label, summary, busy, problem, step }: { label: string; summary?: string; busy?: boolean; problem?: string | null; step?: number }) {
  return (
    <>
      {step && <p className="l-label">Step {step} of 2</p>}
      <div className="l-signrow">
        {summary && <p className="l-p">{summary}</p>}
        <button type="button" className="l-btn" disabled={Boolean(problem) || busy}>{label}</button>
        {problem ? <p className="l-hint">{problem}</p> : busy ? <p className="l-hint">Signing<span className="l-dots" aria-hidden="true"><i /><i /><i /></span></p> : null}
      </div>
    </>
  );
}

/** The signing sheet between `from` and `to`: Flow.tsx reads the three variables (scrim, sheet, spinner) from the layer. */
const signing = (f: number, from: number, to: number) => (f < from || f >= to ? null : (
  <div style={{ "--scrim": ease(f, from, from + 6) * (1 - ease(f, to - 5, to)), "--sheet": `${(1 - ease(f, from, from + 9)) * 120}px`, "--spin": `${f * 16}deg` } as CSSProperties}><SigningSheet /></div>
));

// ---- The scenes ----

const HOME: Scene = (() => {
  const assets = 45, home = 96, borrow = 128;
  return {
    dur: 148, chapter: 0, kicker: "Your wallet", title: "Your savings, *tokenized*.", note: "Gold, silver and shares, held in your own wallet.",
    pose: { x: 0, y: 0, s: 1.1, ry: -7, rz: 1 },
    taps: [{ at: assets, sel: ".u-tabs button", text: "Assets" }, { at: home, sel: ".u-tabs button", text: "Home" }, { at: borrow, sel: ".l-tile", text: "Borrow" }],
    screen: (f) => {
      const tab = hit(f, assets) && !hit(f, home) ? "assets" : "home";
      return <Home tab={tab} loan={false} shown={tab === "assets" ? roll(f, assets + 3, 0, TOTAL) : roll(f, hit(f, home) ? home + 3 : 6, 0, CAP, 18)} free={ASSETS} more={CAP} movs={MOVS} />;
    },
  };
})();

const STEP1: Scene = (() => {
  const silver = 30, gold = 58, go = 88;
  return {
    dur: 106, chapter: 1, sub: true, kicker: "Borrow · 1 of 4", title: "Pick what backs *your loan*.", note: "One asset per line. Up to half of its value.",
    pose: { x: -20, y: 0, s: 1.1, ry: 5, rz: -0.6 },
    taps: [{ at: silver, sel: ".l-row", text: "SilverUSD 6,180 · up to 50%" }, { at: gold, sel: ".l-row", text: "GoldUSD 18,540 · up to 50%" }, { at: go, sel: ".l-pie .l-btn" }],
    screen: (f) => {
      const pick = hit(f, silver) && !hit(f, gold) ? "lXAG" : "lXAU";
      const shown = hit(f, gold) ? roll(f, gold + 3, cap(ASSETS[1]!), cap(GOLD)) : hit(f, silver) ? roll(f, silver + 3, cap(GOLD), cap(ASSETS[1]!)) : roll(f, 4, 0, cap(GOLD), 16);
      return (
        <>
          <Top back="#" title="Borrow" />
          <StepTitle step={1}>What do you pledge as collateral?</StepTitle>
          <Hero label="You can borrow up to">
            <Amount value={whole(shown)} currency={T} after />
            <Split label="What each asset would let you borrow" parts={ASSETS.map((a) => ({ label: a.name.split(" ")[0]!, value: cap(a), color: assetColor(a.ticker) }))} />
          </Hero>
          <div className="l-sheet lst" role="group">
            {ASSETS.map((a) => (
              <button key={a.ticker} type="button" className="l-row" role="switch" aria-checked={a.ticker === pick}>
                <AssetChip ticker={a.ticker} /><span><b>{a.name}</b><small>USD {whole(worth(a))} · up to 50%</small></span><Knob />
              </button>
            ))}
          </div>
          <div className="l-pie"><button type="button" className="l-btn">Continue</button></div>
        </>
      );
    },
  };
})();

const STEP2: Scene = (() => {
  const max = cap(GOLD), keys: [number, string][] = [[22, "del"], [27, "del"], [32, "del"], [37, "del"], [47, "2"], [54, "5"], [61, "0"], [68, "0"]], go = 98;
  return {
    dur: 116, chapter: 1, sub: true, kicker: "Borrow · 2 of 4", title: "Type *how much*.", note: "Any amount within your limit.",
    pose: { x: 0, y: -170, s: 1.34, ry: -3, rz: 0 },
    taps: [...keys.map(([at, k]) => ({ at, sel: `.l-kp button[aria-label="${k === "del" ? "Delete" : k}"]` })), { at: go, sel: ".l-pie .l-btn" }],
    screen: (f) => {
      const shown = keys.reduce((text, [at, k]) => (hit(f, at) ? keypadApply(text, k, 0) : text), String(max / 2));
      const n = Number(shown || 0), low = n < 1;
      return (
        <>
          <BorrowTop />
          <StepTitle step={2}>How much do you need?</StepTitle>
          <div className="u-b-amount">
            <BigAmount text={shown} currency={T} error={low && shown !== ""} hint={low ? `Type an amount from ${T} 1` : `Up to ${T} ${whole(max)}`} />
            <Progress value={n / max} label="" />
            <Chips label="Quick amounts" value={n} onPick={noop} options={[{ value: 500, label: "500" }, { value: 1000, label: "1,000" }, { value: max, label: "Max" }]} />
          </div>
          <div className="l-pie u-b-kp">
            <Keypad value={shown} onChange={noop} decimals={0} label="Amount" />
            <button type="button" className="l-btn" disabled={low}>Continue</button>
          </div>
        </>
      );
    },
  };
})();

const STEP3: Scene = (() => {
  const long = 34, back = 60, go = 90;
  const pays = TERMS.map((n) => schedule(LOAN, RATE, n, NOW).payment), top = Math.max(...pays);
  const pay = (m: number) => schedule(LOAN, RATE, m, NOW);
  return {
    dur: 108, chapter: 1, sub: true, kicker: "Borrow · 3 of 4", title: "Choose *your months*.", note: "A suggested plan. Paying early costs nothing.",
    pose: { x: 10, y: 16, s: 1.14, ry: 6, rz: 0.8 },
    taps: [{ at: long, sel: ".l-bars button", text: "24" }, { at: back, sel: ".l-bars button", text: `${MONTHS}` }, { at: go, sel: ".l-pie .l-btn" }],
    screen: (f) => {
      const months = hit(f, long) && !hit(f, back) ? 24 : MONTHS;
      const shown = hit(f, back) ? roll(f, back + 3, pay(24).payment, pay(MONTHS).payment) : hit(f, long) ? roll(f, long + 3, pay(MONTHS).payment, pay(24).payment) : pay(MONTHS).payment;
      const total = hit(f, back) ? roll(f, back + 3, pay(24).total, pay(MONTHS).total) : hit(f, long) ? roll(f, long + 3, pay(MONTHS).total, pay(24).total) : pay(MONTHS).total;
      return (
        <>
          <BorrowTop />
          <StepTitle step={3}>Over how many months?</StepTitle>
          <Hero label="You pay per month">
            <Amount value={fmt(shown)} currency={T} after />
            {/* The bars grow in, one after the other. */}
            <BarPicker label="Months" value={months} onPick={noop} options={TERMS.map((n, i) => ({ value: n, label: `${n}`, height: (pays[i]! / top) * ease(f, 4 + i * 3, 18 + i * 3) }))} />
          </Hero>
          <div className="l-two">
            <Mini icon={<AssetChip ticker={T} />} label="Total to repay" value={`${T} ${fmt(total)}`} />
            <Mini icon="coin" label="Annual rate" value="8%" />
          </div>
          <p className="l-hint u-b-note">A suggested plan: pay any time. The term sets the line's due date on-chain: repay in full by then, or the issuer may buy your {GOLD.ticker} back a week later.</p>
          <div className="l-pie"><button type="button" className="l-btn">Review</button></div>
        </>
      );
    },
  };
})();

const REVIEW: Scene = (() => {
  const open = 80, opened = 120, receive = 140, done = 182;
  return {
    dur: done, chapter: 1, sub: true, kicker: "Borrow · 4 of 4", title: "Review and *sign*.", note: "Your gold locks as collateral until you repay.",
    pose: { x: 0, y: 0, s: 1.1, ry: -5, rz: -0.8 },
    taps: [{ at: open, sel: ".l-pie .l-btn" }, { at: receive, sel: ".l-pie .l-btn" }],
    scroll: (f) => 190 * ease(f, 24, 42),
    overlay: (f) => signing(f, open + 3, opened) ?? signing(f, receive + 3, done),
    screen: (f) => (
      <>
        <BorrowTop />
        <StepTitle step={4}>Review and confirm</StepTitle>
        <Hero label="You receive instantly">
          <Amount value={fmt(roll(f, 4, 0, LOAN, 16))} currency={T} after />
          <div className="u-b-lock"><AssetChip ticker={GOLD.ticker} /><span className="l-label">{qty(LOCKED)} {GOLD.ticker} as collateral</span></div>
        </Hero>
        <div className="l-two">
          <Mini icon={<AssetChip ticker={T} />} label={`Installment × ${MONTHS}`} value={`${T} ${fmt(PLAN.payment)}`} />
          <Mini icon="calendar" label="First installment" value={date(PLAN.rows[0]!.due)} />
        </div>
        <Sheet className="u-b-gauge">
          <div className="l-between"><p className="l-label">Your collateral</p><p className="l-label"><b>0 %</b> → <b>{Math.round(TARGET * 100)} %</b></p></div>
          <Gauge ratio={0} next={TARGET * ease(f, 36, 66)} warnAt={WARN} sellAt={SELL} />
          <GaugeLegend warnAt={WARN} sellAt={SELL} />
        </Sheet>
        <Tech rows={[]} />
        <div className="l-pie u-b-sign">
          {f < opened
            ? <SignRow step={1} label="Confirm and sign" busy={hit(f, open)} summary={`Locks ${qty(LOCKED)} ${GOLD.ticker} and opens a line of ${T} ${whole(LOAN + 1)}.`} />
            : <SignRow step={2} label={`Receive ${T} ${whole(LOAN)}`} busy={hit(f, receive)} summary="Draws the dollars from the pool into your wallet." />}
        </div>
      </>
    ),
  };
})();

const receipt = (label: string) => [{ label: "View receipt", href: "#", alt: true }, { label, href: "#" }];

const BORROW_DONE: Scene = {
  dur: 76, chapter: 1, sub: true, kicker: "Done", title: "Dollars, *instantly*.", note: `${T} ${whole(LOAN)} in your wallet, in one flow.`,
  pose: { x: 0, y: 0, s: 1.16, ry: 0, rz: 0 },
  taps: [{ at: 58, sel: ".l-success .l-btn", text: "Back to home" }],
  screen: () => <Success title={`Done, you now have ${whole(LOAN)} ${T}`} subtitle={`First installment: ${date(PLAN.rows[0]!.due)}.`} hash={HASH} actions={receipt("Back to home")} />,
};

const LOCKED_GOLD = [{ ...GOLD, held: GOLD.held - LOCKED }, ...ASSETS.slice(1)], MORE = CAP - cap(GOLD);

const HOME_LOAN: Scene = (() => {
  const activity = 40, send = 96;
  return {
    dur: 114, chapter: 1, back: true, kicker: "Your loan", title: "Your gold *stays yours*.", note: "It backs the loan while you use the dollars.",
    pose: { x: 0, y: 0, s: 1.1, ry: 6, rz: 0.8 },
    taps: [{ at: activity, sel: ".u-movs-h" }, { at: send, sel: ".l-tile", text: "Send" }],
    scroll: (f) => 96 * ease(f, activity + 4, activity + 18),
    screen: (f) => <Home loan shown={roll(f, 5, 0, LOAN, 16)} ratio={TARGET} free={LOCKED_GOLD} more={MORE} movs={BORROWED} open={hit(f, activity)} />,
  };
})();

const SEND: Scene = (() => {
  const chip = 24, paste = 74, line = 104, go = 150, done = 196;
  const sources: [string, string][] = [
    [`Your ${GOLD.ticker} line`, "8% a year · 1,000 can be drawn"],
    ["A new lXAG line", `8% a year · locks ${qty(SENT / (ASSETS[1]!.price * TARGET), 2)} lXAG`],
    ["A new lBRKB line", `8% a year · locks ${qty(SENT / (ASSETS[2]!.price * TARGET), 2)} lBRKB`],
  ];
  return {
    dur: done, chapter: 2, sub: true, kicker: "Send", title: "Send dollars to *any address*.", note: "Drawn straight from your line.",
    pose: { x: -10, y: 0, s: 1.12, ry: -5, rz: 0.5 },
    taps: [{ at: chip, sel: ".l-chips button", text: "250" }, { at: paste, sel: ".u-s-addr input" }, { at: line, sel: ".l-opt", text: sources[0]!.join("") }, { at: go, sel: ".l-pie .l-btn" }],
    scroll: (f) => 372 * ease(f, 40, 60) + 400 * ease(f, 118, 138),
    overlay: (f) => signing(f, go + 3, done),
    screen: (f) => {
      const text = hit(f, chip) ? `${SENT}` : "", pasted = hit(f, paste), picked = hit(f, line);
      const problem = !text ? "Choose an amount" : !pasted ? "Paste the address" : !picked ? "Choose where it comes from" : null;
      return (
        <>
          <Top back="#" title="Send" />
          <h2 className="l-q">How much do you send?</h2>
          <div className="u-s-amount">
            <BigAmount text={text} currency={T} hint="Sent from a line, not from your balance" />
            <Chips label="Quick amounts" options={[50, 100, 250, 500].map((v) => ({ value: v, label: `${v}` }))} value={Number(text) || undefined} onPick={noop} />
          </div>
          <div className="u-s-kp"><Keypad value={text} onChange={noop} label="Amount" /></div>
          <div className="l-sech"><h2>To whom?</h2></div>
          <section className="l-sheet lst u-s-opts">
            <OptionCard selected onSelect={noop} title="Other address" sub="A Cardano preprod address" />
            <OptionCard selected={false} onSelect={noop} title="My wallet" sub="addr_test1…k3f9qa" />
            <label className="u-s-addr"><input readOnly value={pasted ? TO : ""} placeholder="Their address: addr_test1…" /></label>
          </section>
          <div className="l-sech"><h2>From where?</h2></div>
          <section className="l-sheet lst u-s-opts">
            {sources.map(([title, sub], i) => <OptionCard key={title} selected={picked && i === 0} onSelect={noop} title={title} sub={sub} />)}
          </section>
          {picked && <p className="l-hint">Your suggested payment goes from {T} {fmt(PLAN.payment)} to {fmt(PLAN2.payment)} over {MONTHS} months.</p>}
          <div className="l-two">
            <Mini icon="assets" label="Your balance" value={`${T} ${whole(LOAN)}`} />
            <Mini icon="send" label="Arrives in" value="About 20 s" />
          </div>
          <Tech rows={[]} />
          <div className="l-pie u-sendfoot"><SignRow label={text ? `Send ${T} ${text}` : "Send"} problem={problem} busy={hit(f, go)} /></div>
        </>
      );
    },
  };
})();

const SENT_DONE: Scene = {
  dur: 74, chapter: 2, sub: true, kicker: "Sent", title: "There in *20 seconds*.", note: "Every movement keeps its on-chain receipt.",
  pose: { x: 0, y: 0, s: 1.16, ry: 0, rz: 0 },
  taps: [{ at: 56, sel: ".l-success .l-btn", text: "Back home" }],
  screen: () => <Success title={`You sent ${T} ${SENT}`} subtitle={<>To <span className="l-mono">{short(TO)}</span>.</>} hash={HASH} actions={receipt("Back home")} />,
};

const HOME_END: Scene = {
  dur: 96, chapter: 2, back: true, kicker: "Lintel", title: "One wallet. *Your gold* at work.", note: "Borrow, send and repay from your phone.",
  pose: { x: 0, y: 0, s: 1.1, ry: -6, rz: 1 },
  taps: [], scroll: () => 96,
  screen: (f) => <Home loan shown={roll(f, 8, LOAN, LOAN + SENT, 18)} ratio={(LOAN + SENT) / (LOCKED * GOLD.price)} free={LOCKED_GOLD} more={MORE} movs={AFTER_SEND} open />,
};

export const SCENES: Scene[] = [HOME, STEP1, STEP2, STEP3, REVIEW, BORROW_DONE, HOME_LOAN, SEND, SENT_DONE, HOME_END];
export const CHAPTERS = ["Your assets", "Borrow", "Send"];

// The 15 second cut: borrow, sign, send. The same screens with fewer stops and their own captions.
const HOME_SHORT: Scene = {
  dur: 52, chapter: 0, kicker: "Your wallet", title: "Your gold, *in your wallet*.", note: "Tokenized savings, ready to back a loan.",
  pose: HOME.pose, taps: [{ at: 34, sel: ".l-tile", text: "Borrow" }],
  screen: (f) => <Home loan={false} shown={roll(f, 3, 0, CAP, 16)} free={ASSETS} more={CAP} movs={MOVS} />,
};
export const SHORT: Scene[] = [
  HOME_SHORT,
  { ...STEP2, kicker: "Borrow", title: "Type *how much*.", note: "Up to half of what your gold is worth." },
  { ...REVIEW, kicker: "Sign", title: "Lock gold, *get dollars*.", note: "Two signatures. Nothing is sold." },
  { ...BORROW_DONE, note: `${T} ${whole(LOAN)} in your wallet.` },
  { ...SEND, back: false },
  { ...SENT_DONE, note: "Borrow and send, from your phone." },
];
