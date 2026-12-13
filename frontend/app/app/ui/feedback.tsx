"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { short } from "../../../lib/assets";
import { t } from "../../../lib/i18n";
import { Icon } from "../icons";

const EXPLORER = "https://preprod.cardanoscan.io/";

/** Explorer URL of a preprod transaction. */
export const txUrl = (hash: string) => `${EXPLORER}transaction/${hash}`;
/** Explorer URL of a preprod address. */
export const addressUrl = (address: string) => `${EXPLORER}address/${address}`;
/** A short tx hash linking to the explorer; `children` replaces the hash text. */
export const TxLink = ({ hash, children }: { hash: string; children?: ReactNode }) => (
  <a className="l-mono" href={txUrl(hash)} target="_blank" rel="noreferrer">{children ?? short(hash, 8, 6)}</a>
);

/** Bottom sheet shown while Lace asks for approval. */
export function SigningSheet({ title = t("Signing with Lace"), text = t("Review and approve in your wallet") }: { title?: string; text?: string }) {
  // Portaled into the frame's layer, outside the app container (container queries pin fixed layers to it).
  const layer = typeof document === "undefined" ? null : document.getElementById("l-layer");
  const sheet = (
    <div className="l-scrim" role="dialog" aria-modal="true" aria-labelledby="l-signing-t">
      <div className="l-signing" role="status">
        <span className="l-spin" aria-hidden="true" />
        <b id="l-signing-t" className="l-h2">{title}</b>
        <p className="l-p">{text}</p>
      </div>
    </div>
  );
  return layer ? createPortal(sheet, layer) : sheet;
}

const ToastContext = createContext<(text: string) => void>(() => {});

/** Returns `toast(text)`: a dark pill that hides after 2.6s. Needs `ToastProvider` above (the shell has it). */
export const useToast = () => useContext(ToastContext);

/** Holds the one toast on screen. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((t: string) => {
    clearTimeout(timer.current);
    setText(t);
    timer.current = setTimeout(() => setText(null), 2600);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <Toast text={text} />
    </ToastContext.Provider>
  );
}

/** The toast pill itself; renders nothing without text. */
export function Toast({ text }: { text: string | null }) {
  // Portaled into the frame's layer so it stays inside the phone frame (same as SigningSheet).
  const layer = typeof document === "undefined" ? null : document.getElementById("l-layer");
  const toast = <div aria-live="polite">{text && <div className="l-toast">{text}</div>}</div>;
  return layer ? createPortal(toast, layer) : toast;
}

export type Action = { label: string; href?: string; onClick?: () => void; alt?: boolean };

/** Buttons from `Action`s: links when `href`, buttons otherwise; `alt` is the soft style. */
export function Actions({ actions }: { actions: Action[] }) {
  return (
    <div className="l-btns">
      {actions.map((a) => a.href
        ? <Link key={a.label} className={`l-btn${a.alt ? " alt" : ""}`} href={a.href}>{a.label}</Link>
        : <button key={a.label} type="button" className={`l-btn${a.alt ? " alt" : ""}`} onClick={a.onClick}>{a.label}</button>)}
    </div>
  );
}

/** Success screen after an on-chain action: popping check, title, subtitle, explorer link and next steps. */
export function Success({ title, subtitle, hash, actions = [] }: { title: string; subtitle?: ReactNode; hash?: string; actions?: Action[] }) {
  return (
    <section className="l-success l-enter" aria-live="polite">
      <div className="l-success-b">
        <span className="l-success-mark" aria-hidden="true"><Icon name="check" size={44} /></span>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
        {hash && <TxLink hash={hash}>{t("View on explorer")}</TxLink>}
      </div>
      {actions.length > 0 && <Actions actions={actions} />}
    </section>
  );
}
