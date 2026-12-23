// Bestand exportieren — was in diesem Haushalt passiert ist, in einer lesbaren Datei.
//
// **Das ist der GEGENPOL zum Konfigurationsexport, und die beiden dürfen nie eine Datei
// werden.** `konfiguration.ts` exportiert, wie der Haushalt ORDNET: Kategorien, später
// Budgets und Regeln. Diese Datei hier exportiert, was in ihm GESCHEHEN ist — mit IBANs,
// Salden, Empfängern und jedem Verwendungszweck. Die eine darf man weitergeben, die
// andere ist der Kontoauszug selbst. Deshalb steht sie in einer eigenen Datei, unter
// einem eigenen Namen, hinter einem eigenen Knopf mit eigener Warnung: die Trennung ist
// die einzige Zusicherung, die eine Exportdatei überhaupt tragen kann, und sie wirkt nur,
// solange man den beiden von aussen ansieht, welche man vor sich hat.
//
// **Wofür er gebaut ist.** Den Bestand einmal herausholen, um ihn anzusehen, aufzuräumen
// und pseudonymisiert als Vorlage weiterzuverwenden — für den Spielstand
// (`testwerkzeug/seedDaten.ts`) und für das mitgelieferte Kategorisierungsmodell. Beide
// Wege enden im ÖFFENTLICHEN Repo, und das ist der Punkt, an dem diese Datei gefährlich
// wird: sie ist der kürzeste Weg von der echten Datenbank dorthin. Was hier herausfällt,
// ist Rohmaterial und niemals Zwischenstand — die Pseudonymisierung passiert danach und
// ausserhalb, und kein Wächter im Repo würde einen Empfängernamen erkennen, der es doch
// hineinschafft (siehe `src/CLAUDE.md`, „Was der Wächter kann — und was nicht").
//
// **Warum vollständig und nicht sparsam.** Bei einem Export, dessen Zweck Analyse ist,
// kostet ein weggelassenes Feld einen ganzen Zyklus: man sieht erst beim Auswerten, dass
// es fehlt, und muss neu exportieren. Deshalb kommt jedes Feld mit, das eine AUSSAGE über
// die Zahlung trägt — auch `zweckCode` und `endempfaenger`, die nur CAMT liefert und die
// für die Kategorisierung wertvoller sind als der halbe Verwendungszweck. Draussen bleibt
// nur, was rein technischer Schlüssel ist (`rohHash`, `nativeId`): der Beleg steht hier
// neben seiner Buchung, der Weg zurück zu ihm wird also nicht gebraucht.
//
// **Der Beleg steht AM Buchungssatz, nicht in einem eigenen Abschnitt.** Für beide Zwecke
// ist genau die Verbindung das Interessante: der Text der Bankzeile und die Kategorie, die
// jemand ihr gegeben hat. Zwei Listen mit einer ID dazwischen zwängen jeden Leser, den
// Join selbst zu bauen, den `application/zahlungsspuren` längst kennt.
//
// **Was NICHT drin ist**, damit niemand danach sucht: unverbuchte Zeilen (Inbox,
// verworfen) — exportiert werden Buchungen, und eine Inbox-Zeile ist noch keine. Ebenso
// Budgets, Rücklagen, Depots und das Journal: sie hängen nicht an einer
// Buchung, und keiner der beiden Zwecke braucht sie heute.

import type { Aufteilung, IstBuchung, Kategorie, Person, Vertrag, Zahlungskonto } from "../core";
import { exportDateiname, type ExportZiel } from "./export";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import type { Umsatz } from "./import/umsatz";
import type {
  KategorieRepository,
  LedgerPort,
  PersonRepository,
  UmsatzRepository,
  VertragRepository,
  VertragszuordnungRepository,
  ZahlungskontoRepository,
} from "./ports";

/**
 * Die Fassung DIESER Form — eigen, nicht die des Konfigurationsexports.
 *
 * Zwei Dateien, die sich unabhängig entwickeln, teilen keine Versionsnummer: sonst steigt
 * die eine, weil sich an der anderen etwas geändert hat, und `fassung` sagt nichts mehr.
 */
export const BESTANDSEXPORT_FASSUNG = 7;

