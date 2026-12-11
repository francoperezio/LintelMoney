// Server only: the keyed preprod provider. The key never reaches the browser.
import { BlockfrostProvider } from "@meshsdk/core";

export function providerBase(): { url: string; headers: Record<string, string>; projectId?: string } | null {
  const projectId = process.env.BLOCKFROST_PROJECT_ID?.trim();
  const demeter = process.env.DEMETER_API_KEY?.trim();
  if (projectId) return { url: "https://cardano-preprod.blockfrost.io/api/v0", headers: { project_id: projectId }, projectId };
  if (demeter) return { url: `https://${demeter}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`, headers: {} };
  return null;
}

export function serverProvider(): BlockfrostProvider | null {
  const base = providerBase();
  return base && new BlockfrostProvider(base.projectId ?? base.url);
}
