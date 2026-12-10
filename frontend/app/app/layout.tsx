import { Suspense, type ReactNode } from "react";

import { Shell } from "./shell";

// The shell reads ?demo=1 with useSearchParams, which needs a Suspense boundary to prerender.
export default function AppLayout({ children }: { children: ReactNode }) {
  return <Suspense><Shell>{children}</Shell></Suspense>;
}
