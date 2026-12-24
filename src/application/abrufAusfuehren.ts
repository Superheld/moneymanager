// Abruf ausführen — die Klammer um eine Sitzung: anmelden, je zugeordnetem Konto holen,
// durch die bestehende Import-Kette schicken, Stand fortschreiben.
//
// Bewusst hier und nicht im Screen: das ist Ablauf, kein Anzeigen. Der Screen fragt die
// PIN ab und zeigt das Ergebnis; was dazwischen passiert, gehört in die Anwendungsschicht
// und ist damit ohne Oberfläche prüfbar.
//
// Zwei Entscheidungen, die im Ablauf stecken und nicht offensichtlich sind:
//
//  1. **Rückgriff statt exakt ab dem letzten Stand.** Ein Abruf startet einige Tage VOR
//     dem zuletzt geholten Tag. Banken tragen Buchungen nach, verschieben Valuta über
//     das Wochenende und stellen Kartenzahlungen verzögert ein — wer exakt am letzten
//     Tag ansetzt, verliert genau diese Nachzügler, und zwar unbemerkt. Der Preis sind
//     Dubletten, und die fängt die Dedup ab; das ist der billigere Fehler.
//  2. **Der Stand wird nur bei Erfolg fortgeschrieben.** Bricht ein Konto ab, bleibt
//     sein `letzterAbrufBis` stehen, und der nächste Lauf holt den Zeitraum erneut.
//  3. **Der Saldo der Bank wird immer mitgeholt**, in einem eigenen try: er ist die
//     zweite, unabhängige Aussage über das Konto und die einzige Möglichkeit zu merken,
//     dass eine Buchung fehlt. Scheitert er, laufen die Umsätze trotzdem — und umgekehrt.
//  4. **Alles wird SOFORT gebucht — auch die Verdachtsfälle.** Bis hierher landete alles
//     in einer Warteliste am Konto und musste einzeln bestätigt werden; ein Schritt, der
//     in der Praxis nur aus Klicken bestand: was die Bank meldet, IST passiert, daran
//     gibt es nichts zu bestätigen. Seit 2026-08-19 blieben immerhin die Verdachtsfälle
//     dort stehen — die Frage „war das schon einmal da?" ist die einzige, die man
//     wirklich beantworten muss.
//
//     Seit 2026-08-20 steht sie am richtigen Ort: im Kontoauszug selbst. Beide Zeilen
//     tragen dort die Markierung, mit Gründen, mit dem Weg zum Gegenstück und mit „kein
//     Duplikat" für den Fall, dass der Finder danebenlag. Das ist mehr Zusammenhang, als
//     eine Warteliste vor dem Saldo je hatte — und es macht die Warteliste überflüssig.
//     Der Preis: eine mögliche Dublette zählt kurz im Saldo mit, bis du sie ansiehst.
//     Der Rückgriff (Punkt 1) erzeugt genau solche Zeilen, deshalb ist die Markierung
//     kein Nebenweg, sondern der Hauptweg.
//
//     Dazu gehört seit 2026-12-24 auch, was schon aus einer DATEI dalag und noch nicht
//     gebucht war: meldet die Bank dieselbe Zahlung, hängt ihr Beleg an der Zeile, und
//     gebucht wird sie wie jede andere von ihr (`nachzubuchen`).

