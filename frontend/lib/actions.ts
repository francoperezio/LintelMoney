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
  | { id: string; label: string; kind: "card"; ref: CardRef; disabled?: string; note?: string; primary?: boolean };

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
  /** The collateral's ticker and how much of it the wallet holds, as shown. */
  ticker: string;
  free: string;
  /** The line the wallet owns, its numbers as shown. `takeOut`: collateral it can take and keep the limit. */
  line: { id: string; state: LineState; debt: boolean; owed: string; limit: string; cards: number; takeOut: string } | null;
  /** The cards the wallet holds, on any line. */
  cards: { id: string; ix: number; frozen: boolean; available: boolean }[];
};

export const LACE_URL = "https://www.lace.io";
/** `max_cards` of math.ak; the library checks it again when it builds. */
export const MAX_CARDS = 8;

const card = (label: string, kind: CardKind, id?: string, key: string = kind): Suggestion => ({ id: id ? `${key}:${id}` : key, label, kind: "card", ref: id ? { card: kind, id } : { card: kind } });
const tag = (id: string) => `${id.slice(0, 6)}…`;
const off = (label: string, kind: CardKind, reason: string, key: string = kind): Suggestion => ({ id: key, label, kind: "card", ref: { card: kind }, disabled: reason });
const when = (ok: boolean, label: string, kind: CardKind, reason: string) => (ok ? card(label, kind) : off(label, kind, reason));

/** Every task of the screen; the ones that depend on the wallet carry its state. */
function tasks(state: SessionState): Suggestion[] {
  const noPool = "The operator has not created the market yet";
  switch (state.view) {
    case "family": {
      const l = state.line, x = state.ticker;
      if (!l) return [
        card(`Get verified and receive ${x}`, "verify"),
        when(state.pool, "Plan a line: what to lock", "plan", noPool),
        !state.pool ? off("Open a line with cards", "open", noPool)
          : when(state.holder && state.hasCollateral, "Open a line with cards", "open", "Get verified first"),
      ];
      const task = (key: string, label: string, kind: CardKind, note: string, reason: string | false, fill?: Record<string, string>): Extract<Suggestion, { kind: "card" }> =>
        ({ id: key, label, kind: "card", ref: { card: kind, id: l.id, ...(fill && { fill }) }, ...(reason ? { disabled: reason } : { note }) });
      return [
        { ...task("repay", "Repay", "repay", `${l.owed} owed`, !l.debt && "Nothing owed"), primary: l.debt },
        task("cards", "Give a card", "cards", `${l.cards} of ${MAX_CARDS} used`, l.cards >= MAX_CARDS && `${MAX_CARDS} cards at most`, { give: "1" }),
        task("collateral", `Lock more ${x}`, "collateral", `${state.free} free in your wallet`, !state.hasCollateral && `No ${x} in your wallet`),
        task("take", `Take out ${x}`, "collateral", `up to ${l.takeOut} and keep the limit`, l.takeOut === "0" && "All of it backs the limit", { take: l.takeOut }),
        task("limit", "Change the limit", "cards", `now ${l.limit}`, false),
        task("close", "Close the line", "close", `your ${x} comes back`, l.debt && "Repay everything first"),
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
