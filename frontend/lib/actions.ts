// The buttons of each screen: every task of its actor, always in the same order.
// A task the wallet cannot do yet stays visible, disabled, with the reason.
// Each one opens a card the browser draws with its own data.
import type { LineState } from "./market";

/** `user`: whoever owns a line, holds cards on one, or both. */
export type View = "user" | "provider" | "issuer" | "admin";

export type CardKind =
  | "assets" | "faucet" | "market" | "deposit" | "withdraw"
  | "plan" | "open" | "line" | "cards" | "repay" | "collateral" | "close" | "pay"
  | "holders" | "asset" | "mint" | "transfer" | "create" | "settings" | "price" | "risk" | "reserve" | "lines" | "activity";
/** A card a task opens; `id` names the line, `ix` a card on it, `fill` prefills its form. */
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
  /** The wallet's payment key is the issuer's. */
  issuer: boolean;
  /** Every asset of the issuer, by unit and ticker. */
  assets: { unit: string; ticker: string }[];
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

const noPool = "The operator has not created the market yet";
export const NOT_ISSUER = "Connect the issuer wallet";

/** The line the wallet owns: open one, or run it. */
function lineTasks(state: SessionState): Suggestion[] {
  const l = state.line, x = state.ticker;
  if (!l) return [
    // ponytail: one task; the plan is step 1 and its button opens step 2, the "open" panel
    when(state.pool, "Open a line", "plan", noPool),
  ];
  const task = (key: string, label: string, kind: CardKind, note: string, reason: string | false, fill?: Record<string, string>): Extract<Suggestion, { kind: "card" }> =>
    ({ id: key, label, kind: "card", ref: { card: kind, id: l.id, ...(fill && { fill }) }, ...(reason ? { disabled: reason } : { note }) });
  return [
    { ...task("repay", "Repay", "repay", `${l.owed} owed`, !l.debt && "Nothing owed"), primary: l.debt },
    task("cards", "Give an allowance", "cards", `${l.cards} of ${MAX_CARDS} used`, l.cards >= MAX_CARDS && `${MAX_CARDS} allowances at most`, { give: "1" }),
    task("collateral", `Lock more ${x}`, "collateral", `${state.free} free in your wallet`, !state.hasCollateral && `No ${x} in your wallet`),
    task("take", `Take out ${x}`, "collateral", `up to ${l.takeOut} and keep the limit`, l.takeOut === "0" && "All of it backs the limit", { take: l.takeOut }),
    task("limit", "Change the limit", "cards", `now ${l.limit}`, false),
    task("close", "Close the line", "close", `your ${x} comes back`, l.debt && "Repay everything first"),
  ];
}

/** The allowances the wallet holds: one pay task each. */
function payTasks(state: SessionState): Suggestion[] {
  if (!state.cards.length) return state.line ? [] : [off("Pay with my allowance", "pay", "No allowance for this wallet yet: send your address (Settings, Copy my address) to the line owner")]; // an owner without an allowance needs no pay button
  return state.cards.map((c) => {
    const s: Suggestion = { id: `pay:${c.id}:${c.ix}`, label: `Pay with allowance ${c.ix + 1} of line ${tag(c.id)}`, kind: "card", ref: { card: "pay", id: c.id, ix: c.ix } };
    return c.frozen ? { ...s, disabled: "The owner froze this allowance" } : !c.available ? { ...s, disabled: "Nothing left to spend right now" } : s;
  });
}

/** Every task of the screen; the ones that depend on the wallet carry its state. */
function tasks(state: SessionState): Suggestion[] {
  switch (state.view) {
    case "user":
      return [...lineTasks(state), ...payTasks(state)];
    case "provider":
      return [
        card("Get test USDrf", "faucet"),
        !state.pool ? off("Deposit USDrf", "deposit", noPool) : when(state.hasStable, "Deposit USDrf", "deposit", "Get test USDrf first"),
        when(state.hasShares, "Withdraw my USDrf", "withdraw", "You hold no shares of the market"),
        when(state.pool, "Show the market: share value and APY", "market", noPool),
      ];
    case "issuer": {
      // Every task stays visible; only the issuer's key may run them.
      const all = [
        card("Create an asset", "asset"),
        card("Enable a holder (KYC)", "holders"),
        ...state.assets.flatMap((a) => [card(`Mint ${a.ticker}`, "mint", a.unit), card(`Transfer ${a.ticker}`, "transfer", a.unit)]),
      ];
      return state.issuer ? all : all.map((s) => ({ ...s, disabled: NOT_ISSUER }) as Suggestion);
    }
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

/** No wallet or the wrong network: only the way out of it. Otherwise every task of the screen. */
export function suggestions(state: SessionState): Suggestion[] {
  if (!state.connected) return state.installed ? [{ id: "connect", label: "Connect Lace", kind: "connect" }] : [{ id: "install", label: "Install Lace", kind: "link", href: LACE_URL }];
  if (state.networkId !== 0) return [{ id: "network", label: "Switch Lace to Preprod", kind: "notice" }];
  return state.market ? tasks(state) : [];
}