import type {
  DepotRepository,
  ImportLaufRepository, KategorieRepository, KontostandsankerRepository, LedgerPort,
  VormerkungRepository,
  UmsatzRepository,
  ZahlungskontoRepository,
} from "./ports";
import { depotUebernehmen, type DepotUebernahme } from "./depot/depotUebernehmen";
import { vertraegePflegen, type PflegeDeps } from "./vertraege/vertragszuordnung";
import { vorschlagMitKatalog, type Vorschlagskontext } from "./klassifikator/vorschlag";
import { ABRUF_QUELLEN } from "./import/importLauf";
import { quelleKeyFuer } from "./import/kontoMatch";
import { umsaetzeUebernehmen, type UebernahmeErgebnis } from "./import/umsaetzeUebernehmen";
import { nachzubuchen } from "./buchung/bankbuchung";
import { umbuchungenErkennen } from "./buchung/umbuchungenErkennen";
import { umsaetzeVerbuchen } from "./buchung/umsatzVerbuchen";
import { bankAnker, istAktiv } from "../core";
import type { Abrufadapter, Auszugsstand, Bankprofil, Bankzugang, TanFrager, Vormerkungszeile,
} from "./fints/abrufPort";
import { abruffenster, erstabrufTage } from "./fints/bankprofil";
import type { Kontozuordnung, KontozuordnungRepository } from "./fints/bankzugangPort";
import type { BankzugangRepository } from "./fints/bankzugangPort";

/** Tage, die vor dem zuletzt abgerufenen Stand nochmals mitgeholt werden. Siehe Kopf. */
export const RUECKGRIFF_TAGE = 7;

/** Zeitraum eines Erstabrufs, wenn für ein Konto noch nie etwas geholt wurde. */
export const ERSTABRUF_TAGE = 30;

export interface AbrufBefund {
  readonly zahlungskontoId: string;
  readonly bezeichnung: string;
  readonly von: string;
  readonly bis: string;
  readonly format?: string;
  readonly ergebnis?: UebernahmeErgebnis;
  /** Der von der Bank gemeldete Kontostand, falls sie ihn herausgibt. */
  readonly bankSaldo?: number;
  readonly bankSaldoDatum?: string;
  /**
   * Gesetzt, wenn die Bank den gewünschten Zeitraum beschnitten hat — der Wert ist ihre
   * Grenze in Tagen. Ohne das liest sich ein an der Grenze abgeschnittener Abruf wie ein
   * vollständiger.
   */
  readonly speicherzeitraumErreicht?: number;
  /**
   * Was beim Übersetzen auffiel, ohne den Abruf zu kippen: übersprungene Zeilen,
   * unlesbare Salden — und die Summenprobe des Auszugs.
   *
   * Bis hierher endeten diese Meldungen im Nichts. Der Adapter sammelte sie (`warnungen`
   * am Ergebnis), der Dateiimport zeigt sie seit jeher, und der Bankabruf liess sie
   * fallen: das Feld gab es hier gar nicht. Eine Zeile, die beim Abruf übersprungen wird,
   * fehlt danach lautlos im Bestand — und das ist die Sorte Fehler, die man drei Monate
   * später als unerklärliche Differenz wiederfindet.
   */
  readonly warnungen?: readonly string[];
  /** Gesetzt, wenn dieses Konto nicht abgerufen werden konnte — der Rest läuft weiter. */
  readonly fehler?: string;
}

/**
 * Was ein Abruf insgesamt ergeben hat.
 *
 * Zwei Listen und nicht eine, weil es zwei verschiedene Dinge sind: ein Konto liefert
 * Buchungen, die verbucht und abgeglichen werden; ein Depot liefert eine Beobachtung, die
 * abgelegt wird. Sie in einer Liste zu führen hiesse, an jeder Auswertungsstelle wieder
 * unterscheiden zu müssen, was man gerade in der Hand hat.
 */
export interface Abrufergebnis {
  readonly konten: readonly AbrufBefund[];
  readonly depots: readonly DepotBefund[];
}

/** Was ein Depotabruf ergeben hat — oder warum er nicht ging. */
export interface DepotBefund {
  readonly schluessel: string;
  readonly bezeichnung: string;
  readonly uebernahme?: DepotUebernahme;
  readonly fehler?: string;
  /**
   * Die Bank gibt für dieses Konto Bestände frei und hat trotzdem keinen gemeldet.
   *
   * Bis 2026-09-05 fiel dieser Fall still unter den Tisch: ein `continue` in der
   * Schleife, kein Befund, keine Meldung. In der Kontenliste standen dann zwei Konten,
   * die beide Depots führen können, und danach EIN übernommenes Depot — ohne dass
   * irgendwo stand, was mit dem anderen war. Genau die Frage, die man sich dann stellt.
   *
   * Es ist kein Fehler: ein Verrechnungskonto zu einem Depot kann `HKWPD` mitführen, ohne
   * je einen Bestand zu haben. Nur eben eine Auskunft, die dastehen muss.
   */
  readonly ohneBestand?: boolean;
}

