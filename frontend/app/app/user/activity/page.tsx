"use client";

import type { MarketSnapshot } from "../../../../lib/market";
import { Sheet, Top } from "../../ui";
import { Gate, MovementRows, useActivity } from "../shared";
import "../user.css";

/** Activity: the wallet's latest transactions, each opening its receipt. */
export default function Activity() {
  return (
    <>
      <Top title="Activity" />
      <Gate>{(s) => <Body s={s} />}</Gate>
    </>
  );
}

function Body({ s }: { s: MarketSnapshot }) {
  const list = useActivity(s, 30);
  return <Sheet className="l-wide"><MovementRows list={list} t={s.tokens.stable} empty="No movements yet. Borrow or receive dollars to start." /></Sheet>;
}
