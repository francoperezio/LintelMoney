// The stage of the walkthrough: the app's phone frame with a camera, the tap cursor, the captions, and the brand panels.
// Everything is a function of the frame; the screens and their timing live in screens.tsx.

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Audio, continueRender, delayRender, Easing, interpolate, spring, staticFile, useCurrentFrame } from "remotion";

import "../../frontend/app/globals.css";
import "../../frontend/app/app/user/user.css";
import "../../frontend/app/app/user/borrow/borrow.css";
import "./flow.css";

import { Icon } from "../../frontend/app/app/icons";
import { ISO_PATHS, Pattern } from "../../frontend/app/app/ui";
import inter from "../../frontend/public/brand/fonts/Inter-Variable-latin.woff2";
import logoWhite from "../../frontend/public/brand/logo/lintel-logo-horizontal-blanco.svg";
import logo from "../../frontend/public/brand/logo/lintel-logo-horizontal-naranja-tinta.svg";
import { CHAPTERS, ease, SCENES, SHORT, type Pose, type Scene, type Tap } from "./screens";

// useCountUp (ui/kit.tsx) shows its value at once under reduced motion: the video counts by the frame instead of by the clock.
const media = window.matchMedia.bind(window);
window.matchMedia = (q) => (q.includes("prefers-reduced-motion") ? ({ matches: true } as MediaQueryList) : media(q));

// The renderer has no system font (the app's first choice): the brand's Inter, loaded before the first frame.
const fonts = delayRender("Inter");
void new FontFace("Inter", `url(${inter})`, { weight: "100 900" }).load().then((face) => { document.fonts.add(face); continueRender(fonts); });

export const FPS = 30;
// Scenes are timed in frames at 1x (screens.tsx); a cut plays its scenes `speed` times faster, after `intro` frames of brand panel.
export type Cut = { scenes: Scene[]; speed: number; intro: number; outro: number };
const WIPE = 14;
function plan({ scenes, speed, intro, outro: OUTRO }: Cut) {
  const start = intro - WIPE, total = scenes.reduce((n, s) => n + s.dur, 0), end = start + total;
  return { start, total, end, starts: scenes.map((_, i) => scenes.slice(0, i).reduce((n, x) => n + x.dur, 0)), duration: Math.ceil((end - WIPE + OUTRO) / speed) };
}
export const duration = (cut: Cut) => plan(cut).duration;
/** The whole flow in 29 seconds, and the 25 second cut: borrow, sign, send. */
// Remotion serializes a composition's props, so a composition names its cut.
export const CUTS = { full: { scenes: SCENES, speed: 1.55, intro: 58, outro: 96 }, short: { scenes: SHORT, speed: 1.2, intro: 94, outro: 130 } } satisfies Record<string, Cut>;

const TABS = ["home", "assets", "activity"];
type Pt = { x: number; y: number };

/** One screen inside the phone. The live one scrolls itself and reports where its next taps land, in screen pixels. */
function Layer({ scene, f, style, onTaps }: { scene: Scene; f: number; style: CSSProperties; onTaps?: (cur: Pt | null, prev: Pt | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const k = nextTap(scene.taps, f);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.querySelector(".l-scroll")!.scrollTop = scene.scroll?.(f) ?? 0;
    if (!onTaps) return;
    const box = el.getBoundingClientRect();
    const at = (tap?: Tap): Pt | null => {
      const hit = tap && [...el.querySelectorAll(tap.sel)].find((x) => !tap.text || x.textContent?.trim() === tap.text);
      if (!hit) return null;
      const r = hit.getBoundingClientRect();
      return { x: ((r.left + r.width / 2 - box.left) / box.width) * 390, y: ((r.top + r.height / 2 - box.top) / box.height) * 790 + 54 };
    };
    onTaps(at(scene.taps[k]), at(scene.taps[k - 1]));
  });
  return (
    <div ref={ref} className={`v-layer is-phone${scene.sub ? " is-sub" : ""}`} style={style}>
      <div className="l-scroll"><div className="l-app"><div className="l-body"><main className="l-main">{scene.screen(f)}</main></div></div></div>
      {!scene.sub && (
        <nav className="l-tabbar">
          <div className="pill">{TABS.map((t, i) => <a key={t} className="l-tab" aria-current={i === 0 ? "page" : undefined}><Icon name={t} size={22} /></a>)}</div>
          <button type="button" className="more"><Icon name="borrow" size={26} /></button>
        </nav>
      )}
    </div>
  );
}

/** Taps in a row (the keypad) hand the cursor over fast; a lone tap holds it a moment. */
const chained = (a?: Tap, b?: Tap) => Boolean(a && b && b.at - a.at <= 14);
function nextTap(taps: Tap[], f: number): number {
  const k = taps.findIndex((t, i) => f <= t.at + (chained(t, taps[i + 1]) ? 2 : 9));
  return k < 0 ? taps.length : k;
}