/** Ein Konto, wie es in der Datei steht. Mit IBAN und Saldo — daher die Warnung oben. */
export interface ExportKonto {
  readonly id: string;
  readonly bezeichnung: string;
  readonly typ: string;
  readonly klasse: string;
  readonly iban: string | null;
  readonly inhaberIds: readonly string[];
  /** Anfangsbestand in Cent, vorzeichenbehaftet (siehe `core/konten/konto`). */
  readonly saldo: number;
}

/** Eine Person — sie steht hier, weil `ExportKonto.inhaberIds` auf sie zeigt. */
export interface ExportPerson {
  readonly id: string;
  readonly name: string;
  readonly rolle: string | null;
}

/**
 * Ein Vertrag — er steht hier, weil eine Buchung ihm zugeordnet sein kann.
 *
 * Ohne Konditionen (Laufzeit, Kündigungsfrist): die beschreiben, was VEREINBART ist, und
 * gehören damit zur Ordnung, nicht zum Geschehenen. Was eine Buchung braucht, um deutbar
 * zu sein, ist der Name dahinter — und die Kategorie, die der Vertrag seinen Zahlungen
 * vererbt.
 */
export interface ExportVertrag {
  readonly id: string;
  readonly anbieter: string;
  readonly kategorieId: string | null;
  /**
   * „Gekündigt zum", oder null für einen laufenden Vertrag. Seit Fassung 6 an der Stelle
   * von `status`, der nie etwas anderes als „aktiv" trug — der Status ist abgeleitet
   * (`vertragsstatus`), und eine Datei, die ihn festschriebe, wäre am Tag nach dem
   * Export womöglich schon falsch.
   */
  readonly ende: string | null;
  /**
   * Der Kündigungstermin, für den entschieden ist, den Vertrag zu behalten, oder null. Seit
   * Fassung 7. Keine Kondition, sondern wie `ende` etwas, das jemand entschieden hat.
   */
  readonly behaltenZum: string | null;
}

/** Der Beleg zu einer Buchung, soweit es einen gibt. Rein aus `umsatz_roh`. */
export interface ExportBeleg {
  readonly gegenpartei: string;
  readonly verwendungszweck: string;
  readonly glaeubigerId: string | null;
  readonly gegenparteiIban: string | null;
  readonly mandatsreferenz: string | null;
  readonly endempfaenger: string | null;
  /** SEPA-Verwendungszweckcode (`SALA`, `RENT` …) — nur CAMT, sonst leer. */
  readonly zweckCode: string | null;
  /** Etikett bzw. Freitext je nach Format — deutbar nur über `laufId`, siehe `src/application/import/CLAUDE.md`. */
  readonly umsatzart: string | null;
  readonly buchungsschluessel: string | null;
  /**
   * `BkTxCd.Prtry.Cd` — SWIFT-Typ und Geschäftsvorfallcode in einem, nur CAMT. Das
   * CAMT-Gegenstück zu `buchungsschluessel` darüber, und deshalb daneben: erst beide
   * zusammen erlauben es, die zwei Vokabulare aufeinander abzubilden.
   */
  readonly bankBuchungscode: string | null;
  /**
   * `RmtInf.Strd.CdtrRefInf.Ref` — die strukturierte Referenz eines Vorgangs (ISO 11649),
   * nur CAMT. Sie steht dort, wo der Zahler statt Freitext eine Referenz gesetzt hat, und
   * ist dann oft das Einzige, was den Vorgang benennt — für eine Auswertung, die am
   * Verwendungszweck hängt, genau die interessante Zeile.
   */
  readonly strukturierteReferenz: string | null;
  /**
   * Die Zahlungen hinter einer Sammelbuchung, wo die Bank mehrere gemeldet hat — sonst
   * `null`. Fuer eine Auswertung sind das die einzigen Zeilen, bei denen der Empfaenger
   * NICHT oben steht; wer sie weglaesst, sieht einen Posten ohne jede Zuordnung und
   * haelt ihn fuer eine Luecke in den Daten.
   */
  readonly sammelposten: readonly ExportSammelposten[] | null;
  /** `BOOK` / `PDNG` / `INFO` — ob die BANK gebucht hat, nicht unser Verarbeitungsstand. */
  readonly buchungsstand: string | null;
  /** Ob die Zeile eine frühere aufhebt. Ein Storno sieht sonst aus wie eine Gegenbuchung. */
  readonly istStorno: boolean | null;
  /**
   * Was tatsächlich bezahlt wurde, bevor die Bank umgerechnet hat — Betrag in Minor
   * Units, Währung, Kurs. Ohne diese drei steht bei einem Einkauf in fremder Währung nur
   * der Eurobetrag, und für eine Auswertung ist die Zahlung dann nicht mehr das, was sie
   * war.
   */
  readonly originalBetrag: number | null;
  readonly originalWaehrung: string | null;
  readonly wechselkurs: number | null;
  /** Was die Bank für die Buchung genommen hat, wo sie es getrennt ausweist. */
  readonly gebuehrBetrag: number | null;
  readonly gebuehrWaehrung: string | null;
  /** Warum eine Zahlung zurückkam — Code (`AC04`, `MD01` …) und der Text der Bank. */
  readonly ruecklaufCode: string | null;
  readonly ruecklaufText: string | null;
  readonly waehrung: string;
  readonly valuta: string | null;
  /** Aus welchem Abruf die Zeile kam. Trägt das Format und damit die Deutung der zwei Felder darüber. */
  readonly laufId: string;
}

