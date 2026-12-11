import Anthropic from "@anthropic-ai/sdk";

// The chat turns a sentence into a card. The model picks a tool and fills its
// fields; the browser draws the card from the wallet's own data. The model
// never supplies a balance or an amount of its own.

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
const MAX_MESSAGES = 20;
const MAX_CHARS = 2000;
const MAX_HOLDINGS = 200;
const MAX_MARKET = 8000;

const SYSTEM = `You are the assistant inside LintelMoney, a dollar lending market on Cardano where tokenized real-world assets are the collateral.
The user's wallet is described in the snapshot at the end of this prompt. It is the only source of balances.
- To show what the wallet holds, call show_assets. To show one asset, call show_asset with its unit.
- The snapshot's "market" lists the pools (pool_ref, cash, rate, max_days), the user's loans (loan_ref) and whether the user is enabled to borrow.
- When the user wants to open or change a pool, borrow, pay, add collateral or liquidate, call propose_action with the action and the inputs the user stated (whole tokens, digits only; empty string for what does not apply). Use a pool_ref or loan_ref from the snapshot. The app opens a form the user reviews and signs; you never execute anything.
- Never state a balance, an amount or a rate unless it appears in the snapshot. Do not estimate.
- Reply in the user's language, in one or two short sentences. No markdown.`;

const tools: Anthropic.Tool[] = [
  {
    name: "show_assets",
    description: "Show a card with every asset the connected wallet holds.",
    strict: true,
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    name: "show_asset",
    description: "Show a card for one asset the wallet holds.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { unit: { type: "string", description: "The asset unit, exactly as in the snapshot." } },
      required: ["unit"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_action",
    description: "Open a form, prefilled, for a protocol action the user then reviews and signs. Fill only the fields the action uses; use an empty string for the rest. open_pool: amount, rate_bps, max_days. manage_pool: pool_ref, amount. borrow: pool_ref, collateral_qty, amount, days. pay: loan_ref, amount. add_collateral: loan_ref, qty. liquidate: loan_ref.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["open_pool", "manage_pool", "borrow", "pay", "add_collateral", "liquidate"] },
        pool_ref: { type: "string", description: "A pool_ref from the snapshot, or empty." },
        loan_ref: { type: "string", description: "A loan_ref from the snapshot, or empty." },
        amount: { type: "string", description: "USDrf in whole tokens, digits only, or empty." },
        rate_bps: { type: "string", description: "Yearly rate in basis points (12% is 1200), or empty." },
        max_days: { type: "string", description: "Longest loan of a pool in days, or empty." },
        days: { type: "string", description: "Term of a loan in days, or empty." },
        collateral_qty: { type: "string", description: "STKY-APT in whole tokens, or empty." },
        qty: { type: "string", description: "STKY-APT to add, in whole tokens, or empty." },
      },
      required: ["action", "pool_ref", "loan_ref", "amount", "rate_bps", "max_days", "days", "collateral_qty", "qty"],
      additionalProperties: false,
    },
  },
];

type Snapshot = { address: string; networkId: number | null; holdings: { unit: string; name: string; display: string }[]; market: unknown };
type Turn = { role: "user" | "assistant"; content: string };

function parseBody(body: unknown): { messages: Turn[]; snapshot: Snapshot } | null {
  const b = body as { messages?: unknown; snapshot?: Partial<Snapshot> };
  if (!Array.isArray(b?.messages) || typeof b.snapshot !== "object" || b.snapshot === null) return null;
  const messages = b.messages
    .filter((m): m is Turn => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string" && m.content.trim() !== "")
    .slice(-MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") return null;
  const holdings = (Array.isArray(b.snapshot.holdings) ? b.snapshot.holdings : [])
    .slice(0, MAX_HOLDINGS)
    .map((h) => ({ unit: String(h?.unit ?? ""), name: String(h?.name ?? "").slice(0, 64), display: String(h?.display ?? "").slice(0, 40) }));
  return {
    messages,
    snapshot: {
      address: String(b.snapshot.address ?? "").slice(0, 120),
      networkId: typeof b.snapshot.networkId === "number" ? b.snapshot.networkId : null,
      holdings,
      // The browser's view of the market, capped; the model reads it, nothing trusts it.
      market: JSON.stringify(b.snapshot.market ?? null).length <= MAX_MARKET ? (b.snapshot.market ?? null) : null,
    },
  };
}

/** True when every figure in `text` is one the snapshot shows. */
function onlyKnownFigures(text: string, snapshot: Snapshot): boolean {
  const known = new Set((JSON.stringify(snapshot).match(/\d[\d,]*(\.\d+)?/g) ?? []).map((f) => f.replace(/,/g, "")));
  const figures = text.match(/\d[\d,]*(\.\d+)?/g) ?? [];
  return figures.every((f) => known.has(f.replace(/,/g, "")));
}

export function GET() {
  return Response.json({ on: Boolean(process.env.ANTHROPIC_API_KEY) });
}

export async function POST(request: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ reason: "no_key" }, { status: 503 });
  const parsed = parseBody(await request.json().catch(() => null));
  if (!parsed) return Response.json({ reason: "bad_request" }, { status: 400 });

  const client = new Anthropic();
  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: "low" },
      system: `${SYSTEM}\n\nSnapshot:\n${JSON.stringify(parsed.snapshot)}`,
      tools,
      messages: parsed.messages,
    });
    if (response.stop_reason === "refusal") {
      return Response.json({ text: "I can't help with that request.", tool: null });
    }
    let text = "";
    let tool: { name: string; input: unknown } | null = null;
    for (const block of response.content) {
      if (block.type === "text") text += block.text;
      else if (block.type === "tool_use" && tool === null) tool = { name: block.name, input: block.input };
    }
    text = text.trim();
    if (text && !onlyKnownFigures(text, parsed.snapshot)) {
      text = tool ? "" : "I can only quote figures from your wallet and the market. Try the suggestions below.";
    }
    return Response.json({ text, tool });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return Response.json({ reason: "bad_key" }, { status: 503 });
    if (error instanceof Anthropic.RateLimitError) return Response.json({ reason: "rate_limited" }, { status: 429 });
    if (error instanceof Anthropic.APIError) return Response.json({ reason: "model_error" }, { status: 502 });
    throw error;
  }
}