function Cursor({ taps, f, cur, prev }: { taps: Tap[]; f: number; cur: Pt | null; prev: Pt | null }) {
  const k = nextTap(taps, f), tap = taps[k], before = taps[k - 1];
  if (!tap || !cur) return null;
  const follow = chained(before, tap) && prev;
  if (!follow && f < tap.at - 18) return null;
  const p = follow ? ease(f, before!.at + 2, tap.at - 1) : ease(f, tap.at - 18, tap.at - 3);
  const from = follow ? prev : { x: cur.x + 70, y: cur.y + 110 };
  const x = from.x + (cur.x - from.x) * p, y = from.y + (cur.y - from.y) * p;
  const press = interpolate(f, [tap.at - 2, tap.at, tap.at + 4], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const opacity = follow ? 1 : Math.min(ease(f, tap.at - 18, tap.at - 11), 1 - ease(f, tap.at + 5, tap.at + 9));
  const ring = (t: Tap, at: Pt) => { const r = ease(f, t.at, t.at + 11); return f >= t.at && r < 1 ? <div className="v-ring" style={{ left: at.x, top: at.y, transform: `scale(${0.6 + r * 1.5})`, opacity: 0.8 * (1 - r) }} /> : null; };
  return <>{follow && ring(before!, prev)}{ring(tap, cur)}<div className="v-cursor" style={{ left: x, top: y, opacity, transform: `scale(${1 - 0.24 * press})` }} /></>;
}

const START_POSE: Pose = { x: 0, y: 1150, s: 1, ry: 18, rz: 9 };
const mix = (a: Pose, b: Pose, p: number): Pose => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, s: a.s + (b.s - a.s) * p, ry: a.ry + (b.ry - a.ry) * p, rz: a.rz + (b.rz - a.rz) * p });

function Phone({ scenes, i, f, frame }: { scenes: Scene[]; i: number; f: number; frame: number }) {
  const scene = scenes[i]!, before = scenes[i - 1];
  const [taps, setTaps] = useState<{ key: string; cur: Pt | null; prev: Pt | null }>({ key: "", cur: null, prev: null });
  // The camera springs from the last pose to this scene's, floats a little, and gives on every tap.
  const pose = mix(before?.pose ?? START_POSE, scene.pose, spring({ frame: f, fps: FPS, config: { damping: 15, stiffness: 90, mass: 0.9 } }));
  const bump = scene.taps.reduce((n, t) => (f >= t.at ? Math.max(n, Math.exp(-(f - t.at) / 3.5)) : n), 0);
  const enter = before ? ease(f, 0, 10) : 1, dir = scene.back ? -1 : 1;
  const success = scene.taps.length === 1 && scene.dur < 80; // the two "done" screens: the check pops in
  return (
    <div className="v-cam">
      <div className="l-phone" style={{ transform: `translate(${pose.x}px, ${pose.y + Math.sin(frame / 34) * 7}px) scale(${pose.s * (1 - 0.014 * bump)}) rotateY(${pose.ry + Math.sin(frame / 47) * 1.4}deg) rotateZ(${pose.rz}deg)` }}>
        <div className="l-screen">
          <div className="l-island" />
          <div className="l-sbar"><span>9:41</span><span /></div>
          <div className="v-layers">
            {before && f < 6 && <Layer scene={before} f={before.dur - 1} style={{ opacity: 1 - ease(f, 0, 6) }} />}
            <Layer scene={scene} f={f} style={{ opacity: enter, transform: enter < 1 ? `translateX(${(1 - enter) * 56 * dir}px)` : undefined, "--p": before ? f / 20 : (f - 8) / 20, "--blink": frame % 30 < 16 ? 1 : 0, "--pop": success ? spring({ frame: f - 3, fps: FPS, config: { damping: 9, stiffness: 140 } }) : 1 } as CSSProperties}
              onTaps={(cur, prev) => { const key = JSON.stringify([cur, prev]); if (key !== taps.key) setTaps({ key, cur, prev }); }} />
          </div>
          <div className="v-over">{scene.overlay?.(f)}</div>
          <Cursor taps={scene.taps} f={f} cur={taps.cur} prev={taps.prev} />
          <div className="l-homebar" />
        </div>
      </div>
    </div>
  );
}

/** Words that rise one after the other; `*…*` marks the orange ones. */
function Words({ text, f, gap = 2.2 }: { text: string; f: number; gap?: number }) {
  let n = 0;
  return <>{text.split("*").flatMap((part, hl) => part.split(/(?<= )/).filter(Boolean).map((w) => {
    const p = spring({ frame: f - n++ * gap, fps: FPS, config: { damping: 14, stiffness: 150, mass: 0.7 } });
    return <span key={n} className={hl % 2 ? "hl" : undefined} style={{ opacity: Math.min(1, p * 1.4), transform: `translateY(${(1 - p) * 44}px)` }}>{w}</span>;
  }))}</>;
}

