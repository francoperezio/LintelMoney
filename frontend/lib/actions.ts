// The suggestions under the chat. They follow the screen and the state of the
// wallet and the market, never the model: the same state always shows the same
// suggestions. Each one opens a card the browser draws with its own data.
import type { LoanState } from "./market";

export type View = "user" | "provider" | "issuer" | "admin";

export type CardKind =
  | "assets" | "collateral" | "quote" | "review" | "verify" | "loan"
  | "pool" | "position" | "price" | "holders" | "settings" | "loans" | "risk" | "activity";
/** A card in the thread; `loan` names the loan for the cards about one. */
export type CardRef = { card: CardKind; loan?: string };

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
  /** True once a market is deployed (or the example data is on). */
  market: boolean;
  /** The issuer enabled the wallet as holder. */
  holder: boolean;
  hasCollateral: boolean;
  hasShares: boolean;
  /** The wallet's own loans. */
  loans: { id: string; state: LoanState }[];
};

export const LACE_URL = "https://www.lace.io";

const card = (label: string, kind: CardKind, loan?: string): Suggestion => ({ id: loan ? `${kind}:${loan}` : kind, label, kind: "card", ref: loan ? { card: kind, loan } : { card: kind } });
const tag = (id: string) => `${id.slice(0, 6)}…`;

function forUser(state: SessionState): Suggestion[] {
  if (!state.connected) return [card("See what a loan would cost", "quote")];
  const urgent = state.loans.filter((loan) => loan.state !== "healthy");
  const calm = state.loans.filter((loan) => loan.state === "healthy");
  return [
    ...urgent.map((loan) => card(`Loan ${tag(loan.id)} needs attention: what can I do?`, "loan", loan.id)),
    ...(state.holder ? [] : [card("Get verified to borrow", "verify")]),
    ...(state.holder && state.hasCollateral ? [card("Borrow against my STKY-APT", "quote")] : []),
    ...calm.map((loan) => card(`How is loan ${tag(loan.id)} doing?`, "loan", loan.id)),
    card("Show what my wallet holds", "assets"),
  ];
}

const FOR_VIEW: Record<View, (state: SessionState) => Suggestion[]> = {
  user: forUser,
  provider: (state) => [
    card("How is the pool doing?", "pool"),
    ...(state.connected ? [card(state.hasShares ? "What is my position worth?" : "What would I earn by lending?", "position")] : []),
  ],
  issuer: () => [card("Show the current and the pending price", "price"), card("Who can hold STKY-APT?", "holders")],
  admin: () => [
    card("Which loans can be called or liquidated?", "risk"),
    card("Show every loan", "loans"),
    card("Show the market settings", "settings"),
    card("Show the latest activity", "activity"),
  ],
};

export function suggestions(state: SessionState): Suggestion[] {
  if (state.connected && state.networkId !== 0) return [{ id: "network", label: "Switch Lace to Preprod", kind: "notice" }];
  const wallet: Suggestion[] = state.connected ? []
    : state.installed ? [{ id: "connect", label: "Connect Lace", kind: "connect" }]
    : [{ id: "install", label: "Install Lace", kind: "link", href: LACE_URL }];
  if (!state.market) return [{ id: "demo", label: "See this screen with example data", kind: "link", href: "?demo=1" }, ...wallet];
  return [...FOR_VIEW[state.view](state), ...wallet];
}