export interface AbrufDeps {
  readonly adapter: Abrufadapter;
  readonly zugangRepo: BankzugangRepository;
  readonly zuordnungRepo: KontozuordnungRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly kategorieRepo: KategorieRepository;
  readonly umsatzRepo: UmsatzRepository;
  readonly laufRepo: ImportLaufRepository;
  /**
   * Das Ledger — der Abruf bucht selbst. Bis 2026-08-19 legte er nur Entwürfe an, die
   * eine Warteliste am Konto abnicken musste; siehe den Kopfkommentar unter Punkt 4.
   */
  readonly ledgerRepo: LedgerPort;
  /** Die Kontostands-Anker — jeder Abruf legt einen dazu, sofern die Bank einen Saldo gibt. */
  readonly ankerRepo: KontostandsankerRepository;
  /**
   * Die Vormerkungen — optional, weil ein Abruf ohne sie vollstaendig bleibt: sie sind
   * eine Zugabe der Antwort, kein Teil des Auftrags.
   */
  readonly vormerkungRepo?: VormerkungRepository;
  /**
   * Verträge, Regeln, Erkennung und Zuordnung — der Abruf pflegt sie am Ende
   * (`vertraegePflegen`).
   *
   * Ohne das hingen die frisch gebuchten Zeilen an keinem Vertrag, und jede Vertragsrate
   * zählte gegen ihr Budget (siehe `application/budgetsichten`). Seit 2026-12-07 pflegt
   * kein Lesen mehr; der Abruf ist ein Schreibweg wie jeder andere und pflegt selbst.
   * Optional, damit ein Aufrufer ohne Verträge nichts verdrahten muss; fehlt es, wird
   * nur nicht gepflegt.
   */
  readonly vertragspflege?: Omit<PflegeDeps, "ledger" | "umsatzRepo">;
  readonly id: () => string;
  readonly kategorisierung?: Vorschlagskontext;
  /** Heute als ISO-Datum — von außen, damit der Ablauf prüfbar bleibt. */
  readonly heute: string;
  /**
   * Die Depots. Optional — fehlt der Port, werden Depotaufstellungen nicht geholt und der
   * Rest des Abrufs läuft unverändert.
   */
  readonly depotRepo?: DepotRepository;
  /**
   * Zu welchem Vorsorgeziel ein neu abgerufenes Depot zählt — hereingereicht wie die
   * Kategorisierung: der Abruf kennt den Bereich Vermögen nicht (siehe
   * `DepotUebernahmeDeps.vorgabeVorsorgeziel`).
   */
  readonly vorgabeVorsorgeziel?: () => Promise<string | undefined>;
  /**
   * Wie viele Tage zurück geholt werden soll — überschreibt den fortlaufenden Stand.
   *
   * Der Normalfall ist der Rückgriff auf `letzterAbrufBis`; er hält den Abruf klein. Wer
   * dagegen einen Altbestand aus einer Datei durch die Zeilen der Bank ersetzen will,
   * braucht den Zeitraum, den die Datei abdeckt — und das sind Monate, nicht Tage. Wie
   * weit die Bank überhaupt zurückreicht, sagt sie selbst (`speicherzeitraumTage`); was
   * darüber hinaus verlangt wird, liefert sie einfach nicht.
   */
  readonly rueckgriffTage?: number;
}

function tageVor(iso: string, tage: number): string {
  const [j, m, t] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t - tage));
  return d.toISOString().slice(0, 10);
}

