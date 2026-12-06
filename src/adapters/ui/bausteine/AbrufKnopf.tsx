// Der Knopf „Abrufen“ — in Übersicht und Buchungen derselbe.
//
// **Mit dem Server läuft der Abruf noch nicht** (er kommt mit Stufe 3c). Der Knopf ist dann
// weder weg — die Bankzugänge und Zuordnungen des Servers sind da, und ein Konto, das online
// ist, soll es auch bleiben — noch läuft er still lokal (das wäre der Bestand dieses
// Rechners neben dem des Servers) noch scheitert er mit einem rohen Fehler: er ist gesperrt
// und sagt, warum. Der Hinweis verschwindet mit 3c, indem hier die Verzweigung fällt.

import { useTranslation } from "react-i18next";
import { serverBetrieb } from "../../dienstzugang";
import { Button } from ".";
import { Stapel } from "./Anordnung";

export function AbrufKnopf({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  if (serverBetrieb()) {
    return (
      <Stapel abstand={1}>
        <Button variant="primary" disabled>
          {t("konten.abrufen")}
        </Button>
        <span className="hinweis" role="status">
          {t("bankabruf.serverKommt")}
        </span>
      </Stapel>
    );
  }
  return (
    <Button variant="primary" onClick={onClick}>
      {t("konten.abrufen")}
    </Button>
  );
}
