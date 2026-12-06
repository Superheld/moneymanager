// Die Probebank: ein erfundener Abrufadapter, damit sich der ganze Weg des Bankabrufs
// ausprobieren lässt, ohne dass irgendwo eine echte Bank im Spiel ist.
//
// **Warum es sie gibt.** Echte Bankdaten kommen in der Entwicklung nicht vor (`CLAUDE.md`,
// „Echte Daten kommen in der Entwicklung nicht vor“). Der Abruf auf dem Server hat aber
// Zustand, Rückfragen und zwei verschiedene TAN-Wege; ohne eine Bank, die sie stellt, ließe
// sich nichts davon im lokalen Docker ansehen. Die Probebank stellt genau diese Fragen:
//
// - **Beim Anmelden einmal decoupled:** eine Freigabe „in der Banking-App“, die nach einigen
//   Sekunden von selbst kommt (der Adapter wartet, wie `fintsAdapter` bei decoupled wartet,
//   und zieht die Anzeige danach zurück).
// - **Beim Umsatzabruf einmal per abtippen:** eine feste Probe-TAN, die in der Frage steht.
//   Eine falsche TAN ist ein Fehler, eine fehlende (Abbruch) auch.
//
// **Alles an ihr ist erfunden:** Konten mit IBANs, deren Bankleitzahl es nicht gibt
// (`999999xx`), Umsätze mit sektorneutralen Namen. Sie nimmt jede nicht leere PIN an.
//
// **Aktiv ist sie nur, wo der Server sie ausdrücklich einschaltet** (`MM_PROBEBANK=1` UND ein
// Bestand, der als Spielstand angelegt wurde — `server/start.ts`): ein falsch gesetzter
// Schalter darf nie einen echten Bestand mit erfundenen Buchungen füllen. Diese Datei selbst
// weiß davon nichts; sie ist nur der Adapter.

import type {
  AbrufErgebnis,
  Abrufadapter,
  Abrufsitzung,
  Bankkonto,
  Bankprofil,
  Bankzugang,
  Saldo,
  TanFrager,
} from "../../application/fints/abrufPort";
import type { RohUmsatz } from "../../application/import";
import { FINTS_QUELLE } from "./uebersetzung";

/** Der Endpunkt der Probebank. `.invalid` ist reserviert und löst nie auf: es geht nichts hinaus. */
export const PROBEBANK_URL = "https://probebank.invalid/fints";

/** Die Bankleitzahl, die ein Probe-Zugang trägt — es gibt keine Bank in diesem Bereich. */
export const PROBEBANK_BLZ = "99999900";

/** Die TAN der Probebank. Sie steht in der Frage; ein Geheimnis ist sie nicht. */
export const PROBE_TAN = "123456";

/** Wie lange die „Freigabe in der Banking-App“ dauert. */
const DECOUPLED_VORGABE_MS = 4000;

export interface ProbebankOptionen {
  /** Wie lange die decoupled-Freigabe dauert; Tests setzen es klein. */
  readonly decoupledMs?: number;
  /**
   * Keine Rückfrage — weder die Freigabe beim Anmelden noch die TAN beim Umsatzabruf. Der
   * nächtliche Lauf des Servers stellt damit den Fall nach, in dem die Bank KEINE Freigabe
   * verlangt (Ausnahme von der starken Kundenauthentifizierung), und ein erfolgreicher Lauf
   * ohne Menschen lässt sich ansehen.
   */
  readonly ohneRueckfrage?: boolean;
}

/** Eine deutsche IBAN: Prüfziffern nach ISO 7064 (Modulo 97-10) über Bankleitzahl und Kontonummer. */
export function probeIban(blz: string, kontonummer: string): string {
  const bban = `${blz}${kontonummer.padStart(10, "0")}`;
  // „DE“ als Ziffern: D = 13, E = 14; die Prüfziffern selbst zählen zunächst als 00.
  const rest = BigInt(`${bban}131400`) % 97n;
  return `DE${String(98n - rest).padStart(2, "0")}${bban}`;
}

const KONTEN: readonly { nummer: string; blz: string; bezeichnung: string; saldo: number }[] = [
  { nummer: "1000001", blz: "99999900", bezeichnung: "Probekonto A", saldo: 123456 },
  { nummer: "1000002", blz: "99999901", bezeichnung: "Probekonto B", saldo: 654321 },
];

const bankkonto = (k: (typeof KONTEN)[number]): Bankkonto => ({
  nummer: k.nummer,
  schluessel: `${k.nummer}|`,
  iban: probeIban(k.blz, k.nummer),
  bezeichnung: k.bezeichnung,
  waehrung: "EUR",
  inhaber: "Probe Person",
  kannSaldo: true,
  kannUmsaetze: true,
  kannDepot: false,
});

const heuteIso = () => new Date().toISOString().slice(0, 10);

/** Alle Kalendertage von `von` bis `bis` (ISO), höchstens ein gutes Jahr. */
function tage(von: string, bis: string): string[] {
  const raus: string[] = [];
  const zahl = (iso: string) => {
    const [j, m, t] = iso.split("-").map(Number);
    return Date.UTC(j!, m! - 1, t!);
  };
  for (let z = zahl(von), n = 0; z <= zahl(bis) && n < 400; z += 86_400_000, n++) {
    raus.push(new Date(z).toISOString().slice(0, 10));
  }
  return raus;
}

