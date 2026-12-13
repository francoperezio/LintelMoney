import { anthropic } from "@ai-sdk/anthropic";
import { xai } from "@ai-sdk/xai";
import { generateText, jsonSchema, Output } from "ai";

import { chartOf, sanitizeAsk } from "../../../lib/issuer";
import { overLimit } from "../../../lib/limit";

// "Ask your data" for the issuer: one question about the current snapshot, answered by Anthropic directly, xAI when Anthropic fails.
// The client builds the summary, so sanitizeAsk keeps only numbers and short strings before the model sees it.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Direct keys, no gateway: its free tier has no Sonnet and BYOK needs paid credits.
const MODELS = [
  process.env.ANTHROPIC_API_KEY && anthropic("claude-sonnet-5-5"),
  process.env.XAI_API_KEY && xai("grok-4.7"),
].filter((m) => !!m);

// The answer's language and the word for "allowance" in it.
const TONGUE = { es: ["Spanish", ' (in Spanish "asignación", never "tarjeta" or "familia")'], pt: ["Brazilian Portuguese", ' (in Portuguese "cota", never "cartão" or "família")'] } as const;

const system = (lang?: "es" | "pt") => `You answer an asset issuer's questions about its tokens in Lintel, a lending market on Cardano Preprod.
Answer only from the JSON data in the user message. It holds current figures as of "asOf": per asset the supply, the amount locked in loan vaults (locked, lockedPct), the USDrf borrowed against it, the holders with a loan, lines by state (healthy, watch = spending stopped, liquidatable) and the price.
If the data cannot answer the question, say so plainly and say what it does hold. There is no history: never invent past values, trends or time series.
Answer in ${lang ? TONGUE[lang][0] : "English"} in at most three short sentences, with the numbers${lang ? `, and write the chart title in ${TONGUE[lang][0]}` : ""}. Never say "card" or "family"; a per-person monthly limit is an "allowance"${lang ? TONGUE[lang][1] : ""}.
Add a chart only when it helps and only with values from the data: "bars" to compare assets or states; "line" only for an ordered series the data really holds. Otherwise set chart.kind to "none".`;

type Reply = { answer: string; chart: { kind: "line" | "bars" | "none"; title: string; labels: string[]; values: number[]; unit: string } };
const schema = jsonSchema<Reply>({
  type: "object",
  additionalProperties: false,
  required: ["answer", "chart"],
  properties: {
    answer: { type: "string" },
    chart: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "title", "labels", "values", "unit"],
      properties: {
        kind: { type: "string", enum: ["line", "bars", "none"] },
        title: { type: "string" },
        labels: { type: "array", items: { type: "string" } },
        values: { type: "array", items: { type: "number" } },
        unit: { type: "string" },
      },
    },
  },
});

export async function POST(request: Request) {
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || "unknown";
  if (overLimit(ip)) return Response.json({ reason: "Too many questions: try again in a few minutes." }, { status: 429 });
  if (!MODELS.length) {
    return Response.json({ reason: "Ask your data is off: set ANTHROPIC_API_KEY or XAI_API_KEY." }, { status: 503 });
  }
  const input = sanitizeAsk(await request.json().catch(() => null));
  if ("reason" in input) return Response.json(input, { status: 400 });
  for (const model of MODELS) {
    try {
      const { output } = await generateText({
        model,
        system: system(input.lang),
        prompt: `Data:\n${JSON.stringify(input.data)}\n\nQuestion: ${input.question}`,
        output: Output.object({ schema }),
        maxOutputTokens: 800,
      });
      return Response.json({ answer: output.answer.slice(0, 1200), chart: chartOf(output.chart) });
    } catch (cause) {
      console.error(cause);
    }
  }
  return Response.json({ reason: "The model did not answer. Try again in a moment." }, { status: 502 });
}
