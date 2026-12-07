// Übersicht — was JETZT gilt, und sonst nichts.
//
// Drei Blöcke, und die Reihenfolge ist die Reihenfolge der Fragen. Oben die drei
// Monatskarten (laufender Monat plus die beiden folgenden) — „wie geht dieser Monat
// aus". Darunter, nebeneinander, die beiden Seiten desselben Monats: was in ihm noch da
// ist (Budgets) und was aus ihm noch abgeht (Vorschau). Ganz unten die Bestände, die von
// keinem Monat abhängen: Depot und die Stände je Kontoklasse.
//
// **Die Vorschau stand bis 2026-09-13 zwischen Monatskarten und Budgets**, die Stände
// darüber. Beide standen damit allein über die volle Breite, obwohl keine von beiden sie
// braucht — und das Wichtigste, die Budgets, rutschte dadurch unter den Falz. Neben dem,
// was es erklärt, steht jetzt jedes von beiden: die Vorschau nennt die Zahlungen, aus
// denen der Budgetrest daneben schrumpft.
//
// Alles, was einen ZEITRAUM auswertet — Verlauf,
// Kennzahlen, Aufschlüsselung nach Kategorien — ist 2026-08-19 in den Bereich „Analyse"
// gezogen. Vorher hing das an einem Screen, den man erst nach unten scrollen musste,
// bis die Kategorien kamen; und die Frage „wie stehe ich gerade da?" ging dabei unter.
//
// Der Screen RECHNET NICHTS. Er lud vorher sechs Repositories selbst zusammen und rief
// damit die Kernfunktionen auf — und genau dabei ging die Vertragsregel verloren: die
// Karten oben bekamen eine gefilterte Buchungsliste, die Budgetliste darunter die
// ungefilterte, und dasselbe Budget stand im selben Bild mit zwei verschiedenen Werten.
// Seit 2026-08-19 kommt alles fertig aus `uebersichtLaden` (Anwendungsschicht).
//
// Der Monatsumschalter geht ausdrücklich nur nach HINTEN. Ein Budget in der Zukunft hat
// keinen Verbrauch, es gäbe also nichts zu zeigen — was kommt, steht in den Karten
// darüber. **Ein anderer Monat wird nachgefragt** (`budgetmonat`, seit 2026-12-06), ebenso
// die Buchungen eines aufgeklappten Budgets (`budgetzeilen`) und die Buchung hinter einer
// Zeile der Monatskarten (`buchungLaden`). Bis dahin rechnete der Screen das aus einer
// Sicht, die `uebersicht` mitschickte — im Server-Betrieb ging damit bei jedem Öffnen der
// ganze Kontoauszug über die Leitung. Gerechnet wird weiter mit denselben Funktionen, nur
// dort, wo die Daten liegen.
//
// **Die Karte „Budgets" zeigt beide Arten von Budgets**, die mit Übertrag unter den
// monatlichen. Vom 2026-11-15 bis Migration 90 standen dort nur die monatlichen: das
// Budget mit Übertrag war damals eine Rücklage und zählte in den Monatskarten in deren
// Zeile. Seit es dort in der Zeile „Budgets" zählt, liesse die Karte darunter einen Teil
// dieser Zeile aus.
//
// **Der Abruf hat hier seit 2026-10-24 einen eigenen Knopf**, oben rechts im Kopf. Die
// Übersicht ist der Bereich, in dem man landet, und das Erste, was man nach dem Öffnen
// will, ist meist: holen, was seit dem letzten Mal passiert ist. Vorher lag der Knopf
// einen Bereich weiter, im Kontoauszug. Der Dialog ist derselbe; nach dem Abruf wird
// die ganze Übersicht neu gerechnet, weil jede Karte aus denselben Buchungen rechnet.

