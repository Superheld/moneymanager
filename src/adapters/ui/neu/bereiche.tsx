// Die Registrierung: welche Bereiche die neue Oberfläche hat und aus welchen Seiten sie
// bestehen. Wer einen Bereich baut, trägt hier `Seite` ein und sonst nichts; Rahmen,
// Navigation, Laden beim Besuch und der Zurück-Knopf folgen daraus.
//
// Ohne `Seite` steht an ihrer Stelle, dass es sie noch nicht gibt, mit dem Weg in denselben
// Bereich der alten Oberfläche (`alt`).

import type { ComponentType, ReactNode } from "react";
import type { ScreenId } from "../bausteine/AppShell";
import { Ausblick } from "./analyse/Ausblick";
import { Ausgaben } from "./analyse/Ausgaben";
import { Verlauf } from "./analyse/Verlauf";
import type { BereichId } from "./bausteine/rahmenKontext";
import { BudgetsDetails } from "./budgets/BudgetsDetails";
import { BudgetsStand } from "./budgets/BudgetsStand";
import { EinstellungenAgent } from "./einstellungen/EinstellungenAgent";
import { EinstellungenApp } from "./einstellungen/EinstellungenApp";
import { EinstellungenDaten } from "./einstellungen/EinstellungenDaten";
import { KontenBuchungen } from "./kontoauszug/KontenBuchungen";
import { KontenStand } from "./kontoauszug/KontenStand";
import { Aufgaben, AufgabenMarke } from "./review/Aufgaben";
import { RuecklagenDetails } from "./ruecklagen/RuecklagenDetails";
import { RuecklagenStand } from "./ruecklagen/RuecklagenStand";
import { UebersichtDetails } from "./uebersicht/UebersichtDetails";
import { UebersichtStand } from "./uebersicht/UebersichtStand";
import { VermoegenDetails } from "./vermoegen/VermoegenDetails";
import { VermoegenStand } from "./vermoegen/VermoegenStand";
import { VertraegeDetails } from "./vertraege/VertraegeDetails";
import { VertraegeStand } from "./vertraege/VertraegeStand";
import { VorsorgeDetails } from "./vorsorge/VorsorgeDetails";
import { VorsorgeStand } from "./vorsorge/VorsorgeStand";

export interface Seiteneintrag {
  readonly id: string;
  /** i18n-Schlüssel des Namens. */
  readonly name: string;
  readonly Seite?: ComponentType;
}

export interface Bereichseintrag {
  readonly id: BereichId;
  /** i18n-Schlüssel des Namens. */
  readonly name: string;
  /** Pfade der Strichzeichnung, 24 × 24. */
  readonly symbol: ReactNode;
  /** Am Handy in der Fussleiste oder hinter „Mehr"; breit oben oder unter dem Strich. */
  readonly platz: "fuss" | "mehr";
  /** Derselbe Bereich in der alten Oberfläche. */
  readonly alt: ScreenId;
  readonly seiten: readonly Seiteneintrag[];
  /** Was neben dem Namen steht, z. B. wie viel zu erledigen ist. Zeichnet nichts, wenn nichts ist. */
  readonly Marke?: ComponentType;
}

const STAND = { id: "stand", name: "neu.seite.stand" };
const DETAILS = { id: "details", name: "neu.seite.details" };

export const BEREICHE: readonly Bereichseintrag[] = [
  {
    id: "uebersicht",
    name: "neu.bereich.uebersicht",
    symbol: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
    platz: "fuss",
    alt: "uebersicht",
    seiten: [{ ...STAND, Seite: UebersichtStand }, { ...DETAILS, Seite: UebersichtDetails }],
  },
  {
    id: "vertraege",
    name: "neu.bereich.vertraege",
    symbol: <path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7" />,
    platz: "fuss",
    alt: "vertraege",
    seiten: [{ ...STAND, Seite: VertraegeStand }, { ...DETAILS, Seite: VertraegeDetails }],
  },
  {
    id: "budgets",
    name: "neu.bereich.budgets",
    symbol: (
      <>
        <path d="M4 5h16v14H4z" />
        <path d="M4 13h16v6H4z" fill="currentColor" />
      </>
    ),
    platz: "fuss",
    alt: "budgets",
    seiten: [{ ...STAND, Seite: BudgetsStand }, { ...DETAILS, Seite: BudgetsDetails }],
  },
  {
    id: "ruecklagen",
    name: "neu.bereich.ruecklagen",
    symbol: <path d="M4 10h16v10H4zM8 10V7a4 4 0 0 1 8 0v3" />,
    platz: "fuss",
    alt: "ruecklagen",
    seiten: [{ ...STAND, Seite: RuecklagenStand }, { ...DETAILS, Seite: RuecklagenDetails }],
  },
  {
    id: "vorsorge",
    name: "neu.bereich.vorsorge",
    symbol: <path d="M12 21V11M12 13c-5 0-7-3-7-7 5 0 7 3 7 7zM12 11c0-4 2-6 7-6 0 4-2 7-7 7" />,
    platz: "fuss",
    // Die alte Oberfläche hat dafür keinen eigenen Bereich: die Vorsorge steht im Vermögen.
    alt: "vermoegen",
    seiten: [{ ...STAND, Seite: VorsorgeStand }, { ...DETAILS, Seite: VorsorgeDetails }],
  },
  {
    id: "aufgaben",
    name: "neu.bereich.aufgaben",
    symbol: <path d="M5 12l4 4L19 6" />,
    platz: "mehr",
    alt: "import",
    seiten: [{ ...STAND, Seite: Aufgaben }],
    Marke: AufgabenMarke,
  },
  {
    id: "konten",
    name: "neu.bereich.konten",
    symbol: <path d="M3 6h18v12H3zM3 10.5h18" />,
    platz: "mehr",
    alt: "konten",
    seiten: [{ ...STAND, Seite: KontenStand }, { id: "buchungen", name: "neu.seite.buchungen", Seite: KontenBuchungen }],
  },
  {
    id: "vermoegen",
    name: "neu.bereich.vermoegen",
    symbol: <path d="M4 20V10M10 20V4M16 20v-8M21 20H3" />,
    platz: "mehr",
    alt: "vermoegen",
    seiten: [{ ...STAND, Seite: VermoegenStand }, { ...DETAILS, Seite: VermoegenDetails }],
  },
  {
    id: "analyse",
    name: "neu.bereich.analyse",
    symbol: <path d="M3 17l6-6 4 4 8-9" />,
    platz: "mehr",
    alt: "analyse",
    seiten: [
      { id: "ausgaben", name: "neu.seite.ausgaben", Seite: Ausgaben },
      { id: "verlauf", name: "neu.seite.verlauf", Seite: Verlauf },
      { id: "ausblick", name: "neu.seite.ausblick", Seite: Ausblick },
    ],
  },
  {
    id: "einstellungen",
    name: "neu.bereich.einstellungen",
    symbol: (
      <>
        <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
        <circle cx="16" cy="7" r="2" />
        <circle cx="8" cy="17" r="2" />
      </>
    ),
    platz: "mehr",
    alt: "einstellungen",
    seiten: [
      { id: "app", name: "neu.seite.app", Seite: EinstellungenApp },
      { id: "agent", name: "neu.seite.agent", Seite: EinstellungenAgent },
      { id: "daten", name: "neu.seite.daten", Seite: EinstellungenDaten },
    ],
  },
];
