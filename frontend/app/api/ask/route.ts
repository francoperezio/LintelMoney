import { generateText, jsonSchema, Output } from "ai";

import { chartOf, sanitizeAsk } from "../../../lib/issuer";

// "Ask your data" for the issuer: one question about the current snapshot, answered through Vercel AI Gateway.
// The client builds the summary, so sanitizeAsk keeps only numbers and short strings before the model sees it.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MODEL = "anthropic/claude-sonnet-5.5";

const SYSTEM = `You answer an asset issuer's questions about its tokens in Lintel, a lending market on Cardano Preprod.
Answer only from the JSON data in the user message. It holds current figures as of "asOf": per asset the supply, the amount locked in loan vaults (locked, lockedPct), the USDrf borrowed against it, the holders with a loan, lines by state (healthy, watch = spending stopped, liquidatable) and the price.
If the data cannot answer the question, say so plainly and say what it does hold. There is no history: never invent past values, trends or time series.
Answer in English in at most three short sentences, with the numbers. Never say "card" or "family"; a per-person monthly limit is an "allowance".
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
  // On Vercel the OIDC token arrives per request (x-vercel-oidc-token), not in process.env.
  if (!process.env.AI_GATEWAY_API_KEY && !process.env.VERCEL_OIDC_TOKEN && !process.env.VERCEL) {
    return Response.json({ reason: "Ask your data is off: set AI_GATEWAY_API_KEY (or deploy on Vercel, which provides an OIDC token)." }, { status: 503 });
  }
  const input = sanitizeAsk(await request.json().catch(() => null));
  if ("reason" in input) return Response.json(input, { status: 400 });
  try {
    const { output } = await generateText({
      model: MODEL,
      system: SYSTEM,
      prompt: `Data:\n${JSON.stringify(input.data)}\n\nQuestion: ${input.question}`,
      output: Output.object({ schema }),
      maxOutputTokens: 800,
    });
    return Response.json({ answer: output.answer.slice(0, 1200), chart: chartOf(output.chart) });
  } catch (cause) {
    console.error(cause);
    return Response.json({ reason: "The model did not answer. Try again in a moment." }, { status: 502 });
  }
}