import { Auswahl } from "../bausteine/Auswahl";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  toIso,
  type Abrufstand,
  type Depotdaten,
  type Fortschreibungsmonat,
  type IstBuchung,
  type Uebersichtsdaten,
} from "../../../application";
import { abrufstand, buchungLaden, budgetmonat, budgetzeilen, depots, uebersicht } from "../../dienstzugang";
import { useNachladen } from "../bausteine/useNachladen";
import { Card, CoverageTrack, Pill } from "../bausteine";
import { AbrufDialog } from "../bausteine/AbrufDialog";
import { AbrufKnopf } from "../bausteine/AbrufKnopf";
import { FreigabeHinweis } from "../bausteine/FreigabeHinweis";
import { BuchungDetail } from "../bausteine/BuchungDetail";
import { Buchungsliste } from "../bausteine/Buchungsliste";
import { AUFKLAPP_ZEILEN_SCHMAL } from "../bausteine/aufklappen";
import { DepotKarte } from "./DepotKarte";
import { EinrichtungKarte } from "./EinrichtungKarte";
import { ErgebnisKarten } from "./ErgebnisKarten";
import type { ScreenId } from "../bausteine/AppShell";
import { VorschauKarte } from "./VorschauKarte";
import { PageHead } from "../bausteine/PageHead";
import { VermoegenKarte } from "./VermoegenKarte";
import { geldFarbe } from "../bausteine/geldFarbe";
import { useGeld } from "../bausteine/einstellungenKontext";
import { Collapsible } from "@base-ui/react/collapsible";
import { fehlerMelden } from "../bausteine/Meldungen";
import { Stapel } from "../bausteine/Anordnung";
import { LeererZustand } from "../bausteine/LeererZustand";
import { useSchmal } from "../bausteine/useSchmal";

function heuteIso(): string {
  const n = new Date();
  return toIso({ y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() });
}

/**
 * Eine Zeile der Karte „Budgets" — für beide Arten dieselbe, damit sie sich nur darin
 * unterscheiden, worin sie sich unterscheiden: beim Budget mit Übertrag ist der Rahmen
 * des Monats der Übertrag plus der Monatsbetrag, und ein Strich im Balken trennt beide.
 */
interface Kartenzeile {
  readonly id: string;
  readonly name: string;
  readonly tiefe: number;
  readonly mitUebertrag: boolean;
  readonly rest: number;
  readonly monat: Fortschreibungsmonat;
  readonly abgezogen?: readonly string[];
}

/**
 * Die Buchungen eines aufgeklappten Budgets — erst geholt, wenn es aufgeht. Eine eigene
 * Komponente, weil das Panel nur offen eingehängt ist: so fragt nur das offene Budget,
 * und schliessen verwirft eine Antwort, die noch unterwegs ist.
 */
function BudgetBuchungen({ budgetId, monat, stand, onBuchung }: {
  budgetId: string;
  monat: Fortschreibungsmonat;
  /** Ändert sich nach jedem Neuladen der Übersicht — dann wird neu gefragt. */
  stand: unknown;
  onBuchung: (b: IstBuchung) => void;
}) {
  const { t } = useTranslation();
  const { wert } = useNachladen(() => budgetzeilen(budgetId, monat.von, monat.bis), [budgetId, monat.von, monat.bis, stand]);
  return (
    <Buchungsliste
      // Schmale Karte: sie steht neben einer zweiten, die beim
      // Aufklappen mitwächst (siehe bausteine/aufklappen.ts).
      sichtbar={AUFKLAPP_ZEILEN_SCHMAL}
      zeilen={wert}
      leer={t("uebersicht.budgetOhneBuchungen")}
      onBuchung={onBuchung}
    />
  );
}

/**
 * `onNavigate` ist freiwillig: die Übersicht führt nur aus der Einrichtungskarte hinaus,
 * und ohne Shell (Tests) stehen deren Schritte dann ohne Knopf da.
 */
