// The nav of every role: tabs (bottom bar under 900px, sidebar from 900px), an optional sidebar button and section, and the identity footer.
// View agents add routes here, nowhere else.

import { NAMES, slugOf, TICKERS } from "../../lib/market";

export type RoleKey = "user" | "provider" | "admin" | "issuer";
export type NavItem = { href: string; label: string; icon: string };
export type RoleNav = {
  key: RoleKey;
  /** Role pill in the top strip; `sub` is shown on the judges page. */
  title: string;
  sub: string;
  tabs: NavItem[];
  /** Sidebar primary button above the nav. */
  cta?: NavItem;
  /** Sidebar group under the tabs. */
  section?: { title: string; items: NavItem[] };
  /** Sidebar footer when no wallet speaks for the role. */
  ident: { letter: string; name: string; detail: string };
};

export const ROLES: RoleNav[] = [
  {
    key: "user", title: "User", sub: "borrows and sends",
    tabs: [
      { href: "/app/user", label: "Home", icon: "home" },
      { href: "/app/user/loan", label: "Loan", icon: "loan" },
      { href: "/app/user/assets", label: "Assets", icon: "assets" },
      { href: "/app/user/activity", label: "Activity", icon: "activity" },
    ],
    cta: { href: "/app/user/borrow", label: "Borrow", icon: "borrow" },
    ident: { letter: "U", name: "You", detail: "Borrower" },
  },
  {
    key: "provider", title: "Lender", sub: "puts in the dollars",
    tabs: [
      { href: "/app/provider", label: "Deposits", icon: "home" },
      { href: "/app/provider/deposit", label: "Deposit", icon: "deposit" },
      { href: "/app/provider/withdraw", label: "Withdraw", icon: "withdraw" },
    ],
    ident: { letter: "L", name: "Lender", detail: "Liquidity account" },
  },
  {
    key: "admin", title: "Lintel", sub: "runs the markets",
    tabs: [
      { href: "/app/admin", label: "Markets", icon: "assets" },
      { href: "/app/admin/borrowers", label: "Borrowers", icon: "people" },
    ],
    section: { title: "By asset", items: TICKERS.map((ticker) => ({ href: `/app/admin/${slugOf(ticker)}`, label: (NAMES[ticker] ?? ticker).split(" ")[0], icon: `asset:${ticker}` })) },
    ident: { letter: "L", name: "Lintel", detail: "Operator" },
  },
  {
    key: "issuer", title: "Issuer", sub: "tracks its tokens",
    tabs: [
      { href: "/app/issuer", label: "Panel", icon: "line" },
      { href: "/app/issuer/ask", label: "Ask your data", icon: "chat" },
      { href: "/app/issuer/buyback", label: "Buybacks", icon: "loan" },
      { href: "/app/issuer/tools", label: "Tools", icon: "tools" },
    ],
    ident: { letter: "I", name: "Issuer", detail: "Issuing account" },
  },
];

/** The role whose screens hold `pathname`, or null (judges, unknown). */
export const roleOf = (pathname: string): RoleNav | null =>
  ROLES.find((r) => pathname === `/app/${r.key}` || pathname.startsWith(`/app/${r.key}/`)) ?? null;

/** The href among `hrefs` that is the longest prefix of `pathname` on a segment boundary; it is the one highlighted. */
export function activeHref(pathname: string, hrefs: string[]): string | null {
  let best: string | null = null;
  for (const h of hrefs) {
    if ((pathname === h || pathname.startsWith(`${h}/`)) && h.length > (best?.length ?? -1)) best = h;
  }
  return best;
}
