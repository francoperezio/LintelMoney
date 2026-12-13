"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { dateLocale, getLang, t } from "../../../../lib/i18n";
import { summarize, type Chart } from "../../../../lib/issuer";
import type { MarketSnapshot } from "../../../../lib/market";
import { Dots } from "../../shell";
import { Bars, Series } from "../../ui/drawings";
import { Tech, Top } from "../../ui";
import { AskForm, IssuerGate, Suggestions, useWidth } from "../gate";
import "../issuer.css";

type Turn = { id: number; question: string } & ({ status: "busy" } | { status: "ok"; answer: string; chart: Chart | null } | { status: "error"; reason: string });

/** Ask your data: a question about today's figures, answered by a model from the snapshot summary alone. */
export default function Ask() {
  return <Suspense><IssuerGate>{(s) => <Chat s={s} />}</IssuerGate></Suspense>;
}

function Chat({ s }: { s: MarketSnapshot }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const first = useSearchParams().get("q"), asked = useRef(false);
  const busy = turns.some((x) => x.status === "busy");

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const id = Date.now();
    setTurns((ts) => [...ts, { id, question: q, status: "busy" }]);
    const r = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, data: summarize(s), lang: getLang() }) }).catch(() => null);
    const body = (await r?.json().catch(() => null)) as { answer?: string; chart?: Chart | null; reason?: string } | null;
    const next: Turn = r?.ok && body?.answer ? { id, question: q, status: "ok", answer: body.answer, chart: body.chart ?? null }
      : { id, question: q, status: "error", reason: body?.reason ?? "The assistant did not answer" };
    setTurns((ts) => ts.map((x) => (x.id === id ? next : x)));
  }
  // A question handed over by the Panel (?q=) is asked once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (first && !asked.current) { asked.current = true; void ask(first); } }, [first]);

  return (
    <>
      <Top back="/app/issuer" title={t("Your data")} />
      {turns.length === 0 && (
        <div className="i-bubble ai">
          <p>{t("Ask about your tokens in Lintel today: supply, what is locked in loans, what is borrowed against it, and the state of the lines.")}</p>
          <Suggestions onAsk={(q) => void ask(q)} disabled={busy} />
        </div>
      )}
      <ol className="i-chat" aria-live="polite">
        {turns.map((x) => (
          <li key={x.id}>
            <p className="i-bubble me">{x.question}</p>
            {x.status === "busy" && <p className="i-bubble ai" role="status">{t("Reading the figures")}<Dots /></p>}
            {x.status === "error" && <p className="i-bubble ai err" role="alert">{t(x.reason)}</p>}
            {x.status === "ok" && <Answer answer={x.answer} chart={x.chart} />}
          </li>
        ))}
      </ol>
      <Tech label={t("Where does it come from?")} rows={[
        [t("Source"), t("Chain reads on Cardano Preprod")],
        [t("As of"), new Date(s.asOf).toLocaleString(dateLocale(), { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC"],
        [t("Covers"), t("Current figures only; no history is stored")],
        [t("Sent to the model"), t("Supply, locked, borrowed, lines by state and price per asset")],
      ]} />
      <div className="l-foot i-askfoot"><AskForm base onAsk={(q) => void ask(q)} disabled={busy} placeholder={turns.length ? t("Ask something else") : t("Ask a question")} /></div>
    </>
  );
}

function Answer({ answer, chart }: { answer: string; chart: Chart | null }) {
  const [ref, width] = useWidth();
  return (
    <div className="i-bubble ai">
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
