// The buttons of each screen: every task of its actor, always in the same order.
// A task the wallet cannot do yet stays visible, disabled, with the reason.
// Each one opens a card the browser draws with its own data.
import type { LoanState } from "./market";

export type View = "user" | "provider" | "issuer" | "admin";

export type CardKind =
  | "assets" | "faucet" | "verify" | "lend" | "pools" | "pool" | "quote" | "collateral" | "review" | "loan"
  | "price" | "holders" | "mint" | "settings" | "loans" | "risk" | "activity";
/** A card in the thread; `id` names the pool or loan, `fill` prefills its form. */
export type CardRef = { card: CardKind; id?: string; fill?: Record<string, string> };

export type Suggestion =
  | { id: string; label: string; kind: "connect" }
  | { id: string; label: string; kind: "link"; href: string }
  | { id: string; label: string; kind: "notice" }
  | { id: string; label: string; kind: "card"; ref: CardRef; disabled?: string };

export type SessionState = {
  view: View;
  installed: boolean;
  connected: boolean;
  /** CIP-30 network id: 0 is a testnet, 1 is mainnet. */
  networkId: number | null;
  /** True once deployments/preprod.json has a market. */
  market: boolean;
  /** The issuer enabled the wallet as holder. */
  holder: boolean;
  hasStable: boolean;
  hasCollateral: boolean;
  /** Ids of the pools the wallet owns. */
  myPools: string[];
  /** The wallet's own loans. */
  loans: { id: string; state: LoanState; callDeadline: number | null }[];
};

export const LACE_URL = "https://www.lace.io";

const card = (label: string, kind: CardKind, id?: string, key: string = kind): Suggestion => ({ id: id ? `${key}:${id}` : key, label, kind: "card", ref: id ? { card: kind, id } : { card: kind } });
const tag = (id: string) => `${id.slice(0, 6)}…`;
const date = (ms: number) => new Date(ms).toLocaleDateString("en", { dateStyle: "medium", timeZone: "UTC" });

const off = (label: string, kind: CardKind, reason: string, key: string = kind): Suggestion => ({ id: key, label, kind: "card", ref: { card: kind }, disabled: reason });

/** Every task of the screen; the ones that depend on the wallet carry its state. */
function tasks(state: SessionState): Suggestion[] {
  switch (state.view) {
    case "user": {
      const called = state.loans.filter((l) => l.state === "called" || l.state === "liquidatable");
      const none = "You have no open loan";
      return [
        card("Get verified and receive LTL", "verify"),
        state.holder && state.hasCollateral ? card("Borrow against my LTL", "quote") : off("Borrow against my LTL", "quote", "Get verified first"),
        ...(state.loans.length ? state.loans.map((l) => card(`Pay loan ${tag(l.id)}`, "loan", l.id, "pay")) : [off("Pay a loan", "loan", none, "pay")]),
        ...(state.loans.length ? state.loans.map((l) => card(`Add collateral to loan ${tag(l.id)}`, "loan", l.id, "add")) : [off("Add collateral", "loan", none, "add")]),
        ...(called.length
          ? called.map((l) => card(l.state === "called" && l.callDeadline ? `Cure loan ${tag(l.id)} by ${date(l.callDeadline)}` : `Loan ${tag(l.id)} can be liquidated`, "loan", l.id, "cure"))
          : [off("Cure a called loan", "loan", "None of your loans was called", "cure")]),
        card("Show what my wallet holds", "assets"),
      ];
    }
    case "provider":
      return [
        card("Get test USDrf", "faucet"),
        state.hasStable ? card("Open a pool", "lend") : off("Open a pool", "lend", "Get test USDrf first"),
        ...(state.myPools.length ? state.myPools.map((id) => card(`Manage pool ${tag(id)}`, "pool", id)) : [off("Manage my pool", "pool", "Open a pool first")]),
        card("Show every pool", "pools"),
      ];
    case "issuer":
      return [card("Propose or apply a new price", "price"), card("Enable a holder (KYC)", "holders"), card("Mint LTL to a holder", "mint")];
    case "admin":
      return [card("Call or liquidate a loan", "risk"), card("Show every loan", "loans"), card("Propose or apply market settings", "settings"), card("Show the latest activity", "activity")];
  }
}

export function suggestions(state: SessionState): Suggestion[] {
  if (state.connected && state.networkId !== 0) return [{ id: "network", label: "Switch Lace to Preprod", kind: "notice" }];
  const wallet: Suggestion[] = state.connected ? []
    : state.installed ? [{ id: "connect", label: "Connect Lace", kind: "connect" }]
    : [{ id: "install", label: "Install Lace", kind: "link", href: LACE_URL }];
  if (!state.market) return wallet;
  return [...wallet, ...tasks(state)];
}
