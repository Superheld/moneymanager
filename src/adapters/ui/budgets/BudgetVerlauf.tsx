// Der Verlauf EINES Budgets — zwölf Monate als Balken, darunter die Buchungen des
// gewählten Monats.
//
// Eigene Karte NEBEN der Liste, nicht darin: die Liste steckt schon in einer Karte, und
// eine zweite darin wäre zwei Rahmen um dieselbe Sache (siehe `ui/CLAUDE.md`). Sie steht
// unmittelbar darunter, damit die Zeile, von der man ausgegangen ist, im Blick bleibt.
//
// Gerechnet wird hier nichts: der Verlauf und die Buchungen eines Monats kommen fertig
// aus der Anwendungsschicht (`budgetverlauf`, `budgetzeilen`). **Seit 2026-12-06 fragt die
// Karte sie nach**, statt sie aus einer Sicht zu rechnen, die `budgetbereich` dafür
// mitschickte: im Server-Betrieb ging damit bei jedem Öffnen der Budgets der ganze
// Kontoauszug über die Leitung, für eine Karte, die vielleicht nie aufgeht. Der Preis ist
// ein zweiter Ladevorgang, der gegen einen inzwischen anderen Bestand rechnen KÖNNTE als
// die Zeile darüber; nach jeder Änderung lädt der Bereich ohnehin alles neu (`stand`).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type IstBuchung } from "../../../application";
import { budgetverlauf, budgetzeilen } from "../../dienstzugang";
import { useNachladen } from "../bausteine/useNachladen";
import { Button, Card } from "../bausteine";
import { Auswahl } from "../bausteine/Auswahl";
import { Buchungsliste } from "../bausteine/Buchungsliste";
import { geldFarbe } from "../bausteine/geldFarbe";
import { useGeld } from "../bausteine/einstellungenKontext";
import { VerlaufChart } from "../bausteine/VerlaufChart";
import { Collapsible } from "@base-ui/react/collapsible";
import type { Listenbudget } from "./KategorienListe";

interface Props {
  /** Das Budget, monatlich oder mit Übertrag — der Verlauf ist dieselbe Karte, die Reihe kommt je Sorte. */
  budget: Listenbudget;
  /** Heute als ISO — der Verlauf endet im Monat dieses Datums. */
  heute: string;
  /**
   * Ändert sich, sobald der Bereich neu geladen hat — dann fragt die Karte neu. Sonst
   * zeigte ein offener Verlauf nach einer geänderten Buchung den alten Stand.
   */
  stand: unknown;
  onSchliessen: () => void;
  /**
   * Klick auf eine Buchung der Liste — der Bildschirm darüber öffnet sie.
   *
   * Nicht hier: der Verlauf ist eine ANZEIGE und weiss nichts vom Nachladen. Wer den
   * Dialog aufmacht, muss danach die Sicht neu rechnen lassen, und die gehört dem Screen.
   */
  onBuchung?: (buchung: IstBuchung) => void;
}

