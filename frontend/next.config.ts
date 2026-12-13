import path from "node:path";

import type { NextConfig } from "next";

const config: NextConfig = {
  // `next dev` behind an ngrok tunnel: without this the dev assets answer 403 to the tunnel's host.
  allowedDevOrigins: ["*.ngrok-free.app"],
  // The judges' demo bar owns the corners: no dev badge over it.
  devIndicators: false,
  // lib/quote.ts imports the quote formulas from ../off-chain/src, outside this folder.
  turbopack: {
    root: path.join(__dirname, ".."),
    // tx3-sdk imports fs/promises only inside Protocol.fromFile, which the app never calls.
    // ponytail: an empty module in the browser; drop it if tx3-sdk ships a browser build.
    resolveAlias: { "fs/promises": { browser: "./lib/empty.ts" } },
  },
  // /app opens on the first view; /app/family and /app/card were merged into it.
  redirects: async () => [
    { source: "/app", destination: "/app/user", permanent: false },
    { source: "/app/:old(family|card)", destination: "/app/user", permanent: true },
  ],
};

export default config;