export function UebersichtScreen({ onNavigate }: { onNavigate?: (id: ScreenId) => void } = {}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const heute = useMemo(heuteIso, []);
  const dieserMonat = heute.slice(0, 7);

  const [daten, setDaten] = useState<Uebersichtsdaten | null>(null);
  /**
   * Die Depots — getrennt geladen und getrennt gehalten.
   *
   * Nicht Teil von `Uebersichtsdaten`, weil sie mit dem Rest nichts zu tun haben: sie
   * gehen in keine Monatskarte ein, belasten kein Budget und zählen nicht zu den liquiden
   * Mitteln. Ein Fehler beim Laden nimmt der Übersicht deshalb auch nicht ihren Inhalt.
   */
  const [depotdaten, setDepotdaten] = useState<Depotdaten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  /** Welcher Monat in der Budget-Liste steht — Vorgabe ist der laufende. */
  const [monat, setMonat] = useState(dieserMonat);
  /** Welches Budget seine Buchungen zeigt — höchstens eines, sonst wird die Karte endlos. */
  const [offenesBudget, setOffenesBudget] = useState<string | null>(null);
  /**
   * Die Buchung, die gerade im Dialog steht.
   *
   * Der Weg dorthin führt über die aufgeklappten Listen: ein Budget zeigt seine Buchungen,
   * der Ausblick seine Posten — und genau dort SIEHT man, dass eine Zeile in der falschen
   * Kategorie hängt. Ohne den Dialog von hier aus musste man sie sich merken und im
   * Kontoauszug wiederfinden.
   */
  const [detail, setDetail] = useState<IstBuchung | null>(null);
  /**
   * Wie frisch die Bankdaten sind. Getrennt von `daten` geladen, aus demselben Grund wie
   * die Depots: ein Fehler hier nimmt der Übersicht nicht ihren Inhalt.
   */
  const [abruf, setAbruf] = useState<Abrufstand | null>(null);
  /** Offener Abruf-Dialog: `null` zu, sonst der vorgewählte Zugang ("" = der erste). */
  const [abrufOffen, setAbrufOffen] = useState<string | null>(null);

  async function laden() {
    try {
      const d = await uebersicht(heute);
      setDaten(d);
      setFehler(null);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
    abrufstand(heute)
      .then(setAbruf)
      .catch((e) => { fehlerMelden(e); setAbruf(null); });
  }

  useEffect(() => {
    laden();
    depots()
      .then(setDepotdaten)
      .catch((e) => { fehlerMelden(e); setDepotdaten(null); });
  }, [heute]);

  /**
   * Die Budgetstände eines VERGANGENEN Monats — nachgefragt, sobald er gewählt ist. Für
   * den laufenden stehen sie schon in `daten`. Neu gefragt wird auch nach jedem Neuladen
   * (`daten` in den Abhängigkeiten): eine geänderte Buchung verschiebt auch Vergangenes.
   *
   * Der Stichtag ist der 28., wie für den laufenden Monat in `uebersichtLaden`; gefenstert
   * wird ohnehin auf den Monat.
   */
  const laufend = monat === dieserMonat;
  const vergangen = useNachladen(
    daten && !laufend ? () => budgetmonat(`${monat}-28`) : null,
    [daten, monat, laufend],
  );
  const monatsstand = laufend ? daten : vergangen.wert;

  /** `null`: der gewählte Monat wird gerade geholt. */
  const zeilen = useMemo((): Kartenzeile[] | null => {
    if (!monatsstand) return daten && !laufend && vergangen.laedt ? null : [];
    return [
      ...monatsstand.staende.map((z): Kartenzeile => ({
        id: z.budget.id, name: z.kategorieName, tiefe: z.tiefe, mitUebertrag: false,
        rest: z.rest, monat: z.monat, abgezogen: z.abgezogen,
      })),
      ...monatsstand.uebertrag.map((z): Kartenzeile => ({
        id: z.budget.id, name: z.name, tiefe: 0, mitUebertrag: true,
        rest: z.rest, monat: z.monat,
      })),
    ];
  }, [monatsstand, daten, laufend, vergangen.laedt]);

  /**
   * Schmal steht der laufende Monat ganz oben und „Damit die Zahlen stimmen" darunter,
   * als eine Zeile, die aufklappt (seit 2026-11-22). Breit steht die Karte vollständig
   * über den Monaten wie bisher.
   *
   * Warum hier `useSchmal` und nicht CSS: es ändert sich das MARKUP — die Karte wird zur
   * Zeile und rückt zwischen den laufenden und den nächsten Monat. CSS könnte sie nur
   * umsortieren, nicht einklappen.
   *
   * Nach unten rückt sie nur, wenn über ihr ein Monat steht. Ganz am Anfang (kein Plan)
   * gibt es keinen, und dann trägt sie wie breit den leeren Zustand darunter — offen, mit
   * ihren Knöpfen; eingeklappt stünde dort eine Zeile über einer Karte ohne Weg.
   */
  const schmal = useSchmal();
  const einrichtungUnten = schmal && !!daten?.hatPlandaten && daten.ergebnisse.length > 0;

  return (
    <div className="screen">
      <PageHead
        title={t("uebersicht.titel")}
        subtitle={t("uebersicht.untertitel")}
        // Nur, wenn es einen Zugang gibt — ein Knopf, der nichts tun kann, ist eine Frage
        // an den Nutzer statt einer Antwort (dieselbe Regel wie im Kontoauszug).
        action={
          abruf?.hatZugang ? <AbrufKnopf onClick={() => setAbrufOffen("")} /> : undefined
        }
      />

      {fehler && <Card style={{ borderColor: "var(--warn)" }}>{t("uebersicht.fehlerDb")} ({fehler})</Card>}

      {/* Der Server hat nachts abgerufen und die Bank verlangte eine Freigabe: hier steht, bei
          welchem Zugang, und „Jetzt abrufen“ öffnet den normalen Abruf mit TAN-Dialog. */}
      {abruf && <FreigabeHinweis zugaenge={abruf.zugaenge} onAbrufen={setAbrufOffen} />}

      {daten && !einrichtungUnten && <EinrichtungKarte stand={daten.einrichtung} onNavigate={onNavigate} />}

      {/* Ganz am Anfang — keine Buchung und kein Plan — stand hier der Hinweis auf die
          fehlenden Plan-Daten. Der ist dann der zweite Schritt vor dem ersten: woraus die
          Karten überhaupt rechnen, sind die Buchungen. Mit Plan bleiben die Karten stehen,
          auch ohne Buchung — ihre Spalte „geplant" sagt dann schon etwas.
          Ohne eigenen Knopf: in diesem Zustand steht „Damit die Zahlen stimmen" immer
          direkt darüber (ohne Buchungen ist die Einrichtung nie fertig) und trägt ihn. */}
      {daten && !daten.hatBuchungen && !daten.hatPlandaten && (
        <Card subtitle={t("ergebnis.leerUntertitel")}>
          <LeererZustand>{t("uebersicht.leerOhneBuchungen")}</LeererZustand>
        </Card>
      )}

      {daten && (daten.hatBuchungen || daten.hatPlandaten) && (
        <ErgebnisKarten
          ergebnisse={daten.ergebnisse}
          hatPlandaten={daten.hatPlandaten}
          kategorieNamen={daten.kategorieNamen}
          empfaenger={daten.empfaenger}
          // Die Karte reicht nur die ID heraus; die Buchung wird erst beim Klick geholt
          // (seit 2026-12-06 — vorher stand jede Buchung in den Daten der Übersicht).
          // Findet sich nichts, passiert nichts: eine Zeile, deren Buchung inzwischen
          // gelöscht ist, soll keinen leeren Dialog öffnen.
          onBuchung={(istId) => {
            buchungLaden(istId)
              .then((b) => { if (b) setDetail(b); })
              .catch(fehlerMelden);
          }}
          unterDemLaufenden={
            einrichtungUnten ? <EinrichtungKarte stand={daten.einrichtung} onNavigate={onNavigate} alsZeile /> : undefined
          }
        />
      )}

      {/* Zwei Paare, und die Aufteilung folgt der Frage, nicht der Optik.
          Oben, was den LAUFENDEN Monat betrifft: was in ihm noch da ist (Budgets) neben
          dem, was aus ihm noch abgeht (Vorschau) — dieselbe Zeitspanne, von zwei Seiten.
          Unten, was UNABHÄNGIG vom Monat gilt: der Depotstand neben den Ständen der
          Kontoklassen. Beides sind Bestände, beides geht in keine Monatskarte ein.
          Fehlt eine Karte, nimmt die andere die volle Breite — das erledigt `auto-fit`
          im Raster, ohne dass hier eine Bedingung stünde, die man beim nächsten Element
          wieder anpassen müsste. */}
      <div className="karten-paar">
      {daten && (
        <Card
          title={t("uebersicht.budgetsTitel")}
          subtitle={monat === dieserMonat ? t("uebersicht.budgetsLaufend") : t("uebersicht.budgetsVergangen")}
          action={
            // Der Wähler bleibt stehen, solange ein Monat geholt wird — sonst verschwände
            // er unter dem Finger, der ihn gerade bedient hat.
            zeilen === null || zeilen.length > 0 || !laufend ? (
              // `tabellenfilter`: der Wähler stellt ein, was die Karte darunter zeigt —
              // er ist ihr Filter und nicht ihr Inhalt (siehe app.css).
              <span className="tabellenfilter">
                <Auswahl
                  ariaLabel={t("uebersicht.monatWaehlen")}
                  wert={monat}
                  aufAenderung={setMonat}
                  optionen={daten.monate.map((m) => ({
                    wert: m,
                    text: m === dieserMonat ? t("uebersicht.monatDieser", { monat: m }) : m,
                  }))}
                />
              </span>
            ) : undefined
          }
        >
          {zeilen === null ? (
            <div className="muted">{t("uebersicht.budgetsLaedt")}</div>
          ) : zeilen.length === 0 ? (
            <div className="muted">{t("uebersicht.budgetsLeer")}</div>
          ) : (
                  <Stapel abstand={4}>
              {zeilen.map((z) => {
                    const offen = offenesBudget === z.id;
                    const name = z.name;
                    return (
                      <Collapsible.Root
                        key={z.id}
                        open={offen}
                        onOpenChange={(auf) => setOffenesBudget(auf ? z.id : null)}
                        style={{ paddingLeft: z.tiefe * 18 }}
                      >
                        {/* Die ganze Kopfzeile ist der Schalter: der Balken darunter gehört
                            zur selben Aussage, und ein eigener Pfeil-Knopf daneben wäre ein
                            zweites Ziel für dieselbe Geste. */}
                        <Collapsible.Trigger
                          nativeButton={false}
                          render={<div />}
                          aria-label={t("uebersicht.budgetAufklappen", { name })}
                          style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "var(--sp-3)", marginBottom: 4, cursor: "pointer" }}
                        >
                          {/* Schmal wird es zuerst hier eng. Der NAME ist der einzige Teil, der
                              zurückweicht — Pille und Zahlen tragen Information, die ein
                              abgeschnittenes Wort nicht ersetzt. Ohne `minWidth: 0` schrumpft
                              ein Flex-Kind nicht unter seinen Inhalt und schiebt stattdessen
                              die rechte Spalte aus der Karte. */}
                          <span style={{ fontWeight: z.tiefe === 0 ? "var(--fw-bold)" : "var(--fw-semi)", display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, flex: "1 1 auto" }}>
                            {z.tiefe > 0 && <span style={{ color: "var(--ink-3)", flex: "0 0 auto" }}>└</span>}
                            <span style={{ color: "var(--ink-3)", flex: "0 0 auto" }}>{offen ? "▾" : "▸"}</span>
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={name}>{name}</span>
                            {z.mitUebertrag && <span style={{ flex: "0 0 auto" }}><Pill variant="um">{t("budgets.liste.uebertragMarke")}</Pill></span>}
                            {/* Liegt eine Rücklage auf einer Unterkategorie, zählt ihr
                                Verbrauch hier nicht — und sie steht nicht in dieser Karte. */}
                            {z.abgezogen && <span className="muted" style={{ flex: "0 0 auto", fontWeight: "var(--fw-regular)", fontSize: "var(--fs-2xs)" }}>{t("budgets.ruecklageAbgezogen", { count: z.abgezogen.length, namen: z.abgezogen.join(", ") })}</span>}
                          </span>
                          {/* Rechts der Rest, daneben der Rahmen dieses Monats: beim
                              monatlichen der Monatsbetrag, beim Budget mit Übertrag der
                              Übertrag dazu. Die Aufrechnung steht im Bereich Budgets. */}
                          <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 1, flex: "0 0 auto" }}>
                            <span className="num" style={{ fontSize: "var(--fs-sm)", whiteSpace: "nowrap" }}>
                              {z.monat.ohnePlan ? (
                                // In diesem Monat gab es für die Kategorie noch keinen Rahmen.
                                // Ein Rest von „−x von 0,00" läse sich als überzogen.
                                <span className="muted">{t(z.monat.verbraucht < 0 ? "budgets.verlaufOhnePlanZurueck" : "budgets.verlaufOhnePlan", { verbraucht: geld.formatMitSymbol(Math.abs(z.monat.verbraucht)) })}</span>
                              ) : (
                              <span style={{ fontWeight: "var(--fw-bold)", color: geldFarbe(z.rest) }}>
                                {geld.format(z.rest)}
                              </span>
                              )}
                              {!z.monat.ohnePlan && (
                                <span className="muted"> {t("uebersicht.vonRahmen", { rahmen: geld.formatMitSymbol(z.monat.verfuegbar) })}</span>
                              )}
                            </span>
                            {/* Was zurückkam, als Text unter dem Rest: das grüne Stück im
                                Balken allein wäre nur eine Farbe und nennt keinen Betrag.
                                Ohne Rahmen und mit einem Stand unter null sagt der Satz
                                darüber schon „zurück" — dann nicht zweimal. */}
                            {(z.monat.zurueck ?? 0) > 0 && !(z.monat.ohnePlan && z.monat.verbraucht < 0) && (
                              <span className="num muted" data-zurueck-text="" style={{ fontSize: "var(--fs-2xs)", whiteSpace: "nowrap" }}>
                                {t("budgets.davonZurueck", { betrag: geld.formatMitSymbol(z.monat.zurueck ?? 0) })}
                              </span>
                            )}
                          </span>
                        </Collapsible.Trigger>
                        <CoverageTrack
                          name={name}
                          // Ein Budget mit Übertrag kann schon im Minus in den Monat
                          // gehen: dann ist der Rahmen nicht positiv, und ohne Ausgabe
                          // bliebe der Balken leer, obwohl es überzogen ist. Überzogen
                          // heisst deshalb immer: MINDESTENS voll. Der wirkliche Verbrauch,
                          // wo er grösser ist — an ihm bemisst sich, wie viel der Länge
                          // das grüne Stück für den Rückfluss bekommt.
                          value={!z.monat.ohnePlan && z.rest < 0 ? Math.max(1, z.monat.verfuegbar, z.monat.verbraucht) : Math.max(0, z.monat.verbraucht)}
                          max={Math.max(1, z.monat.verfuegbar)}
                          over={!z.monat.ohnePlan && z.rest < 0}
                          // Derselbe Strich wie in der Liste des Bereichs: links, was aus
                          // dem Vormonat mitkam, rechts, was diesen Monat dazukommt.
                          marke={z.mitUebertrag && z.monat.uebertrag > 0 && z.monat.zufuehrung > 0 ? z.monat.uebertrag : undefined}
                          zurueck={z.monat.zurueck}
                          label=""
                          right=""
                        />
                        <Collapsible.Panel>
                          <BudgetBuchungen budgetId={z.id} monat={z.monat} stand={daten} onBuchung={setDetail} />
                        </Collapsible.Panel>
                      </Collapsible.Root>
                    );
              })}
                  </Stapel>
          )}
        </Card>
      )}

      {daten && <VorschauKarte zeilen={daten.vorschau} kontoNamen={daten.kontoNamen} />}
      </div>

      <div className="karten-paar">
        {depotdaten && <DepotKarte daten={depotdaten} />}
        {daten && <VermoegenKarte klassen={daten.vermoegen} namen={daten.anspruchNamen} />}
      </div>

      {/* Nach einer Änderung wird die ganze Übersicht neu gerechnet, nicht nur die Zeile:
          eine geänderte Kategorie verschiebt Geld zwischen Budgets, und der Ausblick
          daneben rechnet aus denselben Buchungen. Eine Karte nachzuziehen und die andere
          stehenzulassen zeigte zwei Wahrheiten nebeneinander. */}
      {detail && (
        <BuchungDetail buchung={detail} onClose={() => setDetail(null)} onGeaendert={laden} />
      )}

      {abrufOffen !== null && (
        <AbrufDialog
          zugangId={abrufOffen || undefined}
          onClose={() => setAbrufOffen(null)}
          onFertig={() => void laden()}
        />
      )}
    </div>
  );
}