/** Eine Zahlung aus einer Sammelbuchung, wie sie in der Datei steht. */
export interface ExportSammelposten {
  /** Cent, vorzeichenbehaftet — oder `null`, wo die Bank nur die Summe genannt hat. */
  readonly betrag: number | null;
  readonly gegenpartei: string | null;
  readonly gegenparteiIban: string | null;
  readonly endempfaenger: string | null;
  readonly verwendungszweck: string | null;
  readonly zweckCode: string | null;
  readonly glaeubigerId: string | null;
  readonly mandatsreferenz: string | null;
  readonly strukturierteReferenz: string | null;
}

/** Eine Buchung mit allem, was an ihr hängt. */
export interface ExportBuchung {
  readonly id: string;
  readonly datum: string;
  /** Cent, vorzeichenbehaftet (negativ = Abfluss). */
  readonly betrag: number;
  readonly kontoId: string;
  readonly kategorieId: string | null;
  /**
   * Der NAME der Kategorie — seit Fassung 5, und er steht neben der Id, nicht statt ihrer.
   *
   * Die Id gilt nur in dem Bestand, aus dem die Datei stammt; wer sie woanders einliest,
   * kann mit ihr nichts anfangen. Der Name ist die Angabe, über die diese App Kategorien
   * ohnehin auflöst (`standardkategorienAnlegen`, der Kategorievorschlag des Imports) —
   * und damit das Einzige, was eine Einsortierung über die Bestandsgrenze trägt. Ohne ihn
   * kam jede Zeile beim Wiedereinlesen kategorielos an, obwohl die Einsortierung in der
   * Datei stand.
   */
  readonly kategorie: string | null;
  /** Fehlend zählt als `automatisch` — hier ausgeschrieben, damit die Datei ohne Regelwissen lesbar ist. */
  readonly kategorieHerkunft: string;
  readonly charakter: string;
  readonly quelle: string;
  readonly notiz: string | null;
  /** Verknüpft die beiden Beine einer Umbuchung. Beide stehen in dieser Datei. */
  readonly transferId: string | null;
  readonly gegenkontoId: string | null;
  readonly vertragId: string | null;
  /**
   * Gesetzt bei leerem `vertragId` heisst „gehört AUSDRÜCKLICH zu keinem Vertrag" — eine
   * Handentscheidung, nicht ein fehlender Wert. Siehe `src/core/vertraege/CLAUDE.md`, „Zuordnungen stehen an
   * der Buchung".
   */
  readonly vertragHerkunft: string | null;
  /** Leer bei ungeteilter Buchung; sonst ist Σ Teile = `betrag`. */
  readonly aufteilungen: readonly Aufteilung[];
  readonly zuPruefen: boolean;
  /** `null` bei einer von Hand erfassten Buchung — die hat keinen Beleg. */
  readonly beleg: ExportBeleg | null;
}

