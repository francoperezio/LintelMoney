// The suggestions under the chat. They follow the screen and the state of the
// wallet and the market, never the model: the same state always shows the same
// suggestions. Each one opens a card the browser draws with its own data.
import type { LoanState } from "./market";

export type View = "user" | "provider" | "issuer" | "admin";

export type CardKind =
  | "assets" | "faucet" | "verify" | "lend" | "pools" | "pool" | "quote" | "collateral" | "review" | "loan"
  | "price" | "holders" | "settings" | "loans" | "risk" | "activity";
/** A card in the thread; `id` names the pool or loan, `fill` prefills its form (from the chat). */
export type CardRef = { card: CardKind; id?: string; fill?: Record<string, string> };

export type Suggestion =
  | { id: string; label: string; kind: "connect" }
  | { id: string; label: string; kind: "link"; href: string }
  | { id: string; label: string; kind: "notice" }
  | { id: string; label: string; kind: "card"; ref: CardRef };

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
  /** The wallet's own loans. */
  loans: { id: string; state: LoanState; callDeadline: number | null }[];
};

export const LACE_URL = "https://www.lace.io";

const card = (label: string, kind: CardKind, id?: string, key: string = kind): Suggestion => ({ id: id ? `${key}:${id}` : key, label, kind: "card", ref: id ? { card: kind, id } : { card: kind } });
const tag = (id: string) => `${id.slice(0, 6)}…`;
const date = (ms: number) => new Date(ms).toLocaleDateString("en", { dateStyle: "medium", timeZone: "UTC" });

/** What the wallet can do on its screen: a called loan first, then the next step with what it holds. */
function forWallet(state: SessionState): Suggestion[] {
  if (state.view === "provider") return [state.hasStable ? card("Open a pool", "lend") : card("Get test USDrf", "faucet")];
  if (state.view !== "user") return [];
  const urgent = state.loans.filter((l) => l.state === "called" || l.state === "liquidatable");
  const calm = state.loans.filter((l) => !urgent.includes(l));
  return [
    ...urgent.map((l) => card(l.state === "called" && l.callDeadline ? `Loan ${tag(l.id)} was called: cure it by ${date(l.callDeadline)}` : `Loan ${tag(l.id)} can be liquidated`, "loan", l.id)),
    state.hasCollateral && state.holder ? card("Borrow against my LTL", "quote") : card("Get verified and receive LTL", "verify"),
    ...calm.flatMap((l) => [card(`Pay loan ${tag(l.id)}`, "loan", l.id, "pay"), card(`Add collateral to loan ${tag(l.id)}`, "loan", l.id, "add")]),
  ];
}

// The tasks of each screen that need no wallet state.
const FOR_VIEW: Record<View, Suggestion[]> = {
  user: [card("Show what my wallet holds", "assets")],
  provider: [card("Show every pool and manage mine", "pools")],
  issuer: [card("Propose or apply a new price", "price"), card("Enable a holder (KYC)", "holders")],
  admin: [card("Call or liquidate a loan", "risk"), card("Show every loan", "loans"), card("Change the market settings", "settings"), card("Show the latest activity", "activity")],
};

export function suggestions(state: SessionState): Suggestion[] {
  if (state.connected && state.networkId !== 0) return [{ id: "network", label: "Switch Lace to Preprod", kind: "notice" }];
  const wallet: Suggestion[] = state.connected ? []
    : state.installed ? [{ id: "connect", label: "Connect Lace", kind: "connect" }]
    : [{ id: "install", label: "Install Lace", kind: "link", href: LACE_URL }];
  if (!state.market) return wallet;
  return [...(state.connected ? forWallet(state) : []), ...FOR_VIEW[state.view], ...wallet];
}
