import type { NextConfig } from "next";

const config: NextConfig = {
  // /app opens on the first view; the query (?demo=1) is carried over.
  redirects: async () => [{ source: "/app", destination: "/app/user", permanent: false }],
};

export default config;
