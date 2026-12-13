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
  const body = request.method === "POST" ? await request.arrayBuffer() : undefined;
  const url = `${base.url}/${path.map(encodeURIComponent).join("/")}${new URL(request.url).search}`;
  const call = () => fetch(url, { method: request.method, headers: { ...base.headers, ...(type ? { "content-type": type } : {}) }, body, cache: "no-store" });
  // The provider answers 429 when a burst of reads passes its rate limit, and Mesh turns a failed UTxO read into an
  // empty list ("No UTxO with…"). A 429 was not processed, so it is safe to send again: 0.3, 0.6 and 1.2 s later.
  let response = await call();
  for (let wait = 300; response.status === 429 && wait <= 1200; wait *= 2) {
    await new Promise((done) => setTimeout(done, wait));
    response = await call();
  }
  // Blockfrost answers 404 for a policy with nothing minted (a registered asset not issued yet): that is an empty list.
  if (response.status === 404 && path[0] === "assets" && path[1] === "policy") return Response.json([]);
  return new Response(response.body, { status: response.status, headers: { "content-type": response.headers.get("content-type") ?? "application/json" } });
}

export { forward as GET, forward as POST };
