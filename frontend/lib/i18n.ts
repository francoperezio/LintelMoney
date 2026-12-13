// English is the source language: every string is written in English in the code and is its own key.
// `t` returns the Spanish (lib/es/*) or Portuguese (lib/pt/*) when the reader chose one, else the English, with its `{name}` slots filled.
// Call it where the string is shown or built, inside a component or function. A constant evaluated at import time
// (nav labels, option lists) keeps its English and goes through `t(x)` at render.

import { core } from "./es/core";
import { issuer } from "./es/issuer";
import { ops } from "./es/ops";
import { user } from "./es/user";
import { core as ptCore } from "./pt/core";
import { issuer as ptIssuer } from "./pt/issuer";
import { ops as ptOps } from "./pt/ops";
import { user as ptUser } from "./pt/user";

export const LANGS = ["en", "es", "pt"] as const;
export type Lang = (typeof LANGS)[number];
/** Each translation in the same four parts, with the same keys. */
export const PARTS = { es: { core, user, ops, issuer }, pt: { core: ptCore, user: ptUser, ops: ptOps, issuer: ptIssuer } };
const flat = (p: Record<string, Record<string, string>>): Record<string, string> => Object.assign({}, ...Object.values(p));
const DICT: Record<Lang, Record<string, string>> = { en: {}, es: flat(PARTS.es), pt: flat(PARTS.pt) };

// ponytail: one module-level language, set by LangRoot (app/lang.tsx) before the tree renders. The server always
// renders English; a per-request language would need a cookie and dynamic rendering.
let lang: Lang = "en";
export const getLang = () => lang;
export const setLang = (next: Lang) => { lang = next; };

export function t(text: string, vars?: Record<string, string | number>): string {
  const s = DICT[lang][text] || text;
  return vars ? s.replace(/\{(\w+)\}/g, (slot, k: string) => (k in vars ? String(vars[k]) : slot)) : s;
}

/** The locale for dates. Numbers and money keep "en" grouping in every language. */
export const dateLocale = () => (lang === "pt" ? "pt-BR" : lang);
