// The buttons of each screen: every task of its actor, always in the same order.
// A task the wallet cannot do yet stays visible, disabled, with the reason.
// Each one opens a card the browser draws with its own data.

/** `user`: whoever sends money: from an allowance, their own line, or a line they open to send. */
export type View = "user" | "provider" | "issuer" | "admin";

export type CardKind =
  | "assets" | "faucet" | "verify" | "deposit" | "withdraw"
  | "send" | "manage" | "line" | "cards" | "repay" | "collateral" | "close"
  | "holders" | "asset" | "mint" | "transfer" | "create" | "settings" | "price" | "risk" | "reserve";
/** A card a task opens; `id` names the line, `ix` a card on it, `fill` prefills its form, `market` the market it acts on (index of `marketsOf`, default the first). */
export type CardRef = { card: CardKind; id?: string; ix?: number; fill?: Record<string, string>; market?: number };

export type Suggestion =
  | { id: string; label: string; kind: "connect" }
  | { id: string; label: string; kind: "link"; href: string }
  | { id: string; label: string; kind: "notice" }
  | { id: string; label: string; kind: "card"; ref: CardRef; disabled?: string; note?: string; primary?: boolean; quiet?: boolean };

export type SessionState = {
  view: View;
  installed: boolean;
  connected: boolean;
  /** CIP-30 network id: 0 is a testnet, 1 is mainnet. */
  networkId: number | null;
  /** True once deployments/preprod.json has a market. */
  market: boolean;
  /** The operator created the market's pool (on the Liquidity screen: any market's). */
  pool: boolean;
  /** The issuer enabled the wallet as holder. */
  holder: boolean;
  /** The wallet's payment key is the issuer's. */
  issuer: boolean;
  /** Every asset of the issuer, by unit and ticker. */
  assets: { unit: string; ticker: string }[];
  hasStable: boolean;
  hasCollateral: boolean;
  /** The wallet holds the market's share token (on the Liquidity screen: any market's). */
  hasShares: boolean;
  /** The collateral's ticker and how much of it the wallet holds, as shown. */
  ticker: string;
  free: string;
  /** How many lines the wallet owns, on any market. */
  lines: number;
  /** What its lines owe in total, as shown; null when nothing is owed. */
  owed: string | null;
};

export const LACE_URL = "https://www.lace.io";
/** `max_cards` of math.ak; the library checks it again when it builds. */
export const MAX_CARDS = 8;

type CardTask = Extract<Suggestion, { kind: "card" }>;
const card = (label: string, kind: CardKind, id?: string, key: string = kind): CardTask => ({ id: id ? `${key}:${id}` : key, label, kind: "card", ref: id ? { card: kind, id } : { card: kind } });
const off = (label: string, kind: CardKind, reason: string, key: string = kind): CardTask => ({ id: key, label, kind: "card", ref: { card: kind }, disabled: reason });
const when = (ok: boolean, label: string, kind: CardKind, reason: string) => (ok ? card(label, kind) : off(label, kind, reason));

const noPool = "The operator has not created the market yet";
export const NOT_ISSUER = "Connect the issuer wallet";

/** Send money always; Repay only while the wallet's lines owe; managing them and getting test assets are secondary. */
function userTasks(state: SessionState): Suggestion[] {
  const n = state.lines;
  return [
    { ...when(state.pool, "Send money", "send", noPool), primary: true },
    ...(state.owed ? [{ ...card("Repay", "repay"), note: `${state.owed} owed`, primary: false }] : []),
    ...(n ? [{ ...card(n === 1 ? "Manage my line" : "Manage my lines", "manage"), note: `${n} line${n === 1 ? "" : "s"}`, quiet: true }] : []),
    { ...card("Get test assets", "verify"), quiet: true },
  ];
}

/** Every task of the screen; the ones that depend on the wallet carry its state. */
function tasks(state: SessionState): Suggestion[] {
  switch (state.view) {
    case "user":
      return userTasks(state);
    case "provider":
      // The faucet is the quiet "+" beside the balance; Deposit and Withdraw are the two pills.
      return [
        { ...card("Get test USDrf", "faucet"), quiet: true },
        { ...(!state.pool ? off("Deposit", "deposit", noPool) : when(state.hasStable, "Deposit", "deposit", "Get test USDrf first")), primary: true },
        when(state.hasShares, "Withdraw", "withdraw", "You hold no shares of any market"),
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
      // Manage market has no task grid: its buttons sit on each market (app/app/manage.tsx).
      return [];
  }
}

/** No wallet or the wrong network: only the way out of it. Otherwise every task of the screen. */
export function suggestions(state: SessionState): Suggestion[] {
  if (!state.connected) return state.installed ? [{ id: "connect", label: "Connect Lace", kind: "connect" }] : [{ id: "install", label: "Install Lace", kind: "link", href: LACE_URL }];
  if (state.networkId !== 0) return [{ id: "network", label: "Switch Lace to Preprod", kind: "notice" }];
  return state.market ? tasks(state) : [];
}
