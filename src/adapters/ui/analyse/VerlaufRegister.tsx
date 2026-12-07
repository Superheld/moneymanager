// Register „Verlauf" — was Monat für Monat geflossen ist, und darunter, wofür.
//
// Seit 2026-11-11 trägt es die Auswertung eines Monats SELBST: ein Klick auf einen Monat
// (im Chart oder in der Tabelle) öffnet unter der Karte die Aufschlüsselung dieses Monats
// nach Kategorien. Vorher stand sie im Register „Kategorien", das denselben Monat
// mitführte — man klickte hier und musste dort nachsehen.
//
// **Seit 2026-11-15 beantwortet es ZWEI Fragen**, und die Wahl zwischen ihnen steht über
// allem anderen in der Karte: „Wofür ging Geld raus?" (Auszahlungen, die Sicht von
// vorher) und „Was hat der Monat gekostet?" (die Ergebnisrechnung je Monat,
// `KostenVerlauf`). Die Frage ist von der Darstellung unabhängig und hat deshalb einen
// eigenen Umschalter — zwei Fragen in EINER Leiste mit „Fluss · Saldo · Tabelle" läsen
// sich als fünf Ansichten derselben Zahlen, und genau das sind sie nicht: eine Zahl
// gehört entweder in die Auszahlungs- oder in die Kostensicht, nie in beide.
//
// Zeitraum, gewählter Monat und Darstellung gehören diesem Register allein. Sie liegen
// trotzdem im Screen (`zustand`), damit ein Wechsel des Reiters sie nicht verwirft.
//
// Seit 2026-12-07 kommen Monate, Summen und Schnitte fertig (`analyseverlauf`), die
// Kostensicht ebenso (`analysekosten`, nur wenn sie gefragt ist) — geholt im Screen, damit
// ein Reiterwechsel nicht neu fragt. Bis die erste Antwort da ist, steht die Karte mit
// ihren Wählern und einem Satz dafür da.

import { useTranslation } from "react-i18next";
import type { IstBuchung, Kostensicht, Verlaufssicht, Zeitraum } from "../../../application";
import { Card, DataTable, KPIStat } from "../bausteine";
import { useGeld } from "../bausteine/einstellungenKontext";
import { geldFarbe, geldTon } from "../bausteine/geldFarbe";
import { Umschalter } from "../bausteine/Umschalter";
import { Auswahl } from "../bausteine/Auswahl";
import { Aufschluesselung } from "./Aufschluesselung";
import { KostenVerlauf, type KostenAnsicht } from "./KostenVerlauf";
import { MonatsFlussChart } from "./MonatsFlussChart";
import { SaldoVerlaufChart } from "./SaldoVerlaufChart";
import { Filterleiste, ZeitraumWahl } from "./ZeitraumWahl";

export interface VerlaufZustand {
  readonly zeitraum: Zeitraum;
  /** „YYYY-MM" des gewählten Monats — als Label, nicht als Index: der Index verschiebt sich, wenn der Zeitraum wechselt. */
  readonly monat: string | null;
  /**
   * Dieselben Monatsdaten in drei Darstellungen. Vorher standen alle drei untereinander —
   * dreimal dieselbe Information. Jetzt eine Fläche, umschaltbar.
   */
  readonly ansicht: "fluss" | "saldo" | "tabelle";
  /** Welche Frage der Verlauf beantwortet — Auszahlungen oder Kosten (siehe Kopf). */
  readonly frage: "ausgaben" | "kosten";
  /**
   * Die Darstellung der Kostensicht, getrennt von `ansicht`: einen Saldo hat sie nicht —
   * ein Kontostand ist Liquidität, keine Kosten —, und mit EINEM gemeinsamen Feld stünde
   * nach dem Wechsel der Frage eine Ansicht gewählt, die es dort nicht gibt.
   */
  readonly kostenAnsicht: KostenAnsicht;
}

export const VERLAUF_ANFANG: VerlaufZustand = { zeitraum: "12", monat: null, ansicht: "fluss", frage: "ausgaben", kostenAnsicht: "diagramm" };