/** Ganze Tage von `von` bis `bis`. Nie negativ — ein Stand aus der Zukunft heißt „null Tage". */
function tageZwischen(von: string, bis: string): number {
  const zahl = (iso: string) => {
    const [j, m, t] = iso.split("-").map(Number);
    return Date.UTC(j, m - 1, t);
  };
  return Math.max(0, Math.round((zahl(bis) - zahl(von)) / 86_400_000));
}

/** Von wann bis heute geholt wird — und ob die Bank den Wunsch beschnitten hat. */
export interface Abrufzeitraum {
  readonly von: string;
  /** true, wenn der Speicherzeitraum der Bank vor dem gewünschten Start endet. */
  readonly gedeckelt: boolean;
  /** Die Grenze der Bank in Tagen, sofern sie eine genannt hat. */
  readonly grenze?: number;
}

/**
 * Ab wann für dieses Konto geholt wird.
 *
 * Drei Fälle, in dieser Reihenfolge:
 *
 *  1. Ein ausdrücklich gewünschter Zeitraum gewinnt — auch gegen einen jüngeren Stand: wer
 *     180 Tage anfordert, will 180 Tage, nicht „ab letztem Abruf, aber höchstens 180".
 *  2. Ein Erstabruf holt, was die Bank vorhält. Bis hierher waren das feste 30 Tage, und
 *     bei einem Institut mit langem Speicherzeitraum blieb der Rest liegen, bis jemand
 *     ihn ausdrücklich nachholte — was niemand tut, der nicht weiß, dass er etwas
 *     verpasst hat. Sagt die Bank nichts, bleibt es bei der Vorgabe.
 *  3. Sonst der fortlaufende Stand mit Rückgriff.
 *
 * Am Ende wird in jedem Fall an dem gemessen, was die Bank überhaupt hergibt. Das ändert
 * die geholte Menge nicht — mehr liefert sie ohnehin nicht —, aber es macht den
 * Unterschied zwischen „in diesen Monaten war nichts" und „diese Monate hat die Bank
 * nicht mehr" sichtbar.
 */
export function abrufZeitraum(
  zuordnung: Kontozuordnung,
  heute: string,
  rueckgriffTage?: number,
  profil?: Bankprofil,
): Abrufzeitraum {
  const gewuenscht =
    rueckgriffTage != null
      ? rueckgriffTage
      : zuordnung.letzterAbrufBis
        ? tageZwischen(zuordnung.letzterAbrufBis, heute) + RUECKGRIFF_TAGE
        : erstabrufTage(profil, ERSTABRUF_TAGE);

  const fenster = abruffenster(profil, gewuenscht);
  return { von: tageVor(heute, fenster.tage), gedeckelt: fenster.gedeckelt, grenze: fenster.grenze };
}

/**
 * Holt für einen Zugang alle zugeordneten Konten und übernimmt sie.
 *
 * Die PIN wird durchgereicht und nirgends abgelegt. Fehlt einem Konto die Verbindung
 * (die Bank meldet es nicht mehr, oder es ist nicht adressierbar), wird das als Befund
 * zurückgegeben statt geworfen — ein Konto darf den Lauf der anderen nicht kippen.
 */
