import path from "node:path";

import type { NextConfig } from "next";

const config: NextConfig = {
  // lib/quote.ts imports the quote formulas from ../off-chain/src, outside this folder.
  turbopack: { root: path.join(__dirname, "..") },
  // /app opens on the first view.
  redirects: async () => [{ source: "/app", destination: "/app/family", permanent: false }],
};

export default config;
