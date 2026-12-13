import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import type { ReactNode } from "react";

import "./globals.css";
import "./motion.css";
import { LangRoot } from "./lang";

const sans = Schibsted_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-sans" });

const description = "Borrow dollars against your tokenized real-world assets on Cardano, without selling them.";

export const metadata: Metadata = {
  title: { default: "Lintel · Lending for tokenized assets", template: "%s · Lintel" },
  description,
  applicationName: "Lintel",
  appleWebApp: { title: "Lintel", statusBarStyle: "black-translucent" },
  openGraph: { title: "Lintel", description, siteName: "Lintel", type: "website", images: ["/brand/photos/portada-mujer-atardecer.jpg"] },
  twitter: { card: "summary_large_image", title: "Lintel", description, images: ["/brand/photos/portada-mujer-atardecer.jpg"] },
};

export const viewport: Viewport = { themeColor: "#F96400" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={sans.variable}>
      <body><LangRoot>{children}</LangRoot></body>
    </html>
  );
}