export function BudgetVerlauf({ budget, heute, stand, onSchliessen, onBuchung }: Props) {
  const { t } = useTranslation();
  const geld = useGeld();

  const name = budget.art === "monatlich" ? budget.stand.kategorieName : budget.stand.name;
  const budgetId = budget.stand.budget.id;
  const verlauf = useNachladen(() => budgetverlauf(budgetId, heute), [budgetId, heute, stand]);
  const monate = verlauf.wert ?? [];
  /**
   * Vorbelegt (`null`) ist der letzte Monat — derselbe, den die Zeile darüber zeigt. Ohne
   * Auswahl stünde unter dem Chart eine leere Fläche, und der erste Klick ginge dafür
   * drauf, etwas zu sehen, das man schon gelesen hat. Als `null` und nicht als Index, weil
   * die Monate erst nach dem Öffnen ankommen: ein Startwert aus der leeren Reihe wäre -1.
   */
  const [wahl, setGewaehlt] = useState<number | null>(null);
  const gewaehlt = Math.min(wahl ?? monate.length - 1, monate.length - 1);
  /**
   * Ob die Buchungen des Monats aufgeklappt sind. Vorbelegt OFFEN — wer einen Monat im
   * Chart anklickt, will sehen, was drin ist; dieselbe Wahl klappt ihn deshalb auch
   * wieder auf, falls er zu war.
   */
  const [offen, setOffen] = useState(true);
  const waehle = (i: number) => {
    setGewaehlt(i);
    setOffen(true);
  };
  const monat = monate[gewaehlt];

  const zeilen = useNachladen(
    monat ? () => budgetzeilen(budgetId, monat.von, monat.bis) : null,
    [budgetId, monat?.von, monat?.bis, stand],
  );

  if (verlauf.wert === null) {
    return (
      <Card title={t("budgets.verlaufTitel", { name })} action={<Button variant="ghost" onClick={onSchliessen}>{t("budgets.verlaufSchliessen")}</Button>}>
        <div className="muted">{verlauf.laedt ? t("budgets.verlaufLaedt") : null}</div>
      </Card>
    );
  }

  if (monate.length === 0) {
    return (
      <Card title={t("budgets.verlaufTitel", { name })} action={<Button variant="ghost" onClick={onSchliessen}>{t("budgets.verlaufSchliessen")}</Button>}>
        <div className="muted">{t("budgets.verlaufVorStart")}</div>
      </Card>
    );
  }

  return (
    <Card
      title={t("budgets.verlaufTitel", { name })}
      subtitle={t("budgets.verlaufUntertitel", { monate: monate.length })}
      action={
        <span className="tabellenfilter" style={{ display: "inline-flex", gap: "var(--sp-2)", alignItems: "center", flexWrap: "wrap" }}>
          <Auswahl
            ariaLabel={t("budgets.verlaufMonatWaehlen")}
            wert={String(gewaehlt)}
            aufAenderung={(v) => waehle(Number(v))}
            optionen={monate.map((m, i) => ({ wert: String(i), text: m.monat }))}
          />
          <Button variant="ghost" onClick={onSchliessen}>{t("budgets.verlaufSchliessen")}</Button>
        </span>
      }
    >
      <VerlaufChart
        monate={monate}
        // Mit Übertrag die Form der Rücklage: Balken je Monat und der Stand als Linie darüber.
        art={budget.art === "monatlich" ? "monatlich" : "ruecklage"}
        aktivIndex={gewaehlt}
        onMonatClick={waehle}
      />

      {/* Die Monatszeile sieht aus wie eine aufgeklappte Zeile der Monatskarten in der
          Übersicht (Pfeil, getönte Fläche, Liste direkt darunter) und verhält sich auch so:
          ein Klick klappt die Buchungen zu. Vorher stand sie als lose Textzeile über der
          Liste, und man sah nicht, dass beides zusammengehört.
          Base UI `Collapsible`: Rolle, Tasten und `aria-controls` kommen von dort; die Zeile
          bleibt ein `div`, damit ihr Flex-Layout unverändert bleibt. */}
      <Collapsible.Root open={offen} onOpenChange={setOffen}>
      <Collapsible.Trigger
        nativeButton={false}
        render={<div />}
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: "var(--sp-3)",
          flexWrap: "wrap",
          marginTop: "var(--sp-4)",
          padding: "9px 10px",
          borderTop: "1px solid var(--line)",
          borderBottom: "1px solid var(--line-soft)",
          cursor: "pointer",
          background: offen ? "var(--accent-soft)" : "transparent",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "baseline", gap: "var(--sp-2)", flexWrap: "wrap" }}>
          <span style={{ fontWeight: "var(--fw-bold)" }}>
            <span style={{ color: "var(--ink-3)", marginRight: 6 }}>{offen ? "▾" : "▸"}</span>
            {monat.monat}
          </span>
          {/* Die Stufe im Chart braucht ihren Grund neben sich, sonst liest sie sich wie
              ein Rechenfehler. */}
          {monat.zufuehrungVorher != null && (
            <span style={{ fontSize: "var(--fs-2xs)", color: "var(--accent-deep)", fontWeight: "var(--fw-semi)" }}>
              {t("budgets.rahmenGeaendert", {
                vorher: geld.formatMitSymbol(monat.zufuehrungVorher),
                jetzt: geld.formatMitSymbol(monat.zufuehrung),
              })}
            </span>
          )}
        </span>
        <span style={{ display: "inline-flex", gap: "var(--sp-3)", alignItems: "baseline", flexWrap: "wrap" }}>
          {/* Ohne Rahmen gibt es keinen Rest — „−70,00 von 0,00" läse sich als heftig
              überzogen, obwohl damals niemand etwas überzogen hat. */}
          {monat.ohnePlan ? (
            <span className="num" style={{ fontSize: "var(--fs-sm)", whiteSpace: "nowrap" }}>
              <span className="muted">{t(monat.verbraucht < 0 ? "budgets.verlaufOhnePlanZurueck" : "budgets.verlaufOhnePlan", { verbraucht: geld.formatMitSymbol(Math.abs(monat.verbraucht)) })}</span>
            </span>
          ) : (
            <span className="num" style={{ fontSize: "var(--fs-sm)", whiteSpace: "nowrap" }}>
              <span style={{ fontWeight: "var(--fw-bold)", color: geldFarbe(monat.rest) }}>{geld.format(monat.rest)}</span>
              <span className="muted"> {t("uebersicht.vonRahmen", { rahmen: geld.formatMitSymbol(monat.verfuegbar) })}</span>
            </span>
          )}
          {/* Auch ohne Rahmen: zurückgekommen ist es trotzdem. Bei negativem Verbrauch
              ohne Rahmen sagt der Satz davor es schon — dann nicht zweimal. */}
          {(monat.zurueck ?? 0) > 0 && !(monat.ohnePlan && monat.verbraucht < 0) && (
            <span className="num muted" data-zurueck-text="" style={{ fontSize: "var(--fs-2xs)", whiteSpace: "nowrap" }}>
              {t("budgets.davonZurueck", { betrag: geld.formatMitSymbol(monat.zurueck ?? 0) })}
            </span>
          )}
        </span>
      </Collapsible.Trigger>

      <Collapsible.Panel>
        <Buchungsliste
          zeilen={zeilen.wert}
          leer={t("budgets.verlaufMonatLeer", { monat: monat.monat })}
          onBuchung={onBuchung}
          summe
        />
      </Collapsible.Panel>
      </Collapsible.Root>
    </Card>
  );
}
