// „Freigabe nötig“: der Server hat nachts bei der Bank abgerufen, und sie verlangte eine
// Freigabe, die um die Uhrzeit niemand geben konnte (`server/zeitplan.ts`). Hier steht, bei
// welchem Bankzugang und seit wann, mit der Handlung „Jetzt abrufen“: sie öffnet den normalen
// Abruf mit TAN-Dialog, und ein erfolgreicher Abruf nimmt den Hinweis weg.
//
// Übersicht und Buchungen zeigen ihn beide, deshalb ein Baustein. Ohne offene Freigabe (und
// immer in der Desktop-App ohne Server) steht hier nichts.

import { useTranslation } from "react-i18next";
import type { Zugangsstand } from "../../../application";
import { Button } from ".";
import { useDatum } from "./einstellungenKontext";

export function FreigabeHinweis({ zugaenge, onAbrufen }: { zugaenge: readonly Zugangsstand[]; onAbrufen: (zugangId: string) => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const offen = zugaenge.filter((z) => z.freigabeNoetigSeit);
  if (offen.length === 0) return null;
  return (
    <div role="status" className="karte" style={{ borderColor: "var(--warn)", padding: "var(--sp-3)" }} data-testid="freigabe-hinweis">
      <strong>{t("taeglicherAbruf.freigabeNoetig")}</strong>
      {offen.map((z) => (
        <div key={z.zugangId} style={{ display: "flex", gap: "var(--sp-3)", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
          <span>{t("taeglicherAbruf.freigabeText", { bank: z.bezeichnung, datum: datum.mitJahr(z.freigabeNoetigSeit!) })}</span>
          <Button variant="primary" onClick={() => onAbrufen(z.zugangId)}>
            {t("taeglicherAbruf.jetztAbrufen")}
          </Button>
        </div>
      ))}
    </div>
  );
}
