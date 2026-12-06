// Zeilen-Aktionen als Icon statt als Textlink.
//
// Warum: in einer Tabelle standen bisher zwei bis vier Textlinks pro Zeile
// („bearbeiten · löschen · entnehmen"). Bei 25 Zeilen ist das eine Wortwand, die mit
// den Daten um Aufmerksamkeit konkurriert, und die Spaltenbreite hing an der Länge
// deutscher Verben. Ein Icon ist immer gleich breit und tritt zurück, bis man es sucht.
//
// Der Text verschwindet NICHT — er wandert in `title` (Tooltip) und `aria-label`
// (Screenreader, und damit auch die Tests, die nach `getByLabelText`/`getByTitle`
// suchen). Ein Icon ohne Namen wäre ein Rätsel; hier ist es eine Abkürzung.
//
// Die Icons sind Inline-SVG, kein Icon-Paket: die App läuft in einer WebView ohne Netz,
// jede externe Schrift oder Sprite-Datei wäre eine Abhängigkeit für zwölf Pfade.
// Gezeichnet auf 24×24, `stroke="currentColor"` — die Farbe kommt vom Button.

import type { CSSProperties, ReactElement, ReactNode } from "react";
import { Button as BaseButton } from "@base-ui/react/button";

export type IconName =
  | "bearbeiten"
  // Etwas an DIESER Zeile anlegen — ein Plus. Der Knopf „anlegen" im Seitenkopf trägt sein
  // Wort; in einer Zeile steht dafür kein Platz.
  | "neu"
  | "loeschen"
  | "details"
  | "regel"
  | "entnehmen"
  | "uebernehmen"
  | "verwerfen"
  | "oeffnen"
  // Ein Konto loswerden — Stilllegen wie Loeschen, beides hinter EINEM Symbol. Absichtlich
  // keine zweite Muelleimer-Form: der Weg beginnt harmlos (die vorgegebene Antwort ist das
  // umkehrbare Stilllegen), und was zerstoert, traegt seine Farbe erst im Dialog. Eine
  // Kiste mit Deckel sagt genau das — weggelegt, nicht vernichtet.
  //
  // Es gab hier bis 2026-09-13 ein PAAR (`stilllegen` und ein Rundpfeil `wiederaufnehmen`),
  // solange beide Handlungen in der Zeile standen. Mit dem Dialog braucht es sie nicht mehr:
  // dort stehen Woerter, und ein Wort ist an dieser Stelle die bessere Auskunft.
  | "aufloesen"
  // Der Griff zur Navigation — er steht in der Kopfleiste und nicht in der Liste, und
  // deshalb ist die Aehnlichkeit zu `einstellungen` (Schieberegler: dieselben drei
  // Striche, mit Griffen darauf) keine Verwechslungsgefahr: die beiden stehen nie
  // nebeneinander.
  | "menue"
  // Die Navigation. Sie heissen wie die `ScreenId`, damit die Sidebar sie ohne
  // Umsetzungstabelle nachschlagen kann — eine Tabelle mehr waere eine Stelle mehr,
  // die beim naechsten Bereich vergessen wird.
  | "uebersicht"
  | "konten"
  | "budgets"
  | "analyse"
  | "ruecklagen"
  | "vermoegen"
  | "vertraege"
  | "kontenverwaltung"
  | "import"
  | "training"
  | "einstellungen"
  // Zwei übereinanderliegende Geräte — der Bestand liegt auf dem Server (Seitenleiste).
  | "server";

