import React from "react";

const paths = {
  phone: "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M10 5h4 M11 19h2",
  computer: "M3 4h18v13H3z M12 17v4 M8 21h8",
  check: "m4 12 5 5L20 6",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  book: "M3 4c4-1 7 0 9 2 2-2 5-3 9-2v15c-4-1-7 0-9 2-2-2-5-3-9-2z M12 6v15",
  chart: "M3 3v18h18 M6 16l4-5 4 2 6-8",
  award: "M8 3h8v6a4 4 0 0 1-8 0z M8 5H4v2c0 3 2 4 5 4 M16 5h4v2c0 3-2 4-5 4 M12 13v6 M8 21h8",
  target: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0z M12 11v2",
  mail: "M3 5h18v14H3z m0 0 9 8 9-8",
};
export function Icon({ name }) {
  return (
    <svg
      className="uiIcon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <strong className="brand">
      <i aria-hidden="true">!</i> Scam<span>Guard</span>
    </strong>
  );
}