/** Die Datei als Ganzes. */
export interface Bestandsexport {
  readonly fassung: number;
  readonly erzeugt: string;
  readonly personen: readonly ExportPerson[];
  readonly konten: readonly ExportKonto[];
  readonly vertraege: readonly ExportVertrag[];
  readonly buchungen: readonly ExportBuchung[];
}

/** Woher der Use-Case seine Zutaten holt — gebündelt, weil es sechs sind. */
export interface Bestandsquellen {
  readonly ledger: LedgerPort;
  readonly umsaetze: UmsatzRepository;
  readonly konten: ZahlungskontoRepository;
  readonly personen: PersonRepository;
  readonly vertraege: VertragRepository;
  readonly vertragszuordnungen: VertragszuordnungRepository;
  /** Nur für die NAMEN der Kategorien — die Datei trägt sie neben der Id, siehe `ExportBuchung`. */
  readonly kategorien: KategorieRepository;
}

function leer(wert: string | undefined | null): string | null {
  // Ein `undefined` verschwindet beim Serialisieren, und ein fehlendes Feld sieht aus wie
  // eines, das jemand vergessen hat — zwei verschiedene Aussagen. Dieselbe Überlegung wie
  // bei `elternId` im Konfigurationsexport.
  return wert === undefined || wert === "" ? null : wert;
}

function belegForm(u: Umsatz): ExportBeleg {
  return {
    gegenpartei: u.gegenpartei,
    verwendungszweck: u.verwendungszweck,
    glaeubigerId: leer(u.glaeubigerId),
    gegenparteiIban: leer(u.gegenparteiIban),
    mandatsreferenz: leer(u.mandatsreferenz),
    endempfaenger: leer(u.endempfaenger),
    zweckCode: leer(u.zweckCode),
    umsatzart: leer(u.umsatzart),
    buchungsschluessel: leer(u.buchungsschluessel),
    bankBuchungscode: leer(u.bankBuchungscode),
    strukturierteReferenz: leer(u.strukturierteReferenz),
    sammelposten:
      u.sammelposten && u.sammelposten.length > 0
        ? u.sammelposten.map((p) => ({
            betrag: p.betrag ?? null,
            gegenpartei: leer(p.gegenpartei),
            gegenparteiIban: leer(p.gegenparteiIban),
            endempfaenger: leer(p.endempfaenger),
            verwendungszweck: leer(p.verwendungszweck),
            zweckCode: leer(p.zweckCode),
            glaeubigerId: leer(p.glaeubigerId),
            mandatsreferenz: leer(p.mandatsreferenz),
            strukturierteReferenz: leer(p.strukturierteReferenz),
          }))
        : null,
    buchungsstand: leer(u.buchungsstand),
    istStorno: u.istStorno ?? null,
    originalBetrag: u.originalBetrag ?? null,
    originalWaehrung: leer(u.originalWaehrung),
    wechselkurs: u.wechselkurs ?? null,
    gebuehrBetrag: u.gebuehrBetrag ?? null,
    gebuehrWaehrung: leer(u.gebuehrWaehrung),
    ruecklaufCode: leer(u.ruecklaufCode),
    ruecklaufText: leer(u.ruecklaufText),
    waehrung: u.waehrung,
    valuta: leer(u.valuta),
    laufId: u.laufId,
  };
}

/**
 * Die Buchungen in Exportform — mit ihrem Beleg und ihrer Vertragszuordnung.
 *
 * **Sortiert nach Datum, bei Gleichstand nach ID.** Zwei Exporte desselben Bestands sollen
 * sich vergleichen lassen; ohne feste Reihenfolge wäre jeder Unterschied im Diff Rauschen.
 * Die ID als zweiter Schlüssel, weil an einem Tag beliebig viele Buchungen liegen und die
 * Reihenfolge der Datenbank nichts zusichert.
 *
 * Rein und ohne IO — wer die Teile schon geladen hat, ruft das hier direkt auf.
 */
