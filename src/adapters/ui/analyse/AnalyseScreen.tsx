// Analyse (Rückblick) — echte Einnahmen und Ausgaben pro Monat aus den verbuchten
// Ist-Buchungen, realer Saldo-Verlauf über die Zeit, Aufschlüsselung nach Kategorien.
// Zeitraum wählbar (12/24 Monate, dieses Jahr, alles). Alles Geld über useGeld().
//
// Abgetrennt von der Übersicht (2026-08-19): dort steht, was JETZT gilt — die drei
// Monatskarten und die Budgets des laufenden Monats. Alles, was einen Zeitraum
// auswertet, hat einen eigenen Bereich bekommen. Vorher war das ein Screen, den man
// nach unten scrollen musste, bis die Kategorien kamen.
//
// **Seit 2026-11-08 in Registern.** Untereinander war die Seite so lang, dass man für
// die Befunde oder ein Depot an allem anderen vorbeiscrollte; mit Reitern ist jeder
// Abschnitt einen Klick entfernt, und die Leiste selbst zeigt, was es gibt. Die Filter
// stehen seit 2026-11-09 am Register, das sie einstellen.
//
// **Seit 2026-11-11 ist jedes Register unabhängig**: eigener Zeitraum, eigener Zustand
// (`ZeitraumWahl.tsx` sagt, warum). Der Zustand liegt trotzdem HIER und nicht im Register,
// damit ein Wechsel des Reiters ihn nicht verwirft — es wird immer nur das aktive Register
// gerendert. Verlauf und Kategorien stehen in eigenen Dateien (`VerlaufRegister`,
// `KategorienRegister`); der Verlauf zeigt unter einem angeklickten Monat dessen
// Aufschlüsselung, die Kategorien sind eine eigene Auswertung über die Zeit.
//
// Was hier NICHT umgekehrt wurde: die Befunde bleiben innerhalb ihres Registers sieben
// Karten untereinander (siehe `BefundeBereich.tsx`). Dort galt und gilt, dass niemand
// sucht, was hinter einem Reiter liegt; ein Reiter „Befunde" sagt aber, was darunter ist,
// sieben Reiter „Treue", „Ohne Plan", „Ausreißer" sagten es nicht mehr.
//
// **Seit 2026-12-07 fragt jedes Register nach seinem Ergebnis** (`analyseverlauf`,
// `analysekategorien`, `analysebefunde` …), statt es aus der ganzen Analysebasis selbst zu
// rechnen — im Server-Betrieb ging die Basis bei jedem Öffnen ganz über die Leitung. Der
// Kopf (`analysekopf`) sagt, ob es etwas gibt und welche Reiter; das Register Depot fragt
// mit Zeitraum (`depotentwicklung`), die ganze Wertreihe kommt nicht mehr.

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Analysekopf, IstBuchung, Zeitraum } from "../../../application";
import {
  analyseausblick,
  analysebefunde,
  analysebericht,
  analysekategorien,
  analysekopf,
  analysekosten,
  analyseplanrechnung,
  analyseverlauf,
  depotentwicklung,
} from "../../dienstzugang";
import { Button, Card } from "../bausteine";
import type { ScreenId } from "../bausteine/AppShell";
import { LeererZustand } from "../bausteine/LeererZustand";
import { BuchungDetail } from "../bausteine/BuchungDetail";
import { useNachladen } from "../bausteine/useNachladen";
import { AusblickKarte } from "./AusblickKarte";
import { BefundeBereich } from "./BefundeBereich";
import { DepotAnsicht } from "./DepotAnsicht";
import { LiquiditaetKarte } from "./LiquiditaetKarte";
import { ReichweiteKarte } from "./ReichweiteKarte";
import { KATEGORIEN_ANFANG, KategorienRegister, type KategorienZustand } from "./KategorienRegister";
import { VERLAUF_ANFANG, VerlaufRegister, type VerlaufZustand } from "./VerlaufRegister";
import { Filterzeile, ZeitraumWahl } from "./ZeitraumWahl";
import { BERICHT_ANFANG, BerichtRegister, type BerichtZustand } from "./BerichtRegister";
import { PlanrechnungRegister } from "./PlanrechnungRegister";
import { PageHead } from "../bausteine/PageHead";
import { Registerleiste } from "../bausteine/Registerleiste";

