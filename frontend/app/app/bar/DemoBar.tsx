"use client";
// Barra del demo para jurados. Sin logo: el logo ya está dentro de cada pantalla de la app.
// Controlada: el estado (rol, dispositivo, billetera, idioma) vive en tu app y entra por props.

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { COPY, LANGS, ROLE_ORDER, type Lang, type RoleId } from "./copy";
import { Icon, type IconName } from "./icons";
import "./demo-bar.css";

export type Device = "phone" | "desktop";
export type Wallet = "test" | "lace";

export interface DemoBarProps {
  /** null outside the four roles (the judges page). */
  role: RoleId | null;
  onRoleChange: (role: RoleId) => void;
  device: Device;
  onDeviceChange: (device: Device) => void;
  /** null while no wallet is connected. */
  wallet: Wallet | null;
  onWalletChange: (wallet: Wallet) => void;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  onOpenGuide: () => void;
  /** Ruta de la página para jurados. */
  judgesHref?: string;
}

type MenuId = "role" | "wallet" | "lang" | "guide" | null;

export function DemoBar(p: DemoBarProps) {
  const t = COPY[p.lang];
  const [open, setOpen] = useState<MenuId>(null);
  const barRef = useRef<HTMLElement>(null);

  // Cerrar menús con un clic afuera.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // Atajos 1 a 4 para cambiar de rol (fuera de campos de texto y sin la guía abierta).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable=true]")) return;
      if (document.querySelector(".lb-tour")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= 4) p.onRoleChange(ROLE_ORDER[n - 1]);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [p.onRoleChange]);

  const toggle = (id: MenuId) => setOpen((o) => (o === id ? null : id));
  const pick = (fn: () => void) => () => {
    fn();
    setOpen(null);
  };
  const walletName = p.wallet === "test" ? t.bar.walletTest : p.wallet === "lace" ? t.bar.walletLace : t.bar.wallet;

  return (
    <div className="lb-wrap">
      <nav className="lb-bar" ref={barRef} aria-label="Demo">
        <span className="lb-flex" />

        {/* Roles: cuatro botones centrados en el espacio libre */}
        <div className="lb-roles" role="radiogroup" aria-label={t.bar.viewAs} data-guia="rol">
          {ROLE_ORDER.map((r, i) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={p.role === r}
              title={`${t.roles[r].menu} (${i + 1})`}
              onClick={() => p.onRoleChange(r)}
            >
              <i><Icon name={r} /></i>
              {t.roles[r].name}
            </button>
          ))}
        </div>

        {/* En pantallas angostas los roles pasan a un desplegable */}
        <Menu
          id="role"
          open={open}
          className="lb-roles-menu"
          guia="rol"
          label={t.bar.viewAs}
          onToggle={toggle}
          trigger={
            <>
              <span className="lb-muted lb-hide-sm">{t.bar.viewAs}</span>
              {p.role && <span className="lb-dot-ico"><Icon name={p.role} /></span>}
              {p.role && t.roles[p.role].name}
              <Icon name="chevron" className="lb-chev" />
            </>
          }
        >
          <p className="lb-menu-title">{t.bar.viewAsMenu}</p>
          {ROLE_ORDER.map((r, i) => (
            <Option
              key={r}
              checked={p.role === r}
              icon={r}
              title={t.roles[r].name}
              desc={t.roles[r].menu}
              end={<kbd>{i + 1}</kbd>}
              onClick={pick(() => p.onRoleChange(r))}
            />
          ))}
        </Menu>

        <span className="lb-flex" />

        {/* Dispositivo */}
        <div className="lb-seg lb-hide-sm" role="group" aria-label={t.bar.device} data-guia="dispositivo">
          {(["phone", "desktop"] as Device[]).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={p.device === d}
              aria-label={d === "phone" ? t.bar.phone : t.bar.desktop}
              title={d === "phone" ? t.bar.phone : t.bar.desktop}
              onClick={() => p.onDeviceChange(d)}
            >
              <Icon name={d} />
            </button>
          ))}
        </div>

        {/* Billetera */}
        <Menu
          id="wallet"
          open={open}
          align="right"
          guia="billetera"
          label={p.wallet ? `${t.bar.wallet}: ${walletName}` : t.bar.wallet}
          onToggle={toggle}
          trigger={
            <>
              <Icon name="wallet" className="lb-i" />
              {p.wallet && <span className={`lb-status ${p.wallet === "test" ? "is-test" : ""}`} />}
              <span className="lb-hide-md">{walletName}</span>
            </>
          }
        >
          <p className="lb-menu-title">{t.bar.wallet}</p>
          <Option checked={p.wallet === "test"} icon="wallet" title={t.bar.walletTest} desc={t.bar.walletTestDesc} check onClick={pick(() => p.onWalletChange("test"))} />
          <Option checked={p.wallet === "lace"} icon="link" title={t.bar.walletLace} desc={t.bar.walletLaceDesc} check onClick={pick(() => p.onWalletChange("lace"))} />
        </Menu>

        {/* Idioma */}
        <Menu
          id="lang"
          open={open}
          align="right"
          narrow
          label={`${t.bar.language}: ${LANGS.find((l) => l.id === p.lang)?.name}`}
          onToggle={toggle}
          trigger={
            <>
              <Icon name="globe" className="lb-i" />
              {p.lang.toUpperCase()}
            </>
          }
        >
          <p className="lb-menu-title">{t.bar.language}</p>
          {LANGS.map((l) => (
            <Option key={l.id} checked={p.lang === l.id} title={l.name} lang={l.id} check onClick={pick(() => p.onLangChange(l.id))} />
          ))}
        </Menu>

        {/* Guía */}
        <Menu
          id="guide"
          open={open}
          align="right"
          guia="guia"
          label={t.bar.guide}
          onToggle={toggle}
          trigger={
            <>
              <Icon name="guide" className="lb-i" />
              <span className="lb-hide-md">{t.bar.guide}</span>
            </>
          }
        >
          <Option icon="guide" title={t.bar.openGuide} desc={t.bar.openGuideDesc} onClick={pick(p.onOpenGuide)} />
          <Option icon="link" title={t.bar.judgesPage} desc={t.bar.judgesPageDesc} href={p.judgesHref ?? "/app/judges"} />
        </Menu>
      </nav>
    </div>
  );
}

