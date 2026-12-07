// useRegisterfilter — was in der Filterleiste des Kontoauszugs eingestellt ist: Suche, Art,
// Kategorie und „nur mögliche Dubletten".
//
// Herausgezogen aus `KontenScreen` (2026-11-10, K2 der Oberflächenliste). **Seit 2026-12-07
// hält es nur noch die Einstellung, gefiltert wird am Ort der Daten** (`kontoauszugLaden`):
// über das ganze Register und nicht über die geladene Seite, und im Server-Betrieb ohne
// den Bestand über die Leitung zu schicken. Bis dahin rechnete dieser Hook die Teilmenge
// selbst aus der Sicht über alle Buchungen.

import { useEffect, useState } from "react";
import type { Artfilter } from "../../../application";

export type { Artfilter };

/** Wie lange nach dem letzten Tastendruck gesucht wird. */
const SUCHE_WARTEN_MS = 250;

export function useRegisterfilter({
  kontoId,
}: {
  /** Wechselt das Konto, fangen die Filter von vorn an. */
  kontoId: string;
}) {
  const [katFilter, setKatFilter] = useState("alle");
  const [artFilter, setArtFilter] = useState<Artfilter>("alle");
  const [regSuche, setRegSuche] = useState("");
  /**
   * Nur die Zeilen zeigen, die womöglich doppelt im Konto stehen.
   *
   * Seit der Abruf direkt bucht, gibt es keine Vorstufe mehr, in der ein Zwilling
   * auffiele — die Frage „steht das schon drin?" gehört deshalb an den Auszug selbst.
   */
  const [nurDubletten, setNurDubletten] = useState(false);

  // Beim Kontowechsel die Filter zurücksetzen.
  useEffect(() => {
    setKatFilter("alle");
    setArtFilter("alle");
    setRegSuche("");
    setNurDubletten(false);
  }, [kontoId]);

  /**
   * Die Suche, wie sie gefragt wird: erst, wenn eine kurze Weile nichts getippt wurde. Jede
   * Frage geht im Server-Betrieb über die Leitung, und bei jedem Buchstaben einmal über das
   * ganze Register zu suchen hiesse, Antworten zu holen, die beim nächsten schon veraltet
   * sind. Leeren gilt sofort — dann ist nichts mehr zu tippen.
   */
  const [sucheGefragt, setSucheGefragt] = useState("");
  useEffect(() => {
    if (!regSuche.trim()) {
      setSucheGefragt("");
      return;
    }
    const zeit = setTimeout(() => setSucheGefragt(regSuche), SUCHE_WARTEN_MS);
    return () => clearTimeout(zeit);
  }, [regSuche]);

  return {
    katFilter, setKatFilter,
    artFilter, setArtFilter,
    regSuche, setRegSuche, sucheGefragt,
    nurDubletten, setNurDubletten,
  };
}
