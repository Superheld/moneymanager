// Der Verlauf EINER Rücklage — zwölf Monate als Balken mit dem Stand als Linie, darunter die
// Aufrechnung des gewählten Monats und die Buchungen, die sie in ihm getragen hat.
//
// Seit Paket 4 (ADR-0006) für jede Rücklage, beide Sorten; bis dahin hatte nur das
// aufbauende Budget einen Verlauf (`budgets/BudgetVerlauf`). Der Chart ist derselbe
// (`bausteine/VerlaufChart`, Form `ruecklage`), die Zahlen kommen fertig aus der
// Anwendungsschicht (`ruecklageVerlauf`, `ruecklagezeilen`).
//
// **Seit 2026-12-06 fragt die Karte sie nach**, statt sie aus einer Sicht zu rechnen, die
// `ruecklagen` dafür mitschickte — im Server-Betrieb ging damit bei jedem Öffnen des
// Bereichs der ganze Kontoauszug über die Leitung. Nach jedem Neuladen des Bereichs
// (`stand`) fragt sie neu.
//
// Eigene Karte NEBEN der Liste, nicht darin (`ui/CLAUDE.md`, keine Karte in einer Karte).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type IstBuchung, type Ruecklage } from "../../../application";
import { ruecklageVerlauf, ruecklagezeilen } from "../../dienstzugang";
import { useNachladen } from "../bausteine/useNachladen";
import { Button, Card } from "../bausteine";
import { Auswahl } from "../bausteine/Auswahl";
import { Buchungsliste } from "../bausteine/Buchungsliste";
import { VerlaufChart } from "../bausteine/VerlaufChart";
import { geldFarbe } from "../bausteine/geldFarbe";
import { useGeld } from "../bausteine/einstellungenKontext";
import { Fortschreibung } from "./Fortschreibung";

export function RuecklageVerlauf({
  stand,
  ruecklage,
  heute,
  onSchliessen,
  onBuchung,
}: {
  /** Ändert sich, sobald der Bereich neu geladen hat — dann fragt die Karte neu. */
  stand: unknown;
  ruecklage: Ruecklage;
  heute: string;
  onSchliessen: () => void;
  /** Klick auf eine Buchung der Liste — der Screen öffnet sie und rechnet danach neu. */
  onBuchung?: (buchung: IstBuchung) => void;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const verlauf = useNachladen(() => ruecklageVerlauf(ruecklage.id, heute), [ruecklage.id, heute, stand]);
  const monate = verlauf.wert?.monate ?? [];
  // Der Wertverlust als zweite Linie — nur mit Kauf und Nutzungsdauer, und ab dem Kauf,
  // auch wenn der vor dem Beginn der Rücklage liegt.
  const wertverlust = verlauf.wert?.wertverlust ?? [];
  // Vorbelegt (`null`) ist der letzte Monat — derselbe, den die Zeile darüber zeigt. Kein
  // Index als Startwert: die Monate kommen erst nach dem Öffnen an.
  const [wahl, setGewaehlt] = useState<number | null>(null);
  const gewaehlt = Math.min(wahl ?? monate.length - 1, monate.length - 1);
  const monat = monate[gewaehlt];
  const zeilen = useNachladen(
    monat ? () => ruecklagezeilen(ruecklage.id, monat.von, monat.bis) : null,
    [ruecklage.id, monat?.von, monat?.bis, stand],
  );
  const titel = t("ruecklagen.verlaufTitel", { name: ruecklage.bezeichnung });
  const schliessen = <Button variant="ghost" onClick={onSchliessen}>{t("ruecklagen.verlaufSchliessen")}</Button>;

  if (verlauf.wert === null) {
    return (
      <Card title={titel} action={schliessen}>
        <div className="muted">{verlauf.laedt ? t("ruecklagen.verlaufLaedt") : null}</div>
      </Card>
    );
  }

  if (!monat) {
    return (
      <Card title={titel} action={schliessen}>
        <div className="muted">{t("ruecklagen.verlaufVorBeginn")}</div>
      </Card>
    );
  }

  return (
    <Card
      title={titel}
      // Mit Wertverlust stehen vor dem Beginn weitere Monate im Bild — gezählt wird, was zu sehen ist.
      subtitle={t("ruecklagen.verlaufUntertitel", { monate: new Set([...monate.map((m) => m.monat), ...wertverlust.map((p) => p.monat)]).size })}
      action={
        <span className="tabellenfilter" style={{ display: "inline-flex", gap: "var(--sp-2)", alignItems: "center", flexWrap: "wrap" }}>
          <Auswahl
            ariaLabel={t("ruecklagen.verlaufMonatWaehlen")}
            wert={String(gewaehlt)}
            aufAenderung={(v) => setGewaehlt(Number(v))}
            optionen={monate.map((m, i) => ({ wert: String(i), text: m.monat }))}
          />
          {schliessen}
        </span>
      }
    >
      <VerlaufChart
        monate={monate}
        art="ruecklage"
        aktivIndex={gewaehlt}
        onMonatClick={setGewaehlt}
        zweiteLinie={wertverlust.length > 0 ? { name: t("ruecklagen.wertverlust.legende"), punkte: wertverlust } : undefined}
      />
      <div
        style={{
          display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "var(--sp-3)", flexWrap: "wrap",
          marginTop: "var(--sp-4)", padding: "9px 10px", borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line-soft)",
        }}
      >
        <span style={{ fontWeight: "var(--fw-bold)" }}>{monat.monat}</span>
        <span style={{ display: "inline-flex", gap: "var(--sp-3)", alignItems: "baseline", flexWrap: "wrap" }}>
          <Fortschreibung monat={monat} />
          <span className="num" style={{ fontSize: "var(--fs-sm)", whiteSpace: "nowrap", fontWeight: "var(--fw-bold)", color: geldFarbe(monat.rest) }}>
            {geld.formatMitSymbol(monat.rest)}
          </span>
        </span>
      </div>
      <Buchungsliste zeilen={zeilen.wert} leer={t("ruecklagen.verlaufMonatLeer", { monat: monat.monat })} onBuchung={onBuchung} summe />
    </Card>
  );
}