/**
 * Die Umsätze eines Tages. Sie hängen NUR vom Datum ab, nicht vom Abruftag: dieselbe Zeit
 * ergibt dieselben Zeilen, und ein zweiter Abruf über den Rückgriff liefert Dubletten, die die
 * Dedup abfängt — wie bei einer echten Bank.
 */
function umsaetzeAm(konto: Bankkonto, tag: string): RohUmsatz[] {
  const t = Number(tag.slice(8, 10));
  const zeile = (i: number, betrag: number, gegenpartei: string, zweck: string): RohUmsatz => ({
    buchungstag: tag,
    valuta: tag,
    betrag,
    waehrung: "EUR",
    gegenpartei,
    verwendungszweck: zweck,
    kontoIban: konto.iban,
    kontoName: konto.bezeichnung,
    istUmbuchung: false,
    quelle: FINTS_QUELLE,
    nativeId: `${konto.schluessel}${tag}-${i}`,
  });
  if (konto.nummer === KONTEN[0]!.nummer) {
    return [
      ...(t === 1 ? [zeile(1, -75000, "Kesselmann Verwaltung", "Probe-Rate")] : []),
      ...(t === 15 ? [zeile(2, 210000, "Ohlert Gesellschaft", "Probe-Bezug")] : []),
      ...(t % 3 === 0 ? [zeile(3, -(2000 + t * 37), "Vibora Handel", `Probe-Einkauf ${t}`)] : []),
    ];
  }
  return [
    ...(t === 5 ? [zeile(1, 4200, "Wiese Rückzahlung", "Probe-Erstattung")] : []),
    ...(t === 20 ? [zeile(2, -990, "Ohlert Gesellschaft", "Probe-Entgelt")] : []),
  ];
}

class ProbeSitzung implements Abrufsitzung {
  readonly konten = KONTEN.map(bankkonto);
  readonly hinweise = ["0020 Probebank: Auftrag ausgeführt."];
  readonly bankNachrichten: readonly string[] = [];
  readonly tanVerfahren = "Probe-TAN";
  readonly profil: Bankprofil = {
    standAm: heuteIso(),
    tanVerfahren: [{ id: 1, name: "Probe-TAN", decoupled: false, mediumPflicht: false, medien: [] }],
    vorfaelle: [{ segment: "HKKAZ", version: 7, speicherzeitraumTage: 365 }],
    kontoVorfaelle: Object.fromEntries(this.konten.map((k) => [k.schluessel, ["HKKAZ", "HKSAL"]])),
  };
  /** Die TAN wird je Sitzung einmal verlangt, nicht je Konto. */
  private tanErteilt = false;

  constructor(
    private readonly frageTan: TanFrager,
    private readonly ohneRueckfrage = false,
  ) {}

  bankparameter(): string {
    return JSON.stringify({ probebank: true });
  }

  async saldo(konto: Bankkonto): Promise<Saldo | null> {
    const k = KONTEN.find((x) => `${x.nummer}|` === konto.schluessel);
    return k ? { betrag: k.saldo, datum: heuteIso(), waehrung: "EUR" } : null;
  }

  async umsaetze(konto: Bankkonto, vonIso: string, bisIso: string): Promise<AbrufErgebnis> {
    if (!this.tanErteilt && !this.ohneRueckfrage) {
      const tan = await this.frageTan({ text: `Probebank: gib die TAN ${PROBE_TAN} ein.`, decoupled: false });
      if (tan === undefined) throw new Error("Abgebrochen: keine TAN eingegeben.");
      if (tan.trim() !== PROBE_TAN) throw new Error("Probebank: falsche TAN.");
      this.tanErteilt = true;
    }
    return {
      ergebnis: { quelle: FINTS_QUELLE, umsaetze: tage(vonIso, bisIso).flatMap((t) => umsaetzeAm(konto, t)), warnungen: [] },
      format: "MT940",
      hinweise: [],
      auszugsSalden: [],
      vormerkungen: [],
    };
  }

  async depot(): Promise<null> {
    return null;
  }
}

const warte = (ms: number) => new Promise<void>((fertig) => setTimeout(fertig, ms));

export function probebank(opt: ProbebankOptionen = {}): Abrufadapter {
  return {
    id: "probebank",
    name: "Probebank (erfunden)",

    async anmelden(_zugang: Bankzugang, pin: string, frageTan: TanFrager): Promise<Abrufsitzung> {
      if (!pin) throw new Error("Probebank: keine PIN.");
      if (opt.ohneRueckfrage) return new ProbeSitzung(frageTan, true);
      // Die Freigabe „in der Banking-App“: angezeigt, dann wartet der Adapter selbst und
      // zieht die Anzeige danach zurück — derselbe Vertrag wie bei `fintsAdapter`.
      const rueckzug = new AbortController();
      void frageTan(
        { text: "Probebank: Bitte gib den Zugriff in deiner Banking-App frei. (Das geschieht gleich von selbst.)", decoupled: true },
        rueckzug.signal,
      );
      try {
        await warte(opt.decoupledMs ?? DECOUPLED_VORGABE_MS);
      } finally {
        rueckzug.abort();
      }
      return new ProbeSitzung(frageTan);
    },
  };
}
