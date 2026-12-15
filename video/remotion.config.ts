import path from "node:path";
import { Config } from "@remotion/cli/config";

// The video renders the app's own primitives and CSS (../frontend). `next/link` becomes a plain anchor, and the
// root-relative url(/usdrf.png) of globals.css resolves against the frontend's public folder.
Config.overrideWebpackConfig((c) => ({
  ...c,
  resolve: {
    ...c.resolve,
    roots: [path.resolve(process.cwd(), "../frontend/public")],
    alias: { ...(c.resolve?.alias as Record<string, string>), "next/link": path.resolve(process.cwd(), "src/link.tsx") },
  },
}));
