"use client";

import { Fragment, useEffect, useSyncExternalStore, type ReactNode } from "react";

import { getLang, LANGS, setLang, t, type Lang } from "../lib/i18n";

const KEY = "lintel.lang";
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const read = (): Lang => { try { const saved = localStorage.getItem(KEY) as Lang; return LANGS.includes(saved) ? saved : "en"; } catch { return "en"; } };
const NAME: Record<Lang, string> = { en: "English", es: "Español", pt: "Português" };

/** Sets the language of `t` for everything below, from the choice saved in this browser (English until one is made). */
export function LangRoot({ children }: { children: ReactNode }) {
  const lang = useSyncExternalStore(subscribe, read, () => "en" as Lang);
  setLang(lang);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  // ponytail: the key remounts the tree on a change, so every `t` runs again without a hook per component.
  // It also resets a half-filled form; move to a context if that ever matters.
  return <Fragment key={lang}>{children}</Fragment>;
}

/** Saves the language and tells `LangRoot`. */
export const pickLang = (l: Lang) => { try { localStorage.setItem(KEY, l); } catch { /* no storage: stays English */ } listeners.forEach((f) => f()); };

/** EN / ES / PT switch. `className` is the host's segmented style (`l-disp l-mode` in the app, `lp-lang` on the landing). */
export function LangToggle({ className }: { className: string }) {
  return (
    <div className={className} role="group" aria-label={t("Language")}>
      {LANGS.map((l) => <button key={l} type="button" lang={l} aria-label={NAME[l]} aria-pressed={getLang() === l} onClick={() => pickLang(l)}>{l.toUpperCase()}</button>)}
    </div>
  );
}