export function buchungenInExportform(
  buchungen: readonly IstBuchung[],
  umsaetze: readonly Umsatz[],
  zuordnungen: ReadonlyMap<string, { vertragId: string | null; herkunft: string }>,
  kategorien: readonly Kategorie[] = [],
): ExportBuchung[] {
  const belege = belegZuBuchung(umsaetze);
  const kategorieName = new Map(kategorien.map((k) => [k.id, k.name]));

  return [...buchungen]
    .sort((a, b) => (a.datum === b.datum ? a.id.localeCompare(b.id) : a.datum.localeCompare(b.datum)))
    .map((b) => {
      const beleg = belege.get(b.id);
      const zuordnung = zuordnungen.get(b.id);
      return {
        id: b.id,
        datum: b.datum,
        betrag: b.betrag,
        kontoId: b.kontoId,
        kategorieId: leer(b.kategorieId),
        kategorie: b.kategorieId ? kategorieName.get(b.kategorieId) ?? null : null,
        kategorieHerkunft: b.kategorieHerkunft ?? "automatisch",
        charakter: b.charakter,
        quelle: b.quelle,
        notiz: leer(b.notiz),
        transferId: leer(b.transferId),
        gegenkontoId: leer(b.gegenkontoId),
        vertragId: zuordnung?.vertragId ?? null,
        vertragHerkunft: zuordnung ? zuordnung.herkunft : null,
        aufteilungen: b.aufteilungen ?? [],
        zuPruefen: b.zuPruefen === true,
        beleg: beleg ? belegForm(beleg) : null,
      };
    });
}

/** Die Konten in Exportform, nach Bezeichnung sortiert. */
export function kontenInExportform(konten: readonly Zahlungskonto[]): ExportKonto[] {
  return [...konten]
    .sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung, "de"))
    .map((k) => ({
      id: k.id,
      bezeichnung: k.bezeichnung,
      typ: k.typ,
      klasse: k.klasse,
      iban: leer(k.iban),
      inhaberIds: [...k.inhaberIds],
      saldo: k.saldo,
    }));
}

/** Die Personen in Exportform, nach Namen sortiert. */
export function personenInExportform(personen: readonly Person[]): ExportPerson[] {
  return [...personen]
    .sort((a, b) => a.name.localeCompare(b.name, "de"))
    .map((p) => ({ id: p.id, name: p.name, rolle: leer(p.rolle) }));
}

/** Die Verträge in Exportform, nach Anbieter sortiert. */
export function vertraegeInExportform(vertraege: readonly Vertrag[]): ExportVertrag[] {
  return [...vertraege]
    .sort((a, b) => a.anbieter.localeCompare(b.anbieter, "de"))
    .map((v) => ({
      id: v.id,
      anbieter: v.anbieter,
      kategorieId: leer(v.kategorieId),
      ende: leer(v.ende),
      behaltenZum: leer(v.behaltenZum),
    }));
}

/**
 * Schreibt den Bestand und meldet, wo er liegt.
 *
 * Der Zeitpunkt kommt herein und wird nicht hier geholt — dieselbe Regel wie überall: die
 * Anwendungsschicht hat keine Uhr.
 */
export async function bestandExportieren(
  quellen: Bestandsquellen,
  ziel: ExportZiel,
  erzeugt: Date,
  bestand: string,
): Promise<string> {
  const [buchungen, umsaetze, konten, personen, vertraege, zuordnungen, kategorien] = await Promise.all([
    quellen.ledger.alle(),
    quellen.umsaetze.alle(),
    quellen.konten.alle(),
    quellen.personen.alle(),
    quellen.vertraege.alle(),
    quellen.vertragszuordnungen.alle(),
    quellen.kategorien.alle(),
  ]);

  const zuordnungsIndex = new Map(
    zuordnungen.map((z) => [z.istbuchungId, { vertragId: z.vertragId, herkunft: z.herkunft }]),
  );

  const inhalt: Bestandsexport = {
    fassung: BESTANDSEXPORT_FASSUNG,
    erzeugt: erzeugt.toISOString(),
    personen: personenInExportform(personen),
    konten: kontenInExportform(konten),
    vertraege: vertraegeInExportform(vertraege),
    buchungen: buchungenInExportform(buchungen, umsaetze, zuordnungsIndex, kategorien),
  };

  return ziel.schreiben(
    exportDateiname("bestand", erzeugt, bestand),
    JSON.stringify(inhalt, null, 2) + "\n",
  );
}