/** Die Register in Anzeigereihenfolge — dieselbe, in der sie vorher untereinander standen. */
type AnalyseRegister = "verlauf" | "kategorien" | "ausblick" | "planrechnung" | "befunde" | "depot" | "bericht";

/** Heute als ISO — die Uhr wird hier gelesen, gerechnet wird in der Anwendungsschicht. */
function toIsoHeute(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

/** `onNavigate` führt aus der leeren Analyse in den Import; ohne Shell (Tests) kein Knopf. */
export function AnalyseScreen({ onNavigate }: { onNavigate?: (id: ScreenId) => void } = {}) {
  const { t } = useTranslation();
  const [kopf, setKopf] = useState<Analysekopf | null>(null);
  const [detail, setDetail] = useState<IstBuchung | null>(null);
  const [register, setRegister] = useState<AnalyseRegister>("verlauf");
  const [fehler, setFehler] = useState<string | null>(null);
  const [geladen, setGeladen] = useState(false);
  /**
   * Der Stand des Bildschirms: steigt nach jeder Änderung im Buchungsdialog. Jede
   * Nachfrage hängt daran und fragt dann neu — eine geänderte Kategorie verschiebt Geld
   * in jedem Register.
   */
  const [stand, setStand] = useState(0);

  // Je Register ein eigener Zustand — siehe Kopf.
  const [verlauf, setVerlauf] = useState<VerlaufZustand>(VERLAUF_ANFANG);
  const [kategorien, setKategorien] = useState<KategorienZustand>(KATEGORIEN_ANFANG);
  const [befundeZeitraum, setBefundeZeitraum] = useState<Zeitraum>("12");
  const [depotZeitraum, setDepotZeitraum] = useState<Zeitraum>("12");
  const [bericht, setBericht] = useState<BerichtZustand>(BERICHT_ANFANG);

  const heute = useMemo(() => toIsoHeute(), []);

  /**
   * Der Kopf entscheidet, ob es überhaupt etwas zu zeigen gibt und welche Reiter. Ein
   * Fehler hier ist der Fehler der ganzen Analyse und steht deshalb als Karte da, wie
   * vor 2026-12-07 der Fehler beim Laden der Basis.
   */
  useEffect(() => {
    let aktuell = true;
    analysekopf(heute).then(
      (k) => {
        if (!aktuell) return;
        setKopf(k);
        setFehler(null);
        setGeladen(true);
      },
      (e: unknown) => {
        if (!aktuell) return;
        setFehler(e instanceof Error ? e.message : String(e));
        setGeladen(true);
      },
    );
    return () => {
      aktuell = false;
    };
  }, [heute, stand]);

  /**
   * Was je Register nachgefragt wird (seit 2026-12-07; vorher rechnete dieser Bildschirm
   * jedes Register aus der ganzen Analysebasis). Gefragt wird erst, wenn ein Register
   * einmal gezeigt wurde, und danach bei jedem Wechsel seines Zeitraums oder seiner Wahl —
   * nicht bei einem Reiterwechsel, deshalb stehen die Nachfragen hier und nicht im
   * Register. Bis eine neue Antwort da ist, bleibt die vorige stehen (`behalten`).
   */
  const [besucht, setBesucht] = useState<ReadonlySet<AnalyseRegister>>(new Set(["verlauf"]));
  useEffect(() => {
    if (!besucht.has(register)) setBesucht(new Set([...besucht, register]));
  }, [register, besucht]);
  const bereit = !!kopf && !kopf.leer;
  const frage = (r: AnalyseRegister) => bereit && besucht.has(r);
  const behalten = { behalten: true };

  const verlaufSicht = useNachladen(frage("verlauf") ? () => analyseverlauf(verlauf.zeitraum, heute) : null, [frage("verlauf"), verlauf.zeitraum, heute, stand], behalten).wert;
  // Die Kostensicht nur, wenn gefragt: die Ergebnisrechnung ordnet den ganzen Bestand ein.
  const kostenGefragt = frage("verlauf") && verlauf.frage === "kosten";
  const kostenSicht = useNachladen(kostenGefragt ? () => analysekosten(verlauf.zeitraum, heute) : null, [kostenGefragt, verlauf.zeitraum, heute, stand], behalten).wert;
  const kategorienSicht = useNachladen(frage("kategorien") ? () => analysekategorien(kategorien.zeitraum, heute) : null, [frage("kategorien"), kategorien.zeitraum, heute, stand], behalten).wert;

  /**
   * Der Blick nach vorn hängt NICHT an einem Zeitraum, sondern steht fest bei sechs
   * Monaten zurück und zwölf voraus (bis 2026-11-11 sechs voraus; gewünscht war ein
   * ganzes Jahr nach vorn). Die Projektion wird nicht besser, wenn man sie über zwei
   * Jahre zieht — ihre späten Monate wären Behauptung statt Vorschau.
   *
   * „Reicht das Geld?" und „Wie lange reicht es ohne Einnahmen?" stehen darunter und
   * hängen ebenfalls an keinem Zeitraum (`LIQUIDITAET_TAGE`, `REICHWEITE_MONATE` im Kern).
   * Alle drei kommen in EINER Nachfrage: drei Vorschauen auf einem Bildschirm müssen
   * denselben Bestand meinen.
   */
  const ausblick = useNachladen(frage("ausblick") ? () => analyseausblick(heute) : null, [frage("ausblick"), heute, stand], behalten).wert;

  /** Der Plan der nächsten zwölf Monate, Verträge nach Fälligkeit — fest ab heute wie der Ausblick. */
  const planrechnung = useNachladen(frage("planrechnung") ? () => analyseplanrechnung(heute) : null, [frage("planrechnung"), heute, stand], behalten).wert;

  // Die Befunde kommen in EINER Nachfrage, damit zwei Zahlen auf einem Bildschirm nicht
  // verschiedene Mengen meinen — über das Fenster IHRES Zeitraums.
  const befunde = useNachladen(frage("befunde") ? () => analysebefunde(befundeZeitraum, heute) : null, [frage("befunde"), befundeZeitraum, heute, stand], behalten).wert;

  // Depotstände hängen an TAGEN: das Fenster endet am letzten Tag des Monats, nicht an
  // seinem Ersten (`analyseFensterTaggenau`, gerechnet in `depotentwicklung`).
  const depot = useNachladen(frage("depot") ? () => depotentwicklung(depotZeitraum, heute) : null, [frage("depot"), depotZeitraum, heute, stand], behalten).wert;

  const berichtWahl = bericht.art === "jahr" ? bericht.jahr : bericht.monat;
  const berichtSicht = useNachladen(frage("bericht") ? () => analysebericht(bericht.art, berichtWahl, heute) : null, [frage("bericht"), bericht.art, berichtWahl, heute, stand], behalten).wert;

  /**
   * Nur Register mit Inhalt. Ein Reiter „Depot" ohne abgerufenes Depot wäre ein Weg ins
   * Leere.
   */
  const registerListe = (
    [
      ["verlauf", true],
      ["kategorien", !!kopf?.hatKategorien],
      ["ausblick", true],
      // Nach dem Ausblick: auch sie schaut nach vorn, aber auf den Plan statt aufs Konto.
      ["planrechnung", !!kopf?.hatPlan],
      ["befunde", true],
      ["depot", !!kopf?.hatDepots],
      // Zuletzt: der Bericht fasst zusammen, was die Register davor einzeln zeigen. Er
      // steht auch ohne abgeschlossenen Monat da und sagt dann, ab wann es ihn gibt.
      ["bericht", true],
    ] as const
  )
    .filter(([, da]) => da)
    .map(([id]) => ({ id, label: t(`analyse.register.${id}`) }));
  /** Verschwindet das gewählte Register (Depot entfernt), gilt wieder das erste. */
  const wirksamesRegister: AnalyseRegister = registerListe.some((r) => r.id === register) ? register : "verlauf";

  /** Solange ein Register seine erste Antwort nicht hat, steht dieser Satz an seiner Stelle. */
  const laedt = <Card><div className="hinweis">{t("analyse.laedt")}</div></Card>;

  return (
    <div className="screen">
      <PageHead title={t("analyse.titel")} subtitle={t("analyse.untertitel")} />

      {fehler && <Card style={{ borderColor: "var(--danger)" }}>{t("historie.fehlerDb")} ({fehler})</Card>}

      {!geladen ? null : !!kopf?.leer && !fehler ? (
        <Card>
          <LeererZustand
            kopf={t("historie.leer")}
            aktionen={onNavigate && (
              <Button variant="primary" onClick={() => onNavigate("import")}>
                {t("einrichtung.zuBereich", { bereich: t("shell.navImport") })}
              </Button>
            )}
          >
            {t("analyse.leerErklaerung")}
          </LeererZustand>
        </Card>
      ) : (
        kopf && (
          <Registerleiste
            register={registerListe}
            aktiv={wirksamesRegister}
            onWahl={(id) => setRegister(id as AnalyseRegister)}
            stapeln
          >
            {wirksamesRegister === "verlauf" && (
              <VerlaufRegister sicht={verlaufSicht} kosten={kostenSicht} stand={stand} zustand={verlauf} setZustand={setVerlauf} onBuchung={setDetail} />
            )}

            {wirksamesRegister === "kategorien" && (
              <KategorienRegister sicht={kategorienSicht} stand={stand} zustand={kategorien} setZustand={setKategorien} onBuchung={setDetail} />
            )}

            {/* Der Blick nach vorn ist derselbe Saldo wie im Verlauf, nur weitergedacht. */}
            {wirksamesRegister === "ausblick" && !ausblick && laedt}
            {wirksamesRegister === "ausblick" && ausblick && <AusblickKarte punkte={ausblick.punkte} />}
            {/* Daneben, nicht darin — keine Karte in einer Karte. Der Ausblick darüber
                rechnet monatsweise über alle liquiden Konten zusammen; das hier sagt je
                Konto und taggenau, ob es reicht. */}
            {wirksamesRegister === "ausblick" && ausblick && <LiquiditaetKarte sicht={ausblick.liquiditaet} />}
            {/* Dieselbe Frage ohne die Einnahmen und über das Fenster hinaus: wie lange das
                freie Geld die Kosten eines Monats trägt. */}
            {wirksamesRegister === "ausblick" && ausblick?.reichweite && <ReichweiteKarte sicht={ausblick.reichweite} />}

            {wirksamesRegister === "planrechnung" && (planrechnung ? <PlanrechnungRegister sicht={planrechnung} /> : laedt)}

            {/* Die Befunde beantworten die Frage nach „wie viel wohin" — ob das so
                tragfähig ist. */}
            {wirksamesRegister === "befunde" && (
              <>
                <Filterzeile><ZeitraumWahl wert={befundeZeitraum} aufAenderung={setBefundeZeitraum} /></Filterzeile>
                {befunde ? <BefundeBereich befunde={befunde} stand={stand} onBuchung={(b) => setDetail(b)} /> : laedt}
              </>
            )}

            {/* Nebeneinander wie in der Übersicht — bei einem einzelnen Depot nimmt es die
                volle Breite. */}
            {wirksamesRegister === "depot" && (
              <>
                <Filterzeile><ZeitraumWahl wert={depotZeitraum} aufAenderung={setDepotZeitraum} /></Filterzeile>
                {depot ? (
                  <div className="karten-paar" style={{ marginTop: 0 }}>
                    {depot.depots.map((d) => (
                      <DepotAnsicht key={d.depot.id} sicht={d} von={depot.von} bis={depot.bis} />
                    ))}
                  </div>
                ) : (
                  laedt
                )}
              </>
            )}

            {/* Ein Zeitraum auf einem Blatt: Ergebnis, Weg zum Konto, Vermögen. */}
            {wirksamesRegister === "bericht" && (
              <BerichtRegister sicht={berichtSicht} zustand={bericht} setZustand={setBericht} />
            )}
          </Registerleiste>
        )
      )}

      {detail && (
        <BuchungDetail buchung={detail} onClose={() => setDetail(null)} onGeaendert={() => setStand((n) => n + 1)} />
      )}
    </div>
  );
}
