import { NO_PROVIDER } from "../../../../lib/market";
import { providerBase } from "../../../../lib/server";

// The browser's BlockfrostProvider(<origin>/api/chain) talks to this route; the key stays here.
// ponytail: an open proxy to the keyed provider, no rate limit. Add one before the key has a real quota.
export const dynamic = "force-dynamic";

async function forward(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const base = providerBase();
  if (!base) return Response.json({ reason: NO_PROVIDER }, { status: 503 });
  const { path } = await params;
  if (path.some((p) => p === ".." || p === ".")) return Response.json({ reason: "bad_path" }, { status: 400 });
  const type = request.headers.get("content-type");
  const response = await fetch(`${base.url}/${path.map(encodeURIComponent).join("/")}${new URL(request.url).search}`, {
    method: request.method,
    headers: { ...base.headers, ...(type ? { "content-type": type } : {}) },
    body: request.method === "POST" ? await request.arrayBuffer() : undefined,
    cache: "no-store",
  });
  // Blockfrost answers 404 for a policy with nothing minted (a registered asset not issued yet): that is an empty list.
  if (response.status === 404 && path[0] === "assets" && path[1] === "policy") return Response.json([]);
  return new Response(response.body, { status: response.status, headers: { "content-type": response.headers.get("content-type") ?? "application/json" } });
}

export { forward as GET, forward as POST };
