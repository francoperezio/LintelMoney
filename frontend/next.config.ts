import path from "node:path";

import type { NextConfig } from "next";

const config: NextConfig = {
  // lib/quote.ts imports the quote formulas from ../off-chain/src, outside this folder.
  turbopack: { root: path.join(__dirname, "..") },
  // /app opens on the first view; /app/family and /app/card were merged into it.
  redirects: async () => [
    { source: "/app", destination: "/app/user", permanent: false },
    { source: "/app/:old(family|card)", destination: "/app/user", permanent: true },
  ],
};

export default config;
