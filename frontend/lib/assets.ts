// What a wallet holds, in a shape the screen can show. Pure: no wallet, no network.

import { t } from "./i18n";

/** An asset as a CIP-30 wallet reports it (Mesh `Asset`). */
export type Asset = { unit: string; quantity: string };

export type Holding = {
  unit: string;
  /** Empty for ada. */
  policyId: string;
  name: string;
  quantity: bigint;
  /** The quantity as people read it: "1,250.5" for ada, whole units for tokens. */
  display: string;
};

const POLICY_HEX = 56;

function hexToText(hex: string): string {
  const bytes = hex.match(/../g)?.map((b) => parseInt(b, 16)) ?? [];
  const text = new TextDecoder().decode(new Uint8Array(bytes));
  // A name that is not printable text is shown as its hex.
  return /^[\x20-\x7e]+$/.test(text) ? text : hex;
}

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** A whole number of base units as a decimal string with `decimals` places. */
export function formatUnits(quantity: bigint, decimals: number): string {
  const digits = quantity.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = decimals > 0 ? digits.slice(-decimals).replace(/0+$/, "") : "";
  return fraction ? `${group(whole)}.${fraction}` : group(whole);
}

/** `formatUnits` cut (not rounded) to at most `places` decimals: "600", not "600.001334". */
export function formatShort(quantity: bigint, decimals: number, places = 2): string {
  const cut = decimals > places ? 10n ** BigInt(decimals - places) : 1n;
  return formatUnits((quantity / cut) * cut, decimals);
}

export function toHolding(asset: Asset): Holding {
  const quantity = BigInt(asset.quantity);
  if (asset.unit === "lovelace") {
    return { unit: "lovelace", policyId: "", name: "ADA", quantity, display: formatUnits(quantity, 6) };
  }
  // Tokens show in base units here; the assets card reformats the market's two with their decimals.
  return {
    unit: asset.unit,
    policyId: asset.unit.slice(0, POLICY_HEX),
    name: hexToText(asset.unit.slice(POLICY_HEX)) || t("(no name)"),
    quantity,
    display: formatUnits(quantity, 0),
  };
}

/** Ada first, then tokens by name. */
export function toHoldings(assets: Asset[]): Holding[] {
  return assets
    .map(toHolding)
    .sort((a, b) => (a.policyId === "" ? -1 : b.policyId === "" ? 1 : a.name.localeCompare(b.name)));
}

/** Only what the market knows (ada and the given units): any other token in the wallet is never shown. */
export function marketHoldings(holdings: Holding[], units: string[]): Holding[] {
  return holdings.filter((h) => h.unit === "lovelace" || units.includes(h.unit));
}

export function short(value: string, head = 10, tail = 6): string {
  return value.length <= head + tail + 1 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/** "20,000.5" as base units with `decimals` places; null when it is not an amount. */
export function parseUnits(text: string, decimals: number): bigint | null {
  const [whole, fraction = ""] = text.replace(/[,\s]/g, "").split(".");
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || fraction.length > decimals) return null;
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
}
