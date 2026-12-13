"use client";

import { useState, type FormEvent } from "react";

import { summarize, type Chart } from "../../../../lib/issuer";
import type { MarketSnapshot } from "../../../../lib/market";
import { Dots } from "../../shell";
import { Bars, Series } from "../../ui/drawings";
import { Chips, Notice, Sheet, Tech, Top } from "../../ui";
import { IssuerGate, useWidth } from "../gate";
import "../issuer.css";

type Turn = { id: number; question: string } & ({ status: "busy" } | { status: "ok"; answer: string; chart: Chart | null } | { status: "error"; reason: string });

const SUGGESTIONS = [
  "What share of each token is locked in loans?",
  "How much USDrf is borrowed against each asset?",
  "How many lines are near liquidation?",
];

/** Ask your data: a question about today's figures, answered by a model from the snapshot summary alone. */
export default function Ask() {
  return <IssuerGate>{(s) => <Chat s={s} />}</IssuerGate>;
}

function Chat({ s }: { s: MarketSnapshot }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const busy = turns.some((t) => t.status === "busy");

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const id = Date.now();
    setText("");
    setTurns((ts) => [...ts, { id, question: q, status: "busy" }]);
    const r = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, data: summarize(s) }) }).catch(() => null);
    const body = (await r?.json().catch(() => null)) as { answer?: string; chart?: Chart | null; reason?: string } | null;
    const next: Turn = r?.ok && body?.answer ? { id, question: q, status: "ok", answer: body.answer, chart: body.chart ?? null }
      : { id, question: q, status: "error", reason: body?.reason ?? "The assistant did not answer" };
    setTurns((ts) => ts.map((t) => (t.id === id ? next : t)));
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void ask(text); };

  return (
    <>
      <Top back="/app/issuer" eyebrow="Issuer" title="Ask your data" />
      <Sheet>
        {turns.length === 0 && <p className="l-p">Ask about your tokens in Lintel today: supply, what is locked in loans, what is borrowed against it, and the state of the lines.</p>}
        <ol className="i-chat" aria-live="polite">
          {turns.map((t) => (
            <li key={t.id}>
              <p className="i-bubble me">{t.question}</p>
              {t.status === "busy" && <p className="i-bubble" role="status">Reading the figures<Dots /></p>}
              {t.status === "error" && <Notice tone="bad">{t.reason}</Notice>}
              {t.status === "ok" && <Answer answer={t.answer} chart={t.chart} />}
            </li>
          ))}
        </ol>
        <Chips label="Suggested questions" options={SUGGESTIONS.map((q) => ({ value: q, label: q }))} onPick={(q) => void ask(q)} />
        <form className="i-ask" onSubmit={submit}>
          <label htmlFor="i-q" className="l-sr">Your question</label>
          <input id="i-q" value={text} maxLength={500} autoComplete="off" placeholder="Ask a question" onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="l-btn sm" disabled={busy || !text.trim()}>Ask</button>
        </form>
      </Sheet>
      <Tech label="Where this data comes from" rows={[
        ["Source", "Chain reads on Cardano Preprod"],
        ["As of", new Date(s.asOf).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC"],
        ["Covers", "Current figures only; no history is stored"],
        ["Sent to the model", "Supply, locked, borrowed, lines by state and price per asset"],
      ]} />
    </>
  );
}

function Answer({ answer, chart }: { answer: string; chart: Chart | null }) {
  const [ref, width] = useWidth();
  return (
    <div className="i-bubble">
      <p>{answer}</p>
      {chart && (
        <div ref={ref} className="i-chart">
          <p className="l-label">{chart.title}{chart.unit && ` (${chart.unit})`}</p>
          {width > 0 && (chart.kind === "bars"
            ? <Bars width={width} values={chart.values} labels={chart.labels} title={chart.title} />
            : <Series width={width} values={chart.values} axes={[chart.labels[0] ?? "", chart.labels.at(-1) ?? ""]} unit={chart.unit} />)}
        </div>
      )}
    </div>
  );
}
