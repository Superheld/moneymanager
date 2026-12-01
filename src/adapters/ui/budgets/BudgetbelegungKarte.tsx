// Wo das Geld der Budgets liegt — je Konto, was dort für Budgets mit Übertrag gebunden
// ist, was davon gedeckt ist, der Kontostand und was frei bleibt.
//
// Das Gegenstück zu „Wo das Geld liegt" im Bereich Rücklagen, mit derselben Tabelle
// (`bausteine/BelegungTabelle`) und derselben Belegung wie „Gebunden auf …" im
// Kontoauszug: liegt auf dem Konto auch eine Rücklage, steht sie mit dabei, und beide
// Bereiche zeigen für dasselbe Konto dieselben Zahlen.
//
// Ein Budget mit Übertrag OHNE Konto steht am Ende in einem Satz: sein Stand ist reine
// Rechnung, und das soll man wissen, bevor man die Karte für vollständig hält.
//
// Gerechnet und ausgewählt wird nichts; die Sicht kommt fertig aus `budgetbelegung`.

import { useTranslation } from "react-i18next";
import type { Budgetbelegung } from "../../../application";
import { Card } from "../bausteine";
import { BelegungTabelle } from "../bausteine/BelegungTabelle";

const KONTOTITEL = { margin: "0 0 var(--sp-2)", fontSize: "var(--fs-body)", fontWeight: "var(--fw-bold)" } as const;

export function BudgetbelegungKarte({ sicht }: { sicht: Budgetbelegung }) {
  const { t } = useTranslation();
  // Ohne ein Budget mit Übertrag gibt es nichts zu sagen: ein monatliches Budget bindet
  // kein Geld, sein Rest verfällt.
  if (sicht.konten.length === 0 && sicht.ohneKonto.length === 0) return null;

  return (
    <Card title={t("budgets.belegung.titel")} subtitle={t("budgets.belegung.untertitel")}>
      {sicht.konten.map((k, i) => (
        <section key={k.kontoId} className={i > 0 ? "abschnitt" : undefined} aria-label={k.konto}>
          <h3 style={KONTOTITEL}>{k.konto}</h3>
          <BelegungTabelle belegung={k.belegung} namen={sicht.namen} arten={sicht.arten} hinweis={sicht.hinweise.get(k.kontoId)} />
        </section>
      ))}
      {/* Eine Einschränkung, keine Erklärung: für diese Budgets gibt es keinen Stand,
          gegen den jemand etwas hält. Deshalb offen. */}
      {sicht.ohneKonto.length > 0 && (
        <p className={sicht.konten.length > 0 ? "hinweis abschnitt" : "hinweis"} style={{ marginBottom: 0 }}>
          {t("budgets.belegung.ohneKonto", { count: sicht.ohneKonto.length, namen: sicht.ohneKonto.join(", ") })}
        </p>
      )}
    </Card>
  );
}