export async function abrufAusfuehren(
  zugang: Bankzugang,
  pin: string,
  frageTan: TanFrager,
  deps: AbrufDeps,
): Promise<Abrufergebnis> {
  const zuordnungen = await deps.zuordnungRepo.nachZugang(zugang.id);
  // Nicht mehr früh aussteigen, wenn keine Kontozuordnung besteht: ein Zugang kann
  // ausschliesslich ein Depot führen, und das hat keine Zuordnung — es ist kein
  // Zahlungskonto und wird mit keinem verknüpft.
  if (zuordnungen.length === 0 && !deps.depotRepo) return { konten: [], depots: [] };

  const sitzung = await deps.adapter.anmelden(zugang, pin, frageTan);

  // Bankparameter direkt nach der Anmeldung sichern: BPD/UPD können sich bei jedem
  // Auftrag ändern, und ein späterer Abbruch soll den frischen Stand nicht verwerfen.
  // Das Profil geht mit — es ist aus denselben Parametern abgeleitet und wäre sonst
  // genau dann veraltet, wenn sich etwas geändert hat.
  const profil = sitzung.profil;
  await deps.zugangRepo.speichern({
    ...zugang,
    bankparameter: sitzung.bankparameter(),
    profil: JSON.stringify(profil),
  });

  const konten = await deps.kontoRepo.alle();
  const befunde: AbrufBefund[] = [];

  for (const z of zuordnungen) {
    const bankkonto = sitzung.konten.find((k) => k.schluessel === z.schluessel);
    const zahlungskonto = konten.find((k) => k.id === z.zahlungskontoId);
    const bezeichnung = zahlungskonto?.bezeichnung ?? bankkonto?.bezeichnung ?? z.schluessel;
    const zeitraum = abrufZeitraum(z, deps.heute, deps.rueckgriffTage, profil);
    const von = zeitraum.von;

    if (!bankkonto) {
      befunde.push({
        zahlungskontoId: z.zahlungskontoId,
        bezeichnung,
        von,
        bis: deps.heute,
        fehler: `Die Bank meldet das zugeordnete Konto (${z.schluessel}) nicht mehr.`,
      });
      continue;
    }
    if (!zahlungskonto) {
      befunde.push({
        zahlungskontoId: z.zahlungskontoId,
        bezeichnung,
        von,
        bis: deps.heute,
        fehler: "Das verknüpfte Konto der App gibt es nicht mehr.",
      });
      continue;
    }
    // **Stillgelegt heisst: hier kommt nichts mehr dazu.** Der dritte Fall neben „die Bank
    // meldet es nicht mehr" und „unser Konto gibt es nicht mehr" — und er ist der einzige,
    // den der Nutzer selbst herbeigeführt hat.
    //
    // Übersprungen wird MIT Befund und nicht still: die Zuordnung steht weiter in den
    // Bankzugängen, und ein Abruf, der eines der aufgeführten Konten wortlos auslässt,
    // sieht nach einem Fehler aus, den man an der falschen Stelle sucht. Wer das Konto
    // wieder aufnimmt, ruft es ab wie vorher — die Verbindung bleibt unangetastet.
    if (!istAktiv(zahlungskonto)) {
      befunde.push({
        zahlungskontoId: z.zahlungskontoId,
        bezeichnung,
        von,
        bis: deps.heute,
        fehler: "Das Konto ist stillgelegt — es wird nicht abgerufen.",
      });
      continue;
    }

    // Der Saldo in EIGENEM try: er ist die Kontrollzahl und darf weder an einem
    // Umsatzfehler scheitern noch einen verursachen. Banken, die HKSAL nicht anbieten,
    // liefern schlicht null — dann kommt für diesen Tag eben kein Anker dazu.
    let saldo: Awaited<ReturnType<typeof sitzung.saldo>> = null;
    try {
      saldo = await sitzung.saldo(bankkonto);
    } catch {
      saldo = null;
    }

    /**
     * Den gemeldeten Stand als ANKER festhalten — aufgehoben, nicht überschrieben.
     *
     * Jeder Abruf ist ein Messpunkt gegen eine unabhängige Quelle. Wer sie wegwirft, kann
     * hinterher nur sagen „hier fehlen 600 Euro", nicht „zwischen dem 31.07. und dem
     * 31.08." — und die zweite Auskunft ist die, mit der man etwas anfangen kann.
     *
     * Auch dann, wenn die Umsätze scheitern: der Saldo allein sagt bereits, ob etwas
     * fehlt. Ohne Datum von der Bank gilt der Abruftag; das ist die Aussage, die sie
     * gerade gemacht hat.
     */
    async function ankerFesthalten() {
      if (!saldo) return;
      await deps.ankerRepo.speichern(
        bankAnker(z.zahlungskontoId, saldo.betrag, saldo.datum ?? deps.heute, new Date().toISOString()),
      );
    }

    /**
     * Die Vormerkungen des Kontos ERSETZEN — nicht ergänzen.
     *
     * Was die Bank nicht mehr meldet, gibt es nicht mehr: eine Vormerkung wird gebucht
     * oder sie fällt weg, und beides erfährt man nur daran, dass sie im nächsten Abruf
     * fehlt. Fortzuschreiben hiesse, eine Liste zu führen, die nur wächst und deren
     * Einträge nie enden.
     *
     * Auch eine LEERE Liste wird geschrieben, und das ist der Fall, den man leicht
     * wegoptimiert: „keine Vormerkungen mehr" ist die Aussage, wegen der man hinsieht.
     * Ohne sie stünden die alten für immer da.
     *
     * Läuft nur nach einem geglückten Abruf: nach einem Fehler wüssten wir nicht, ob die
     * Bank keine meldet oder ob wir nicht gefragt haben — und die alten wegzuwerfen wäre
     * dann eine Behauptung.
     */
    async function vormerkungenFesthalten(gemeldet: readonly Vormerkungszeile[]) {
      if (!deps.vormerkungRepo) return;
      const erfasstAm = new Date().toISOString();
      await deps.vormerkungRepo.ersetzen(
        z.zahlungskontoId,
        gemeldet.map((v) => ({
          ...v,
          id: crypto.randomUUID(),
          zahlungskontoId: z.zahlungskontoId,
          erfasstAm,
        })),
      );
    }

    /**
     * Die Stände aus den AUSZÜGEN als Anker festhalten — die eigentliche Ausbeute.
     *
     * Der Saldo oben kommt aus einer eigenen Abfrage (`HKSAL`), die nicht jede Bank
     * anbietet, und er sagt nur, wie es HEUTE steht. Die Auszugsstände fallen bei jedem
     * Abruf nebenbei an und decken den ABGEFRAGTEN ZEITRAUM ab: ein Abruf über zwei Jahre
     * bringt die Stände dieser zwei Jahre mit.
     *
     * Das ist der Unterschied zwischen „irgendwo in fünf Jahren fehlt etwas" und „zwischen
     * diesen beiden Stichtagen". Erst mit mehreren Ankern kann `abweichungsfenster`
     * überhaupt etwas eingrenzen — mit einem einzigen vergleicht es Anker gegen nichts.
     *
     * Auch dann, wenn die Umsätze scheitern: die Stände sind eine eigenständige Aussage.
     */
    async function auszugsSaldenFesthalten(staende: readonly Auszugsstand[]) {
      const erfasstAm = new Date().toISOString();
      for (const stand of staende) {
        // Ein einzelner unplausibler Stand darf den Abruf nicht kippen: `bankAnker` prüft
        // das Datum und wirft bei Unsinn. Die Buchungen sind das Wichtigere.
        try {
          await deps.ankerRepo.speichern(
            bankAnker(z.zahlungskontoId, stand.betrag, stand.datum, erfasstAm),
          );
        } catch {
          // stillschweigend übergehen — der Stand ist eine Zugabe, keine Bedingung
        }
      }
    }

    try {
      // Nur noch die WAHL des Nutzers. Das zuletzt getragene Format wird weiter
      // fortgeschrieben, entscheidet aber nichts mehr — siehe `Formatvorgabe`.
      const abruf = await sitzung.umsaetze(bankkonto, von, deps.heute, { wahl: z.formatwahl });
      await auszugsSaldenFesthalten(abruf.auszugsSalden);

      // Das Ziel steht fest — es kommt aus der Zuordnung, nicht aus einem Konto-Match
      // über die IBAN. Deshalb wird hier auch nichts angelegt.
      const ergebnis = await umsaetzeUebernehmen(
        {
          quelle: abruf.ergebnis.quelle,
          dateiname: `${zugang.bezeichnung} · ${bezeichnung} · ${von} bis ${deps.heute}`,
          zeitpunkt: new Date().toISOString(),
          rohUmsaetze: abruf.ergebnis.umsaetze,
          konten: [{ quelleKey: quelleKeyFuer(bankkonto.iban), kontoId: zahlungskonto.id }],
          // Ein Abruf gilt genau EINEM Konto eines Zugangs, und er weiss, welches Format
          // getragen hat. Bisher stand das nur im `dateiname` als Fliesstext — lesbar,
          // aber nicht auswertbar, und bei jeder Umbenennung eine Ratepartie.
          herkunft: {
            zugangId: zugang.id,
            zahlungskontoId: zahlungskonto.id,
            format: abruf.format,
          },
        },
        {
          kontoRepo: deps.kontoRepo,
          kategorieRepo: deps.kategorieRepo,
          umsatzRepo: deps.umsatzRepo,
          laufRepo: deps.laufRepo,
          id: deps.id,
          vorschlag: vorschlagMitKatalog(deps.kategorisierung),
        },
      );

      // Alles aus diesem Lauf direkt verbuchen. Ein Verdacht hält nichts mehr auf: er
      // steht am Umsatz und wird im Auszug an BEIDEN Zeilen gezeigt (siehe Kopf, 4).
      const [umsaetze, laeufe] = await Promise.all([deps.umsatzRepo.alle(), deps.laufRepo.alle()]);
      const abruflaeufe = new Set(laeufe.filter((l) => ABRUF_QUELLEN.has(l.quelle)).map((l) => l.id));
      const frisch = [
        ...umsaetze.filter((u) => u.status === "neu" && u.laufId === ergebnis.laufId),
        ...nachzubuchen(umsaetze, zahlungskonto.id, abruflaeufe),
      ];
      if (frisch.length > 0) {
        await umsaetzeVerbuchen(frisch, {
          ledgerRepo: deps.ledgerRepo,
          umsatzRepo: deps.umsatzRepo,
          id: deps.id,
          // Auch ohne Kategorievorschlag: was die Bank meldet, ist geflossen. Die
          // Kategorie darf danach kommen — sie fehlt sonst als Grund, eine Tatsache
          // nicht zu buchen.
          auchOhneKategorie: true,
          // Und als „noch anzusehen" vormerken: der Abruf bucht direkt, niemand hat die
          // Zeile zwischen Bank und Saldo in der Hand gehabt. Die Datei-Inbox setzt das
          // NICHT — dort übernimmt man jede Zeile einzeln und hat sie damit gesehen.
          zumPruefenVormerken: true,
        });
        // Ein Abruf gilt EINEM Konto: das Gegenbein einer Umbuchung liegt, wenn überhaupt,
        // schon gebucht auf dem anderen. Deshalb nach dem Verbuchen und über den Bestand.
        await umbuchungenErkennen({ umsatzIds: frisch.map((u) => u.id) }, {
          ledgerRepo: deps.ledgerRepo,
          umsatzRepo: deps.umsatzRepo,
          kontoRepo: deps.kontoRepo,
        });
      }

      await ankerFesthalten();
      await vormerkungenFesthalten(abruf.vormerkungen);
      // Das getragene Format mit fortschreiben. Es ist seit 2026-09-04 eine
      // AUFZEICHNUNG und keine Eingabe mehr: die Formatwahl fragt die Bank, nicht das
      // Gedächtnis (siehe `Formatvorgabe`). Aufgehoben wird es, weil es sagt, worüber
      // ein Bestand hereingekommen ist — und davon hängt ab, wie `umsatzart` und
      // `buchungsschluessel` zu deuten sind.
      await deps.zuordnungRepo.speichern({
        ...z,
        letzterAbrufBis: deps.heute,
        letztesFormat: abruf.format,
      });
      befunde.push({
        zahlungskontoId: z.zahlungskontoId,
        bezeichnung,
        von,
        bis: deps.heute,
        format: abruf.format,
        ergebnis,
        bankSaldo: saldo?.betrag,
        bankSaldoDatum: saldo?.datum,
        speicherzeitraumErreicht: zeitraum.gedeckelt ? zeitraum.grenze : undefined,
        warnungen: abruf.ergebnis.warnungen.length > 0 ? abruf.ergebnis.warnungen : undefined,
      });
    } catch (e) {
      // Auch im Fehlerfall wird ein geholter Saldo festgehalten (siehe `ankerFesthalten`).
      // `letzterAbrufBis` bleibt dagegen stehen — der Zeitraum wurde ja nicht geholt.
      await ankerFesthalten();
      befunde.push({
        zahlungskontoId: z.zahlungskontoId,
        bezeichnung,
        von,
        bis: deps.heute,
        bankSaldo: saldo?.betrag,
        bankSaldoDatum: saldo?.datum,
        fehler: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Die Depots — unabhängig von den Kontozuordnungen, weil ein Depot keine hat. Abgerufen
  // wird jedes, das die Bank in dieser Sitzung freigibt; ein Fehler dabei kippt den
  // übrigen Abruf nicht.
  const depots: DepotBefund[] = [];
  if (deps.depotRepo) {
    for (const bankkonto of sitzung.konten.filter((k) => k.kannDepot)) {
      try {
        const bestand = await sitzung.depot(bankkonto);
        if (!bestand) {
          // NICHT still überspringen. Die Bank gibt Bestände für dieses Konto frei und
          // meldet keinen — das ist eine Auskunft und kein Nichts, und ohne sie fehlt in
          // der Liste ein Konto, das man gerade noch gesehen hat.
          depots.push({
            schluessel: bankkonto.schluessel,
            bezeichnung: bankkonto.bezeichnung,
            ohneBestand: true,
          });
          continue;
        }
        const uebernahme = await depotUebernehmen(zugang.id, bankkonto, bestand, {
          depotRepo: deps.depotRepo,
          vorgabeVorsorgeziel: deps.vorgabeVorsorgeziel,
          id: deps.id,
          jetzt: new Date().toISOString(),
        });
        depots.push({ schluessel: bankkonto.schluessel, bezeichnung: bankkonto.bezeichnung, uebernahme });
      } catch (e) {
        depots.push({
          schluessel: bankkonto.schluessel,
          bezeichnung: bankkonto.bezeichnung,
          fehler: e instanceof Error ? e.message : String(e),
        });
      }
    }
  }

  // Die frisch gebuchten Zeilen an ihre Verträge hängen. EIN Lauf über den Bestand,
  // nicht einer je Zeile: die Pflege ist idempotent und schreibt nur Deltas.
  //
  // Das gehört hierher und nicht in die Oberfläche. Ohne diesen Aufruf trüge eine
  // abgerufene Vertragsrate keine Zuordnung — und zählte gegen das Budget ihrer
  // Kategorie, obwohl sie im Ausblick schon als Vertrag steht. Seit 2026-12-07 mit den
  // Zahlungsregeln: vorher fehlten sie hier, und eine abgerufene Sparrate fand ihren
  // Umbuchungsvertrag erst, wenn jemand die Verträge öffnete.
  if (deps.vertragspflege) {
    await vertraegePflegen({ ...deps.vertragspflege, ledger: deps.ledgerRepo, umsatzRepo: deps.umsatzRepo });
  }

  // Zum Schluss noch einmal: die Bank hat während der Aufträge womöglich neue Parameter
  // nachgeschoben.
  await deps.zugangRepo.speichern({
    ...zugang,
    bankparameter: sitzung.bankparameter(),
    profil: JSON.stringify(sitzung.profil),
  });
  return { konten: befunde, depots };
}
