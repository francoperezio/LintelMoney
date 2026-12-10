// The actions recommended under the thread. They follow the state of the
// wallet, never the model: the same state always shows the same chips.
import type { Holding } from "./assets";

export type ActionKind = "lend" | "borrow" | "repay" | "faucet";

export type Chip =
  | { id: string; label: string; kind: "connect" }
  | { id: string; label: string; kind: "link"; href: string }
  | { id: string; label: string; kind: "notice" }
  | { id: string; label: string; kind: "assets" }
  | { id: string; label: string; kind: "asset"; unit: string }
  | { id: string; label: string; kind: "action"; action: ActionKind; soon: boolean };

export type WalletState = {
  installed: boolean;
  connected: boolean;
  /** CIP-30 network id: 0 is a testnet, 1 is mainnet. */
  networkId: number | null;
  holdings: Holding[];
  /** True once a market is deployed and the protocol actions can run. */
  marketLive: boolean;
};

export const LACE_URL = "https://www.lace.io";

export function recommendedActions(state: WalletState): Chip[] {
  if (!state.connected) {
    return state.installed
      ? [{ id: "connect", label: "Connect Lace", kind: "connect" }]
      : [{ id: "install", label: "Install Lace", kind: "link", href: LACE_URL }];
  }
  if (state.networkId !== 0) {
    return [{ id: "network", label: "Switch Lace to Preprod", kind: "notice" }];
  }
  const soon = !state.marketLive;
  const action = (action: ActionKind, label: string): Chip => ({ id: action, label, kind: "action", action, soon });
  const show: Chip = { id: "assets", label: "Show my assets", kind: "assets" };
  const token = state.holdings.find((h) => h.policyId !== "");
  if (!token) return [show, action("faucet", "Get test tokens")];
  return [
    show,
    { id: "asset", label: `What can I borrow against ${token.name}?`, kind: "asset", unit: token.unit },
    action("lend", "Lend"),
    action("borrow", "Borrow"),
    action("repay", "Repay"),
  ];
}
