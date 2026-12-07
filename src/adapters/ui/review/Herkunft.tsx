// Woher der Vorschlag einer Zeile in der Review-Inbox stammt — die kleine Erklärung unter
// dem Empfänger.
//
// Bis 2026-11-10 stand sie in `ReviewScreen.tsx` (K3 der Oberflächenliste). Bis 2026-12-07
// rechnete sie die Begründung eines Vorschlags des Modells selbst (`vorschlagsbefundFuer`
// mit den Quellen der Kategorisierungskette samt Modell); jetzt kommt sie fertig mit der
// Zeile (`inbox`, `application/inboxsicht.ts`).

import { useTranslation } from "react-i18next";
import type { Kategorie, Vorschlagsbegruendung } from "../../../application";
import type { Umsatz } from "../../../application/import";
import { Pill } from "../bausteine";

/**
 * Woher der Vorschlag dieser Zeile kommt — und beim Modell, woran es lag.
 *
 * Die Begründung steht nur da, wenn die Kette am Ort der Daten heute noch dieselbe Kategorie
 * vorschlägt wie gespeichert — sonst erklärte sie etwas anderes, als in der Zeile steht.
 */
export function Herkunft({
  umsatz,
  begruendung,
  katById,
}: {
  umsatz: Umsatz;
  begruendung?: Vorschlagsbegruendung;
  katById: ReadonlyMap<string, Kategorie>;
}) {
  const { t } = useTranslation();
  const quelle = umsatz.vorschlag?.quelle;
  if (!quelle) return null;

  // Was den Abstand zur Zweitbesten machte — die Posten, die zur Gewinnerin zogen, und
  // die Grundneigung, wenn sie mitentschied.
  const ausschlag = begruendung
    ? [...begruendung.ausschlag, ...(begruendung.grundneigung ? [t("training.erklaerung.grundneigung")] : [])]
    : [];

  return (
    <div style={{ marginTop: 4, display: "flex", gap: "var(--sp-2)", alignItems: "center", flexWrap: "wrap" }}>
      <span title={t(`review.herkunftTitel.${quelle}`)}>
        {/* „ok" fuer alles, was auf einer ANGABE beruht (Umbuchung, Vertrag, Datei),
            „neutral" fuer die Schaetzung des Modells, „plan" fuer die eigene Hand. */}
        <Pill variant={quelle === "manuell" ? "plan" : quelle === "ki" ? "neutral" : "ok"}>
          {t(`review.herkunft.${quelle}`)}
        </Pill>
      </span>
      {begruendung && (
        <span
          className="muted"
          style={{ fontSize: "var(--fs-2xs)" }}
          title={begruendung.kandidaten?.map((k) => `${Math.round(k.wahrscheinlichkeit * 100)} % ${katById.get(k.kategorieId)?.name ?? k.kategorieId}`).join("  ")}
        >
          {t("review.begruendungSicher", { wert: `${Math.round(begruendung.sicherheit * 100)} %` })}
          {ausschlag.length > 0 && ` · ${t("review.begruendungAusschlag", { merkmale: ausschlag.join(", ") })}`}
        </span>
      )}
    </div>
  );
}
