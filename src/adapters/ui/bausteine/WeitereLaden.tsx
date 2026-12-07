// Der Fuss unter einer Liste, die seitenweise kommt (`useSeitenweise`): wie viel geladen
// ist, und der Knopf für den nächsten Ausschnitt.
//
// Er steht nur da, wenn es mehr gibt — ein Knopf, der nichts mehr holen kann, wäre eine
// Frage ohne Antwort. Die Zahl daneben sagt, dass die Liste nicht vollständig ist: wer
// sonst ans Ende scrollt, hielte die letzte Zeile für die älteste des Kontos.
//
// Eigener Namensraum (`weitereLaden.*`): Kontoauszug, Kontenverwaltung, Verträge und Review benutzen ihn, und
// ein Baustein trägt keinen Bereich in einen anderen (`CLAUDE.md` dieses Ordners).

import { useTranslation } from "react-i18next";
import { Button } from "./Button";

export function WeitereLaden({
  geladen,
  gesamt,
  laedt,
  onLaden,
}: {
  geladen: number;
  gesamt: number;
  laedt: boolean;
  onLaden: () => void;
}) {
  const { t } = useTranslation();
  if (geladen >= gesamt) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "var(--sp-3)", flexWrap: "wrap", marginTop: "var(--sp-3)" }}>
      <span className="hinweis">{t("weitereLaden.stand", { geladen, gesamt })}</span>
      <Button onClick={onLaden} laeuft={laedt}>
        {t("weitereLaden.knopf")}
      </Button>
    </div>
  );
}
