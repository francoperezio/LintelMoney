// The buttons of each screen: every task of its actor, always in the same order.
// A task the wallet cannot do yet stays visible, disabled, with the reason.
// Each one opens a card the browser draws with its own data.
import type { LineState } from "./market";

/** `family`: the line's owner. `card`: a family member who holds a card. */
export type View = "family" | "card" | "provider" | "issuer" | "admin";

export type CardKind =
  | "assets" | "faucet" | "verify" | "market" | "deposit" | "withdraw"
  | "plan" | "open" | "line" | "cards" | "repay" | "collateral" | "close" | "pay"
  | "holders" | "mint" | "create" | "settings" | "price" | "risk" | "reserve" | "lines" | "activity";
/** A card in the thread; `id` names the line, `ix` a card on it, `fill` prefills its form. */
export type CardRef = { card: CardKind; id?: string; ix?: number; fill?: Record<string, string> };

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
  /** The operator created the market's pool. */
  pool: boolean;
  /** The issuer enabled the wallet as holder. */
  holder: boolean;
  hasStable: boolean;
  hasCollateral: boolean;
  /** The wallet holds the market's share token. */
  hasShares: boolean;
  /** The lines the wallet owns. */
  lines: { id: string; state: LineState; debt: boolean }[];
  /** The cards the wallet holds, on any line. */
  cards: { id: string; ix: number; frozen: boolean; available: boolean }[];
};

export const LACE_URL = "https://www.lace.io";

const card = (label: string, kind: CardKind, id?: string, key: string = kind): Suggestion => ({ id: id ? `${key}:${id}` : key, label, kind: "card", ref: id ? { card: kind, id } : { card: kind } });
const tag = (id: string) => `${id.slice(0, 6)}…`;
const off = (label: string, kind: CardKind, reason: string, key: string = kind): Suggestion => ({ id: key, label, kind: "card", ref: { card: kind }, disabled: reason });
const when = (ok: boolean, label: string, kind: CardKind, reason: string) => (ok ? card(label, kind) : off(label, kind, reason));

/** Every task of the screen; the ones that depend on the wallet carry its state. */
function tasks(state: SessionState): Suggestion[] {
  const noPool = "The operator has not created the market yet";
  switch (state.view) {
    case "family": {
      // One button per line the wallet owns; with none, one disabled button that says so.
      const each = (label: string, kind: CardKind, ok: (l: SessionState["lines"][number]) => boolean = () => true, why = "") => {
        const ls = state.lines.filter(ok);
        const reason = state.lines.length ? why : "You have no open line";
        return ls.length ? ls.map((l) => card(`${label} ${tag(l.id)}`, kind, l.id)) : [off(label.replace(/ line$/, " a line"), kind, reason)];
      };
      return [
        card("Get verified and receive tXAU", "verify"),
        when(state.pool, "Plan a line: what to lock", "plan", noPool),
        !state.pool ? off("Open a line with cards", "open", noPool)
          : when(state.holder && state.hasCollateral, "Open a line with cards", "open", "Get verified first"),
        ...each("See line", "line"),
        ...each("Manage the cards of line", "cards"),
        ...each("Repay line", "repay", (l) => l.debt, "Nothing to repay"),
        ...each("Add or take collateral on line", "collateral"),
        ...each("Close line", "close", (l) => !l.debt, "Repay the whole debt first"),
        card("Show what my wallet holds", "assets"),
      ];
    }
    case "card": {
      if (!state.cards.length) return [off("Pay with my card", "pay", "No card for this wallet yet: send your address (Settings, Copy my address) to the line owner")];
      return state.cards.map((c) => {
        const s: Suggestion = { id: `pay:${c.id}:${c.ix}`, label: `Pay with card ${c.ix + 1} of line ${tag(c.id)}`, kind: "card", ref: { card: "pay", id: c.id, ix: c.ix } };
        return c.frozen ? { ...s, disabled: "The owner froze this card" } : !c.available ? { ...s, disabled: "Nothing left to spend right now" } : s;
      });
    }
    case "provider":
      return [
        card("Get test USDrf", "faucet"),
        !state.pool ? off("Deposit USDrf", "deposit", noPool) : when(state.hasStable, "Deposit USDrf", "deposit", "Get test USDrf first"),
        when(state.hasShares, "Withdraw my USDrf", "withdraw", "You hold no shares of the market"),
        when(state.pool, "Show the market: share value and APY", "market", noPool),
      ];
    case "issuer":
      return [card("Enable a holder (KYC)", "holders"), card("Mint tXAU to a holder", "mint")];
    case "admin":
      return [
        when(!state.pool, "Create the market", "create", "The market is already created"),
        card("Change the rate or the risk settings", "settings"),
        card("Update the mock price", "price"),
        card("Liquidate a line", "risk"),
        when(state.pool, "Sync the rate and collect the fee", "reserve", noPool),
        card("Show every line", "lines"),
        card("Show the latest activity", "activity"),
      ];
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