export function VerlaufRegister({
  sicht,
  kosten: kostensicht,
  stand,
  zustand,
  setZustand,
  onBuchung,
}: {
  /** Die Monate des Zeitraums; `null`, bis die erste Antwort da ist. */
  sicht: Verlaufssicht | null;
  /** Die Kostensicht — nur geholt, solange die Kostenfrage gestellt ist. */
  kosten: Kostensicht | null;
  /** Der Stand des Bildschirms, für die Aufschlüsselung eines Monats. */
  stand: number;
  zustand: VerlaufZustand;
  setZustand: (z: VerlaufZustand) => void;
  onBuchung: (b: IstBuchung) => void;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const verlauf = sicht?.monate ?? [];
  const kostenfrage = zustand.frage === "kosten";
  const kosten = kostenfrage ? kostensicht : null;

  const monat = verlauf.find((m) => m.label === zustand.monat) ?? null;
  const aktivIndex = monat ? verlauf.indexOf(monat) : null;
  const waehlen = (label: string | null) => setZustand({ ...zustand, monat: label === zustand.monat ? null : label });

  /**
   * Kennzahlen — über den ganzen Zeitraum oder über den gewählten Monat. Der Durchschnitt
   * bleibt IMMER der des Zeitraums: er ist der Massstab, gegen den ein einzelner Monat
   * etwas aussagt.
   */
  const oeEin = sicht?.schnittEinnahmen ?? 0;
  const oeAus = sicht?.schnittAusgaben ?? 0;
  const summeEin = monat ? monat.einnahmen : (sicht?.einnahmen ?? 0);
  const summeAus = monat ? monat.ausgaben : (sicht?.ausgaben ?? 0);
  const netto = summeEin + summeAus;
  const saldoJetzt = sicht?.saldo ?? 0;

  /** „+12 %" / „−8 %" als Zusatz an einer Kennzahl; U+2212 wie überall beim Geld. */
  function vergleich(wert: number, schnitt: number): string | undefined {
    if (!monat || schnitt === 0) return undefined;
    const a = Math.round(((wert - schnitt) / Math.abs(schnitt)) * 100);
    if (a === 0) return undefined;
    return t("historie.vsDurchschnitt", { prozent: (a > 0 ? "+" : "−") + Math.abs(a) });
  }

  // Monat direkt wählbar — der Klick auf den Chart macht dasselbe, ist bei vielen
  // Monaten aber Zielübung. Beide schreiben denselben Zustand.
  const monatWahl = (
    <Auswahl
      ariaLabel={t("historie.monatWaehlen")}
      wert={zustand.monat ?? ""}
      aufAenderung={(v) => setZustand({ ...zustand, monat: v === "" ? null : v })}
      optionen={[{ wert: "", text: t("historie.alleMonate") }, ...verlauf.map((m) => ({ wert: m.label, text: m.label }))]}
    />
  );

  return (
    <>
      <Card
        title={t("historie.verlaufTitel")}
        subtitle={kostenfrage ? t(`historie.kosten.untertitel.${zustand.kostenAnsicht}`) : t(`historie.verlauf.${zustand.ansicht}`)}
        action={
          <Filterleiste>
            {/* Der Monat öffnet die Aufschlüsselung nach Kategorien — die gehört zur
                Ausgabenfrage. In der Kostensicht stellte das Feld nichts ein. */}
            {!kostenfrage && monatWahl}
            <ZeitraumWahl wert={zustand.zeitraum} aufAenderung={(z) => setZustand({ ...zustand, zeitraum: z, monat: null })} />
          </Filterleiste>
        }
      >
        {/* Die Frage zuerst: sie entscheidet, was alles darunter bedeutet — Kennzahlen,
            Darstellung und Tabelle. Ausgeschrieben als Frage, weil „Ausgaben · Kosten"
            für die meisten dasselbe Wort zweimal wäre. */}
        <Umschalter
          label={t("historie.frageWahl")}
          optionen={(["ausgaben", "kosten"] as const).map((f) => ({ wert: f, text: t(`historie.frage.${f}`) }))}
          wert={zustand.frage}
          aufAendern={(f) => setZustand({ ...zustand, frage: f })}
          style={{ marginBottom: "var(--sp-4)" }}
        />

        {kosten && (
          <KostenVerlauf verlauf={kosten} ansicht={zustand.kostenAnsicht} aufAnsicht={(a) => setZustand({ ...zustand, kostenAnsicht: a })} />
        )}
        {((kostenfrage && !kosten) || (!kostenfrage && !sicht)) && <div className="hinweis">{t("analyse.laedt")}</div>}

        {!kostenfrage && sicht && (<>
        {/* Alle fünf tragen GERICHTETES Geld, also kommt die Farbe aus dem Vorzeichen
            (`bausteine/geldFarbe`). */}
        <div className="kpis" style={{ marginTop: 0, marginBottom: "var(--sp-3)" }}>
          <KPIStat size="chip" label={monat ? t("historie.kpiEinnahmenMonat", { monat: monat.label }) : t("historie.kpiEinnahmen")}
            value={geld.format(summeEin)} unit={geld.symbol} tone={geldTon(summeEin)} meta={vergleich(summeEin, oeEin)} />
          <KPIStat size="chip" label={monat ? t("historie.kpiAusgabenMonat", { monat: monat.label }) : t("historie.kpiAusgaben")}
            value={geld.format(summeAus)} unit={geld.symbol} tone={geldTon(summeAus)} meta={vergleich(summeAus, oeAus)} />
          <KPIStat size="chip" label={t("historie.kpiNetto")} value={geld.format(netto, { mitVorzeichen: true })} unit={geld.symbol} tone={geldTon(netto)} />
          {/* Der Massstab: was ein Monat im Schnitt kostet — auch bei gewähltem Monat. */}
          <KPIStat size="chip" label={t("historie.kpiOeAusgaben")} value={geld.format(oeAus)} unit={geld.symbol} tone={geldTon(oeAus)} />
          <KPIStat size="chip" label={t("historie.kpiSaldo")} value={geld.format(saldoJetzt)} unit={geld.symbol} tone={geldTon(saldoJetzt)} />
        </div>

        <Umschalter
          label={t("historie.ansichtWahl")}
          optionen={(["fluss", "saldo", "tabelle"] as const).map((a) => ({ wert: a, text: t(`historie.ansicht.${a}`) }))}
          wert={zustand.ansicht}
          aufAendern={(a) => setZustand({ ...zustand, ansicht: a })}
          style={{ marginBottom: "var(--sp-3)" }}
        />

        {verlauf.length > 0 && zustand.ansicht === "fluss" && (
          <MonatsFlussChart
            labels={verlauf.map((m) => m.label)}
            einnahmen={verlauf.map((m) => m.einnahmen)}
            ausgaben={verlauf.map((m) => -m.ausgaben)}
            onMonatClick={(i) => waehlen(verlauf[i].label)}
            aktivIndex={aktivIndex}
          />
        )}

        {verlauf.length > 0 && zustand.ansicht === "saldo" && (
          <SaldoVerlaufChart labels={verlauf.map((m) => m.label)} werte={verlauf.map((m) => m.saldo)} legende={t("historie.saldoLegende")} />
        )}

        {verlauf.length > 0 && zustand.ansicht === "tabelle" && (
          <DataTable
            sortable
            pageSize={24}
            onRowClick={(m) => waehlen(m.label)}
            istAktiv={(m) => m.label === zustand.monat}
            columns={[
              { key: "label", label: t("historie.spalteMonat") },
              { key: "einnahmen", label: `${t("historie.spalteEinnahmen")} ${geld.symbol}`, align: "right", render: (m) => (m.einnahmen ? geld.format(m.einnahmen) : "—") },
              { key: "ausgaben", label: `${t("historie.spalteAusgaben")} ${geld.symbol}`, align: "right", render: (m) => (m.ausgaben ? geld.format(m.ausgaben) : "—") },
              { key: "netto", label: `${t("historie.spalteNetto")} ${geld.symbol}`, align: "right", render: (m) => <span style={{ color: geldFarbe(m.netto), fontWeight: "var(--fw-bold)" }}>{geld.format(m.netto, { mitVorzeichen: true })}</span> },
              { key: "umschichtung", label: `${t("historie.spalteUmschichtung")} ${geld.symbol}`, align: "right", render: (m) => (m.umschichtung ? geld.format(m.umschichtung, { mitVorzeichen: true }) : "—") },
              { key: "saldo", label: `${t("historie.spalteSaldo")} ${geld.symbol}`, align: "right", render: (m) => geld.format(m.saldo, { mitVorzeichen: true }) },
            ]}
            rows={[...verlauf].reverse()}
          />
        )}

        {!monat && zustand.ansicht !== "saldo" && (
          <div className="hinweis" style={{ marginTop: "var(--sp-3)" }}>{t("historie.monatAnklicken")}</div>
        )}
        </>)}
      </Card>

      {/* Neben der Karte, nicht darin — keine Karte in einer Karte. Der `key` lässt die
          Aufschlüsselung bei jedem Monat zugeklappt beginnen. Nur zur Ausgabenfrage: sie
          schlüsselt Auszahlungen auf, und unter der Kostensicht stünden zwei Rechnungen
          übereinander, die nicht aufeinander aufgehen. Der gewählte Monat bleibt im
          Zustand und ist nach dem Zurückschalten wieder da. */}
      {monat && !kostenfrage && (
        <Card title={t("historie.monatAuswertung", { monat: monat.label })} subtitle={t("historie.monatAuswertungUntertitel")}>
          <Aufschluesselung key={monat.label} von={`${monat.label}-01`} bis={`${monat.label}-01`} stand={stand} onBuchung={onBuchung} />
        </Card>
      )}
    </>
  );
}
