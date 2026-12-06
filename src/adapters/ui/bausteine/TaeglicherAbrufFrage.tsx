// „Täglich automatisch abrufen?“ — die Frage beim Einrichten eines Bankzugangs im
// Server-Betrieb, und derselbe Schalter später am Zugang.
//
// Vorgabe aus, mit zwei Sätzen, wann es passt: es gibt Banken, die den Abruf für längere Zeit
// freigeben (dort ruft der Server nachts ab), und Banken, die bei JEDEM Abruf eine
// Bestätigung verlangen (dort ginge nachts nichts als Push-Nachrichten ins Leere). Die PIN
// allein ist keine Zustimmung: erst dieser Schalter erlaubt den Abruf ohne Menschen.
//
// Zwei Bereiche benutzen es (Konto anlegen, Bankzugänge), deshalb ein Baustein.

import { useTranslation } from "react-i18next";
import { Kaestchen } from "./Kaestchen";

export function TaeglicherAbrufFrage({ an, aufAendern }: { an: boolean; aufAendern: (an: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <div data-testid="taeglicher-abruf-frage">
      <Kaestchen an={an} aufAendern={aufAendern} oben>
        {t("taeglicherAbruf.frage")}
      </Kaestchen>
      <div className="hinweis">{t("taeglicherAbruf.hinweis")}</div>
    </div>
  );
}
