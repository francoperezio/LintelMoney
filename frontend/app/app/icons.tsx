// One stroke icon per task button, keyed by the first part of the button's id.
// ponytail: a dozen inline paths; an icon library when the set grows past that.

const PATHS: Record<string, string> = {
  connect: "M9 17H7a5 5 0 0 1 0-10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8",
  install: "M12 3v12M7 10l5 5 5-5M5 21h14",
  network: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  add: "M12 5v14M5 12h14",
  assets: "M3 7a2 2 0 0 1 2-2h12v4M3 7v10a2 2 0 0 0 2 2h14V9H5a2 2 0 0 1-2-2zM16 14h.01",
  verify: "M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6zM9 12l2 2 4-4",
  faucet: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  price: "M3 17l6-6 4 4 8-8M15 7h6v6",
  holders: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM17 11l2 2 4-4",
  mint: "M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z",
  risk: "M13 2 3 14h9l-1 8 10-12h-9z",
  settings: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  limit: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  plan: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  open: "M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6",
  line: "M3 3v18h18M7 15l4-4 3 3 6-6",
  cards: "M2 5h20v14H2zM2 10h20M6 15h4",
  pay: "M2 5h20v14H2zM2 10h20M6 15h4",
  collateral: "M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5z",
  close: "M18 6 6 18M6 6l12 12",
  repay: "M3 7h18v10H3zM3 11h18M7 15h3",
  take: "M5 12h14M12 5l-7 7 7 7",
  transfer: "M5 12h14M12 5l7 7-7 7",
  deposit: "M12 3v18M17 7H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  withdraw: "M12 21V9M7 14l5-5 5 5M5 3h14",
  create: "M12 5v14M5 12h14",
  reserve: "M21 12a9 9 0 1 1-3-6.7M21 4v5h-5",
  home: "M3 11l9-7 9 7M5 10v10h14V10",
  loan: "M4 4h16v16H4zM8 9h8M8 13h8M8 17h5",
  activity: "M3 12h4l3-8 4 16 3-8h4",
  markets: "M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6",
  people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  tools: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z",
  back: "M15 18l-6-6 6-6",
  chevron: "M9 18l6-6-6-6",
  check: "M5 12l5 5L20 7",
  send: "M7 17L17 7M8 7h9v9",
  receive: "M17 7L7 17M16 17H7V8",
  borrow: "M12 5v14M5 12h14",
};

/** A 24px stroke icon by name (see PATHS); unknown names draw a plus. */
export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const d = PATHS[name.split(":")[0]] ?? PATHS.add;
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
