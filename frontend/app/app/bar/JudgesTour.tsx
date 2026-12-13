"use client";
// Guía para jurados: se abre sola la primera vez, oscurece la pantalla y marca una cosa por paso.
// Busca cada objetivo por data-guia: rol, app, siguiente, dispositivo, billetera, guia.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { COPY, type Lang } from "./copy";
import { LintelIso } from "./icons";
import "./demo-bar.css";

const SEEN_KEY = "lintel.guia.v1";

/** Abre la guía en la primera visita. Devuelve [abierta, abrir, cerrar]. */
export function useJudgesTour(onBeforeOpen?: () => void, auto = true) {
  const [open, setOpen] = useState(false);
  const before = useRef(onBeforeOpen);
  before.current = onBeforeOpen;
  const openTour = useCallback(() => {
    before.current?.();
    setOpen(true);
  }, []);
  const closeTour = useCallback(() => {
    setOpen(false);
    try { localStorage.setItem(SEEN_KEY, "1"); } catch {}
  }, []);
  // Primera visita: se abre una sola vez.
  useEffect(() => {
    let seen = false;
    try { seen = localStorage.getItem(SEEN_KEY) === "1"; } catch {}
    if (seen || !auto) return;
    const id = setTimeout(openTour, 400);
    return () => clearTimeout(id);
  }, [openTour, auto]);
  return [open, openTour, closeTour] as const;
}

type Box = { left: number; top: number; width: number; height: number };

export function JudgesTour({ open, lang, onClose }: { open: boolean; lang: Lang; onClose: () => void }) {
  const t = COPY[lang].tour;
  const total = t.steps.length;
  const [step, setStep] = useState(0); // 0 = bienvenida
  const [hl, setHl] = useState<Box | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);

  // Closing fades out first (.is-closing, 180 ms) and then tells the owner; at once under reduced motion.
  const [closing, setClosing] = useState(false);
  const close = () => {
    if (closing) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) onClose();
    else setClosing(true);
  };
  useEffect(() => {
    if (!closing) return;
    const id = setTimeout(() => { setClosing(false); onClose(); }, 180);
    return () => clearTimeout(id);
  }, [closing, onClose]);

  const next = () => (step >= total ? close() : setStep(step + 1));

  useEffect(() => { if (open) setStep(0); else setClosing(false); }, [open]);
  useEffect(() => { if (open) card.current?.focus(); }, [open, step]);

  const place = useCallback(() => {
    const c = card.current;
    if (!c) return;
    const vw = window.innerWidth, vh = window.innerHeight, cw = c.offsetWidth, ch = c.offsetHeight;
    if (step === 0) {
      setHl(null);
      setPos({ left: (vw - cw) / 2, top: Math.max(12, (vh - ch) / 2) });
      return;
    }
    const target = t.steps[step - 1].target;
    const el = Array.from(document.querySelectorAll<HTMLElement>(`[data-guia="${target}"]`)).find((e) => e.getClientRects().length);
    if (!el) { setHl(null); setPos({ left: (vw - cw) / 2, top: Math.max(12, (vh - ch) / 2) }); return; }
    let r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > vh) { el.scrollIntoView({ block: "center" }); r = el.getBoundingClientRect(); }
    const pd = 6, M = 8;
    const x1 = Math.max(M, r.left - pd), y1 = Math.max(M, r.top - pd);
    const x2 = Math.min(vw - M, r.right + pd), y2 = Math.min(vh - M, (target === "app" ? Math.min(r.bottom, vh - 20) : r.bottom) + pd);
    setHl({ left: x1, top: y1, width: x2 - x1, height: y2 - y1 });
    let left: number, top: number;
    if (target === "app") {
      // Al costado del celular; si no entra, abajo.
      left = x2 + 20 + cw < vw ? x2 + 20 : x1 - 20 - cw;
      top = Math.min(Math.max(12, y1 + 40), vh - ch - 12);
      if (left < 12) { left = (vw - cw) / 2; top = vh - ch - 12; }
    } else {
      top = y2 + 14;
      if (top + ch > vh - 12) top = Math.max(12, y1 - 14 - ch);
      left = Math.min(Math.max(12, (x1 + x2) / 2 - cw / 2), vw - cw - 12);
    }
    setPos({ left, top });
  }, [step, t.steps]);

  useLayoutEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    return () => { cancelAnimationFrame(id); window.removeEventListener("resize", place); window.removeEventListener("scroll", place); };
  }, [open, place, lang]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (closing) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      if (e.key === "ArrowLeft") { e.preventDefault(); setStep((s) => Math.max(0, s - 1)); }
      if (e.key === "Tab" && card.current) {
        const f = Array.from(card.current.querySelectorAll<HTMLElement>("button"));
        const a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  if (!open) return null;
  const s = step > 0 ? t.steps[step - 1] : null;

  return (
    <div className={`lb-tour ${closing ? "is-closing" : ""}`}>
      <div className={`lb-tour-hl ${hl ? "" : "is-center"}`} style={hl ?? undefined}>
        {/* The key restarts the ring on every step. */}
        {hl && <i key={step} className="lb-tour-ring" />}
      </div>
      <div
        ref={card}
        className={`lb-tour-card ${step === 0 ? "is-welcome" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lb-tour-title"
        tabIndex={-1}
        style={pos ?? { visibility: "hidden" }}
      >
        {/* Keyed on the step so the text rises in again; the card itself stays mounted (focus, position tween). */}
        <div key={step} className="lb-tour-in">
          {step === 0 && <LintelIso className="lb-tour-iso" />}
          {s && <p className="lb-tour-n">{t.counter.replace("{a}", String(step)).replace("{b}", String(total))}</p>}
          <h3 id="lb-tour-title" className="lb-tour-t">{s ? s.title : t.welcome.title}</h3>
          <p className="lb-tour-d">{s ? s.text : t.welcome.text}</p>
        </div>
        {s && (
          <div className="lb-tour-dots">
            {t.steps.map((_, i) => <i key={i} className={i === step - 1 ? "is-on" : ""} />)}
          </div>
        )}
        <div className="lb-tour-b">
          {step < total && <button type="button" className="is-ghost" onClick={close}>{step === 0 ? t.notNow : t.skip}</button>}
          {step > 0 && <button type="button" onClick={() => setStep(step - 1)}>{t.back}</button>}
          <button type="button" className="is-primary" onClick={next}>{step === 0 ? t.start : step === total ? t.done : t.next}</button>
        </div>
      </div>
    </div>
  );
}