function Caption({ scenes, i, f }: { scenes: Scene[]; i: number; f: number }) {
  const scene = scenes[i]!, out = scenes[i + 1] ? ease(f, scene.dur - 7, scene.dur - 1) : 0;
  const pill = spring({ frame: f - 1, fps: FPS, config: { damping: 13, stiffness: 160 } });
  return (
    <div className="v-cap" style={{ opacity: 1 - out, transform: `translateY(${-out * 26}px)` }}>
      <span className="v-kicker" style={{ opacity: Math.min(1, pill * 1.5), transform: `scale(${0.7 + 0.3 * pill})`, transformOrigin: "left center" }}>{scene.kicker}</span>
      <h2 className="v-title"><Words text={scene.title} f={f - 3} /></h2>
      <p className="v-note" style={{ opacity: ease(f, 14, 26), transform: `translateY(${(1 - ease(f, 14, 26)) * 16}px)` }}>{scene.note}</p>
    </div>
  );
}

function Chapters({ scenes, i, f }: { scenes: Scene[]; i: number; f: number }) {
  const now = scenes[i]!.chapter, was = scenes[i - 1]?.chapter ?? now;
  const at = was + (now - was) * spring({ frame: f, fps: FPS, config: { damping: 16, stiffness: 140 } });
  return <div className="v-chapters"><i style={{ transform: `translateX(${at * 170}px)` }} />{CHAPTERS.map((c, n) => <span key={c} className={Math.round(at) === n ? "on" : undefined}>{c}</span>)}</div>;
}

const TAGLINE = "Spend in dollars without selling your savings.";

function Panel({ f, y, end }: { f: number; y: number; end?: boolean }) {
  const pop = spring({ frame: f - 4, fps: FPS, config: { damping: 11, stiffness: 120 } });
  return (
    <div className="v-panel" style={{ transform: `translateY(${y}%)`, borderRadius: y ? 80 : 0 }}>
      <Pattern />
      <img src={logoWhite} alt="Lintel" style={{ transform: `scale(${0.6 + 0.4 * pop})`, opacity: Math.min(1, pop * 2) }} />
      <h1><Words text={TAGLINE} f={f - 7} gap={1.8} /></h1>
      {end && <p style={{ opacity: ease(f, 34, 46), transform: `translateY(${(1 - ease(f, 34, 46)) * 20}px)` }}>Live on Cardano preprod</p>}
    </div>
  );
}

export function Flow(props: { cut: keyof typeof CUTS }) {
  const cut = CUTS[props.cut];
  const { scenes, speed, intro: INTRO } = cut, { start: START, total: TOTAL, end: END, starts: STARTS, duration: DURATION } = plan(cut);
  const frame = useCurrentFrame() * speed;
  const t = Math.min(Math.max(frame - START, 0), TOTAL - 1);
  const i = STARTS.findLastIndex((s) => t >= s), f = t - STARTS[i]!;
  const wipe = (a: number, b: number, from: number, to: number) => interpolate(frame, [a, b], [from, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  return (
    <div className="v-root">
      {/* The bed: public/music.m4a (gitignored, bring your own track), in over half a second and out with the closing panel. */}
      <Audio src={staticFile("music.m4a")} volume={(n) => 0.55 * interpolate(n, [0, 15, DURATION - 50, DURATION - 1], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
      <div className="v-glow" style={{ left: 660 + Math.sin(frame / 60) * 90, top: -210 + Math.cos(frame / 75) * 70 }} />
      <svg className="v-iso" viewBox="-590 -500 872.843 720.284" width={760} style={{ left: 980, top: 180, transform: `rotate(${-18 + Math.sin(frame / 90) * 4}deg) scale(${1.25 + Math.sin(frame / 120) * 0.04})` }}><g fill="currentColor">{ISO_PATHS.map((d) => <path key={d} d={d} />)}</g></svg>
      <img className="v-logo" src={logo} alt="Lintel" />
      {frame >= START && <Caption key={i} scenes={scenes} i={i} f={f} />}
      <Chapters scenes={scenes} i={i} f={f} />
      <Phone scenes={scenes} i={i} f={f} frame={frame} />
      {frame < INTRO && <Panel f={frame} y={wipe(START, INTRO, 0, -104)} />}
      {frame >= END - WIPE && <Panel f={frame - (END - WIPE)} y={wipe(END - WIPE, END, 104, 0)} end />}
    </div>
  );
}