/** Die Pfade je Icon — 24×24, nur Striche, kein Fill. */
const PFADE: Record<IconName, ReactElement> = {
  neu: <path d="M12 5v14M5 12h14" />,
  // Stift
  bearbeiten: <><path d="M4 20h4l10-10a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="M13.5 6.5l4 4" /></>,
  // Papierkorb
  loeschen: <><path d="M4 7h16" /><path d="M9 7V5h6v2" /><path d="M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" /></>,
  // Lupe über einem Beleg
  details: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>,
  // Trichter — die Erkennungsregel filtert
  regel: <path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z" />,
  // Pfeil aus dem Topf heraus
  entnehmen: <><path d="M12 4v10" /><path d="M8 10l4 4 4-4" /><path d="M4 18h16" /></>,
  // Haken
  uebernehmen: <path d="M5 13l4 4L19 7" />,
  // Kreuz
  verwerfen: <><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>,
  // Pfeil nach rechts in ein Fenster
  oeffnen: <><path d="M14 4h6v6" /><path d="M20 4l-8 8" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
  // Kiste mit Deckel.
  aufloesen: <><path d="M3 6h18v4H3z" /><path d="M5 10v9h14v-9" /><path d="M10 14h4" /></>,
  // Drei Striche.
  menue: <path d="M4 7h16M4 12h16M4 17h16" />,

  // --- Navigation ---
  // Vier Kacheln — der Blick auf alles auf einmal.
  uebersicht: <><path d="M4 4h6v6H4z" /><path d="M14 4h6v6h-6z" /><path d="M4 14h6v6H4z" /><path d="M14 14h6v6h-6z" /></>,
  // Karte mit Streifen.
  konten: <><path d="M3 6h18v12H3z" /><path d="M3 10.5h18" /></>,
  // Ein Rahmen mit gefuelltem Sockel — dasselbe Bild wie im App-Icon: Verbrauch im
  // Rahmen. Die FUELLUNG ist hier ein bewusster Bruch mit „nur Striche": als blosse
  // Querlinie war das Icon von `konten` (Karte mit Streifen) kaum zu unterscheiden,
  // und zwei fast gleiche Icons in einer Leiste, in der man schnell klickt, sind
  // schlimmer als eine Ausnahme in der Zeichenregel.
  budgets: <><path d="M6 4h12v16H6z" /><path d="M7.4 13.2h9.2v5.4H7.4z" fill="currentColor" stroke="none" /></>,
  // Verlaufslinie.
  analyse: <><path d="M4 18l5-6 4 3 7-8" /><path d="M4 4v16h16" /></>,
  // Kiste in Schraegsicht.
  ruecklagen: <><path d="M3 8l9-4 9 4v8l-9 4-9-4V8Z" /><path d="M3 8l9 4 9-4" /><path d="M12 12v8" /></>,
  // Waage: was da ist gegen was geschuldet wird.
  vermoegen: <><path d="M12 4v16" /><path d="M8 20h8" /><path d="M5 7h14" /><path d="M5 7l-2.6 6a2.6 2.6 0 0 0 5.2 0L5 7Z" /><path d="M19 7l-2.6 6a2.6 2.6 0 0 0 5.2 0L19 7Z" /></>,
  // Blatt mit umgeknickter Ecke.
  vertraege: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /><path d="M9 12h6M9 16h6" /></>,
  // Gebaeude mit Saeulen.
  kontenverwaltung: <><path d="M3 9l9-5 9 5" /><path d="M5 9v9M9.5 9v9M14.5 9v9M19 9v9" /><path d="M3 20h18" /></>,
  // Pfeil hinunter in eine Ablage.
  "import": <><path d="M12 3v10" /><path d="M8 9l4 4 4-4" /><path d="M4 16v4h16v-4" /></>,
  // Etikett mit Loch — das Einsortieren.
  training: <><path d="M4 12.5V5a1 1 0 0 1 1-1h7.5L20 11.5 12.5 19 4 12.5Z" /><circle cx="8.5" cy="8.5" r="1.3" /></>,
  // Schieberegler.
  server: <><rect x="4" y="4" width="16" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="16" height="6.5" rx="1.5" /><path d="M8 7.25h.01M8 16.75h.01" /></>,
  einstellungen: <><path d="M4 7h16M4 12h16M4 17h16" /><circle cx="9" cy="7" r="1.9" /><circle cx="15" cy="12" r="1.9" /><circle cx="7" cy="17" r="1.9" /></>,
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

/**
 * Eine Zeilen-Aktion. `label` ist Pflicht und wird nicht angezeigt, sondern benannt —
 * ohne ihn gäbe es die Aktion für Tastatur und Screenreader nicht.
 *
 * `ton="gefahr"` färbt erst beim Hovern rot: eine Tabelle voller roter Papierkörbe liest
 * sich, als sei überall etwas kaputt.
 *
 * **`hinweis` trennt NAME und ERKLÄRUNG, und das war vorher zusammengelegt.** Der
 * Hover-Text kam aus `label`, stand also mit einem Wort da, das dasselbe sagt wie das Icon
 * — bei „Bearbeiten" (Stift) ist das genug, bei einer Aktion, deren Folgen man nicht ansieht,
 * ist es keine Auskunft. Ohne `hinweis` bleibt alles wie vorher.
 *
 * Der NAME bleibt trotzdem `aria-label`: er ist das, was eine Vorlesehilfe in einer Liste von
 * Aktionen braucht — kurz und gleichförmig. Ein ganzer Satz je Zeile wäre dort unbrauchbar,
 * und ARIA gewinnt ohnehin gegen `title`, das Verhältnis ist also eindeutig.
 */
export function IconButton({
  icon,
  label,
  hinweis,
  onClick,
  ton = "normal",
  disabled,
  style,
}: {
  icon: IconName;
  label: string;
  /** Was die Aktion bewirkt — erscheint beim Hovern statt des Namens. */
  hinweis?: string;
  onClick: () => void;
  ton?: "normal" | "gefahr";
  disabled?: boolean;
  style?: CSSProperties;
}) {
  return (
    <BaseButton
      type="button"
      className={ton === "gefahr" ? "iconbtn iconbtn-gefahr" : "iconbtn"}
      title={hinweis ?? label}
      aria-label={label}
      disabled={disabled}
      // Gesperrt über `aria-disabled` statt das Attribut — derselbe Grund wie bei `Button`:
      // ein natives `disabled` wirft den Fokus auf <body>.
      focusableWhenDisabled
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      style={style}
    >
      <Icon name={icon} />
    </BaseButton>
  );
}

/** Mehrere Zeilen-Aktionen nebeneinander, ohne dass jede Tabelle das Grid neu erfindet. */
export function IconLeiste({ children }: { children: ReactNode }) {
  return <span style={{ display: "inline-flex", gap: 2, alignItems: "center", justifyContent: "flex-end" }}>{children}</span>;
}