/** Botón "Siguiente vista" para el panel de la izquierda (paso 3 de la guía). */
export function NextView({ role, lang, onRoleChange }: { role: RoleId; lang: Lang; onRoleChange: (r: RoleId) => void }) {
  const t = COPY[lang];
  const next = ROLE_ORDER[(ROLE_ORDER.indexOf(role) + 1) % ROLE_ORDER.length];
  return (
    <button type="button" className="lb-next" data-guia="siguiente" onClick={() => onRoleChange(next)}>
      {t.stage.nextView}: {t.roles[next].name}
      <Icon name="arrow" />
    </button>
  );
}

/* ---------- piezas internas ---------- */

function Menu(props: {
  id: Exclude<MenuId, null>;
  open: MenuId;
  label: string;
  trigger: ReactNode;
  children: ReactNode;
  onToggle: (id: MenuId) => void;
  align?: "left" | "right";
  narrow?: boolean;
  guia?: string;
  className?: string;
}) {
  const isOpen = props.open === props.id;
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // Al abrir con teclado, el foco va a la opción elegida.
  useEffect(() => {
    if (!isOpen) return;
    const el = menu.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu.current?.querySelector<HTMLElement>(".lb-op");
    if (document.activeElement === btn.current) el?.focus();
  }, [isOpen]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const ops = Array.from(menu.current?.querySelectorAll<HTMLElement>(".lb-op") ?? []);
    const i = ops.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") { e.preventDefault(); ops[(i + 1) % ops.length]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); ops[(i - 1 + ops.length) % ops.length]?.focus(); }
    if (e.key === "Escape") { props.onToggle(props.id); btn.current?.focus(); }
  };

  return (
    <div className={`lb-group ${props.className ?? ""}`} data-guia={props.guia}>
      <button
        ref={btn}
        type="button"
        className="lb-pill"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={props.label}
        onClick={() => props.onToggle(props.id)}
      >
        {props.trigger}
      </button>
      {isOpen && (
        <div
          ref={menu}
          role="menu"
          className={`lb-menu ${props.align === "right" ? "is-right" : ""} ${props.narrow ? "is-narrow" : ""}`}
          onKeyDown={onKey}
        >
          {props.children}
        </div>
      )}
    </div>
  );
}

function Option(props: {
  title: string;
  desc?: string;
  icon?: IconName;
  checked?: boolean;
  check?: boolean;
  end?: ReactNode;
  lang?: string;
  href?: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      {props.icon && <span className="lb-op-ico"><Icon name={props.icon} /></span>}
      <span>
        <b>{props.title}</b>
        {props.desc && <small>{props.desc}</small>}
      </span>
      {props.end}
      {props.check && <Icon name="check" className="lb-ok" />}
    </>
  );
  if (props.href)
    return (
      <a className="lb-op" role="menuitem" href={props.href}>
        {body}
      </a>
    );
  return (
    <button
      type="button"
      className="lb-op"
      role={props.checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={props.checked}
      lang={props.lang}
      onClick={props.onClick}
    >
      {body}
    </button>
  );
}
