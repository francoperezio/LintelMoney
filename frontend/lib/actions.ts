// The buttons of each screen: every task of its actor, always in the same order.
// A task the wallet cannot do yet stays visible, disabled, with the reason.
// Each one opens a card the browser draws with its own data.
import type { LoanState } from "./market";

export type View = "user" | "provider" | "issuer" | "admin";

export type CardKind =
  | "assets" | "faucet" | "verify" | "market" | "deposit" | "withdraw" | "borrow" | "loan"
  | "holders" | "mint" | "create" | "settings" | "price" | "risk" | "reserve" | "loans" | "activity";
/** A card in the thread; `id` names the loan, `fill` prefills its form. */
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
  /** The operator created the market's pool. */
  pool: boolean;
  /** The issuer enabled the wallet as holder. */
  holder: boolean;
  hasStable: boolean;
  hasCollateral: boolean;
  /** The wallet holds the market's share token. */
  hasShares: boolean;
  /** The wallet's own loans. */
  loans: { id: string; state: LoanState }[];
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
    case "user": {
      const none = "You have no open loan";
      const each = (label: string, key: string, open: (l: SessionState["loans"][number]) => boolean = () => true) => {
        const ls = state.loans.filter(open);
        const reason = state.loans.length ? "No loan is under the borrow limit" : none;
        return ls.length ? ls.map((l) => card(`${label} ${tag(l.id)}`, "loan", l.id, key)) : [off(label.replace(/ loan$/, " a loan"), "loan", reason, key)];
      };
      return [
        card("Get verified and receive tXAU", "verify"),
        !state.pool ? off("Borrow USDrf against tXAU", "borrow", noPool)
          : when(state.holder && state.hasCollateral, "Borrow USDrf against tXAU", "borrow", "Get verified first"),
        ...each("Repay loan", "repay"),
        ...each("Add collateral to loan", "add"),
        ...each("Take collateral from loan", "take", (l) => l.state === "healthy"),
        card("Show what my wallet holds", "assets"),
      ];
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
        card("Liquidate a loan", "risk"),
        when(state.pool, "Sync the rate and collect the fee", "reserve", noPool),
        card("Show every loan", "loans"),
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
