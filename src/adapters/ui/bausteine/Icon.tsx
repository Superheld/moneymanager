// Die gezeichneten Icons der Bausteine.
//
// Sie sind Inline-SVG, kein Icon-Paket: die App läuft in einer WebView ohne Netz, jede externe
// Schrift oder Sprite-Datei wäre eine Abhängigkeit für zwei Pfade. Gezeichnet auf 24×24,
// `stroke="currentColor"` — die Farbe kommt vom Bedienteil. Einen Namen tragen sie nicht
// (`aria-hidden`): den sagt das Bedienteil daneben.

import type { ReactElement } from "react";

export type IconName = "uebernehmen" | "import";

/** Die Pfade je Icon — 24×24, nur Striche, kein Fill. */
const PFADE: Record<IconName, ReactElement> = {
  // Haken
  uebernehmen: <path d="M5 13l4 4L19 7" />,
  // Pfeil hinunter in eine Ablage.
  "import": <><path d="M12 3v10" /><path d="M8 9l4 4 4-4" /><path d="M4 16v4h16v-4" /></>,
};

export function Icon({ name, groesse = 16 }: { name: IconName; groesse?: number }) {
  return (
    <svg
      aria-hidden
      width={groesse}
      height={groesse}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: "block" }}
    >
      {PFADE[name]}
    </svg>
  );
}
