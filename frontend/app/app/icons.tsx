// One stroke icon per nav item and hero action.
// ponytail: a dozen inline paths; an icon library when the set grows past that.

const PATHS: Record<string, string> = {
  add: "M12 5v14M5 12h14",
  assets: "M3 7a2 2 0 0 1 2-2h12v4M3 7v10a2 2 0 0 0 2 2h14V9H5a2 2 0 0 1-2-2zM16 14h.01",
  price: "M3 17l6-6 4 4 8-8M15 7h6v6",
  line: "M3 3v18h18M7 15l4-4 3 3 6-6",
  pay: "M2 5h20v14H2zM2 10h20M6 15h4",
  deposit: "M12 3v18M17 7H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  withdraw: "M12 21V9M7 14l5-5 5 5M5 3h14",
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
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  logout: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11",
  send: "M7 17L17 7M8 7h9v9",
  receive: "M17 7L7 17M16 17H7V8",
  borrow: "M12 5v14M5 12h14",
};

/** A 24px stroke icon by name (see PATHS); unknown names draw a plus. */
export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const d = PATHS[name] ?? PATHS.add;
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
