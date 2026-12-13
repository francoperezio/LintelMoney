"use client";

import { useEffect, useState, type ReactNode } from "react";

import type { MarketSnapshot } from "../../../lib/market";
import { useApp } from "../shell";
import { Empty, Notice } from "../ui";

/** Renders the issuer screens from a live snapshot; with no market or a read error, only that. Read-only views need no wallet. */
export function IssuerGate({ children }: { children: (s: MarketSnapshot) => ReactNode }) {
  const { market } = useApp();
  if (market.status === "none") return <Empty title="No market on preprod yet">The deployment file has no market, so there is nothing to read.</Empty>;
  if (market.status === "error") return <Notice tone="bad" title="The market could not be read">{market.reason}</Notice>;
  return <>{children(market.snapshot)}</>;
}

/** A callback ref and its element's content width, for the drawings. */
export function useWidth(): [(el: HTMLDivElement | null) => void, number] {
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, width];
}
