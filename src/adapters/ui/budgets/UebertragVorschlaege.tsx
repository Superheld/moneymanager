// Vorschläge für Budgets mit Übertrag — wofür sich nach den bisherigen Ausgaben eines lohnt:
// Kategorien, in denen nur in wenigen Monaten etwas anfällt, dann aber viel.
//
// Diese Karte ist zweimal umgezogen. Bis 2026-11-16 stand der Vorschlag hier im Bereich
// Budgets, mit einer Spalte „Art" in derselben Tabelle wie die monatlichen; wer übernahm,
// fand das Ergebnis im Bereich Rücklagen. Dann stand er dort. Seit 2026-11-30 steht, was
// er anlegt, wieder hier (Budget mit Übertrag), und die Regel von damals gilt weiter:
// jeder Bereich schlägt nur vor, was in ihm landet. Eingestuft wird an einer Stelle
// (`application/budgets/ausgabenvorschlaege.ts`), damit keine Kategorie in beiden Karten steht —
// deshalb eine EIGENE Karte unter der der monatlichen und keine Spalte „Art".
//
// Die Schwankung fehlt als Spalte: hier ist der eine teure Monat der Zweck, nicht der
// Ausreisser; eine Warnpille stünde als Warnung vor dem Erwarteten da.
//
// Ist nichts vorzuschlagen, steht die Karte nicht da — ein Nachtrag, kein Einstieg.

import { useTranslation } from "react-i18next";
import type { Uebertragvorschlag } from "../../../application";
import { Card, DataTable } from "../bausteine";
import { IconButton, IconLeiste } from "../bausteine/IconButton";
import { useGeld } from "../bausteine/einstellungenKontext";

export function UebertragVorschlaege({
  vorschlaege,
  onUebernehmen,
  onVerwerfen,
}: {
  vorschlaege: readonly Uebertragvorschlag[];
  onUebernehmen: (v: Uebertragvorschlag) => void;
  onVerwerfen: (v: Uebertragvorschlag) => void;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  if (vorschlaege.length === 0) return null;

  return (
    <Card
      title={t("budgets.uebertragVorschlaege.titel")}
      subtitle={t("budgets.uebertragVorschlaege.untertitel", { count: vorschlaege.length })}
    >
      <p className="hinweis" style={{ margin: "0 0 var(--sp-3)" }}>
        {t("budgets.uebertragVorschlaege.hinweis")}
      </p>
      <DataTable
        sortable
        pageSize={10}
        columns={[
          { key: "kategorie", label: t("budgets.uebertragVorschlaege.spalteKategorie"), schmal: "titel", render: (v: Uebertragvorschlag) => v.name },
          {
            key: "bisher",
            label: `${t("budgets.uebertragVorschlaege.spalteBisher")} ${geld.symbol}`,
            align: "right",
            // Schmal: Kategorie, vorgeschlagener Betrag, darunter was bisher war und die
            // Knöpfe. Die Zahl der Monate fällt weg — sie stützt den Vorschlag, trägt ihn
            // aber nicht.
            schmal: "zweitzeile",
            zweitzeileName: t("budgets.uebertragVorschlaege.spalteBisher"),
            // Ohne die Vertragsraten, wie in der Karte der monatlichen: kein Budget zählt sie.
            sortValue: (v: Uebertragvorschlag) => v.steuerbar,
            render: (v: Uebertragvorschlag) => geld.format(v.steuerbar),
          },
          {
            key: "vorschlag",
            label: `${t("budgets.uebertragVorschlaege.spalteVorschlag")} ${geld.symbol}`,
            align: "right",
            schmal: "wert",
            sortValue: (v: Uebertragvorschlag) => v.vorschlag,
            render: (v: Uebertragvorschlag) => <b>{geld.format(v.vorschlag)}</b>,
          },
          { key: "monate", label: t("budgets.uebertragVorschlaege.spalteMonate"), align: "right", render: (v: Uebertragvorschlag) => String(v.monate) },
          {
            key: "_a",
            label: "",
            align: "right",
            sortable: false,
            schmal: "zweitzeile",
            render: (v: Uebertragvorschlag) => (
              <IconLeiste>
                <IconButton icon="uebernehmen" label={t("budgets.uebertragVorschlaege.uebernehmen")} onClick={() => onUebernehmen(v)} />
                <IconButton icon="verwerfen" label={t("budgets.uebertragVorschlaege.verwerfen")} onClick={() => onVerwerfen(v)} />
              </IconLeiste>
            ),
          },
        ]}
        rows={[...vorschlaege]}
      />
    </Card>
  );
}
