// Konfiguration exportieren — hinter dem Experimente-Schalter.
//
// **Der Pfad wird angezeigt, auch seit die Datei im Download-Ordner landet.** „Im
// Download-Ordner" ist eine Auskunft; der volle Name ist die, mit der man sie auch dann
// findet, wenn dort dreihundert andere liegen. Bis 2026-09-22 schrieb der Export ins
// App-Datenverzeichnis — sicher und unauffindbar, und damit an der Aufgabe vorbei: eine
// Exportdatei ist dazu da, weitergegeben zu werden.
//
// **Ein Fehlschlag wird gemeldet, anders als bei der Update-Prüfung.** Dort ist ein Fehler
// stumm, weil niemand gefragt hat; hier hat jemand geklickt und wartet. Dieselbe Abwägung,
// anderes Ergebnis.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../bausteine";
import { Stapel } from "../bausteine/Anordnung";
import type { ExportErgebnis } from "../../dienstzugang";
import { ExportKnopf, Exportergebnis } from "./ExportKnopf";

export function ExportCard() {
  const { t } = useTranslation();
  const [ergebnis, setErgebnis] = useState<ExportErgebnis | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  return (
    <Card title={t("einstellungen.export.konfiguration.titel")}>
      <Stapel>
        <p className="muted" style={{ margin: 0 }}>{t("einstellungen.export.konfiguration.text")}</p>
        <p className="muted" style={{ margin: 0 }}>{t("einstellungen.export.konfiguration.hinweis")}</p>
        <ExportKnopf
          art="konfiguration"
          beschriftung={t("einstellungen.export.konfiguration.knopf")}
          onErgebnis={setErgebnis}
          onFehler={setFehler}
        />
        {ergebnis && <Exportergebnis ergebnis={ergebnis} />}
        {fehler && <p className="err" style={{ margin: 0 }}>{fehler}</p>}
      </Stapel>
    </Card>
  );
}

/**
 * Wohin die Datei geschrieben wurde — für beide Exporte dieselbe Zeile.
 *
 * `user-select: all`: ein Klick markiert den ganzen Pfad. Er ist lang und enthält
 * Leerzeichen; wer ihn von Hand markiert, erwischt die Hälfte.
 */
export function Exportpfad({ pfad }: { pfad: string }) {
  const { t } = useTranslation();
  return (
    <p style={{ margin: 0 }}>
      {t("einstellungen.export.fertig")}{" "}
      <code style={{ userSelect: "all", wordBreak: "break-all" }}>{pfad}</code>
    </p>
  );
}
