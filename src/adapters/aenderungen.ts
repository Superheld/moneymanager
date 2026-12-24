// Woher die Änderungsmeldung eines Schreibaufrufs kommt (die Form steht in
// `application/aenderungsmeldung.ts`).
//
// **Zwei Hälften.** Was ein Weg an BUCHUNGEN ändert, schreibt `dienste.ts` an den Ports mit,
// über die er schreibt (`Aenderungsmitschrift`, gefüllt in `mitschreiben`): welche Buchung
// gespeichert, gelöscht, einem Vertrag oder einer Rücklage zugeordnet wurde, auf welchem
// Konto sie steht und welche Felder sich wirklich geändert haben (`reichweiteZwischen`).
// Mitgeschrieben statt vom Use-Case gemeldet, aus demselben Grund wie die Pflege der
// Verträge: ein Weg fasst oft mehr an als die Zeile, um die es geht (das Gegenbein, die
// Zuordnung danach), und eine Liste, die jeder Use-Case selbst führt, vergässe genau das.
// Was ein Weg in den übrigen BEREICHEN ändert, steht je Weg fest (`SCHREIBWEGE`): ein Budget
// anzulegen, ändert immer die Budgets, und mitzuschreiben gäbe es dort nichts, was die
// Tabelle nicht schon sagt.
//
// **Ein neuer Weg bleibt nicht still ohne Meldung.** Jeder Name aus `SCHREIBEND`
// (`testwerkzeug/schreibwege.ts`) steht hier, und `aenderungsmeldung.test.ts` spielt jeden
// gegen den Spielstand durch und vergleicht die Meldung mit dem, was sich in jeder Tabelle
// tatsächlich geändert hat: ein Weg, der mehr ändert, als er meldet, ist rot.
//
// **Die Meldung hängt am Versprechen, das der Aufruf zurückgibt** (`gemeldetVermerken`,
// `meldungZu`). Kein Zustand ausserhalb des Aufrufs: zwei Aufrufe, die gleichzeitig laufen —
// zwei Geräte am Server, zwei Klicks in der App —, haben je ihr eigenes Versprechen und je
// ihre eigene Mitschrift, und nichts kann sich vermischen. Eine Kennung des Aufrufs oder ein
// Speicher je Ablauf (`AsyncLocalStorage`) wäre im Browser gar nicht zu haben. Wer den Aufruf
// umwickelt und ein neues Versprechen zurückgibt (der Zuschnitt der Bankzugänge im Server),
// verliert die Mitschrift — dann gilt, was die Tabelle sagt, und für Buchungen „alle“.

import {
  ALLES_GEAENDERT,
  AENDERUNGSBEREICHE,
  hoehereReichweite,
  meldungenVereinen,
  type Aenderungsbereich,
  type Aenderungsmeldung,
  type IstBuchung,
  type Reichweite,
} from "../application";

/**
 * Wie ein Schreibweg Buchungen ändert: gar nicht, mitgeschrieben an den Ports (`mitschrift`),
 * oder so, dass es sich nicht eingrenzen lässt (`alle`: ein Import, das Löschen eines Kontos,
 * der Start mit einer vollen Pflege der Verträge).
 */
export type Buchungsweg = "keine" | "mitschrift" | "alle";

export interface Schreibweg {
  readonly bereiche: readonly Aenderungsbereich[];
  readonly buchungen: Buchungsweg;
}

const weg = (buchungen: Buchungsweg, ...bereiche: Aenderungsbereich[]): Schreibweg => ({ bereiche, buchungen });

/**
 * Jeder Schreibweg mit dem, was er ausser Buchungen ändern kann. Geprüft gegen den Bestand
 * vorher und nachher in `aenderungsmeldung.test.ts`; wer hier einen Bereich weglässt, den der
 * Weg schreibt, ist dort rot.
 */
export const SCHREIBWEGE: Readonly<Record<string, Schreibweg>> = {
  // Budgets
  budgetLoeschen: weg("keine", "budgets"),
  budgetBetragLoeschen: weg("keine", "budgets"),
  budgetAnlegen: weg("keine", "budgets"),
  // Legt die Kategorie mit an, wenn es sie noch nicht gibt.
  budgetErstellen: weg("keine", "budgets", "kategorien"),
  budgetAendern: weg("keine", "budgets"),
  budgetvorschlagVerwerfen: weg("keine", "einstellungen"),
  uebertragvorschlagVerwerfen: weg("keine", "einstellungen"),
  // Einstellungen
  regionSetzen: weg("keine", "einstellungen"),
  experimentSetzen: weg("keine", "einstellungen"),
  letztesKontoMerken: weg("keine", "einstellungen"),
  vertragsvorschlagIgnorieren: weg("keine", "einstellungen"),
  // Stammdaten, Kategorien, Konten
  konfigurationImport: weg("keine", "kategorien"),
  personAnlegen: weg("keine", "stammdaten"),
  personLoeschen: weg("keine", "stammdaten", "konten", "vertraege"),
  kontoAnlegen: weg("keine", "konten"),
  kontoAendern: weg("keine", "konten"),
  bereichskontenSetzen: weg("keine", "konten", "einstellungen"),
  kategorieAnlegen: weg("keine", "kategorien"),
  kategorieAendern: weg("keine", "kategorien"),
  standardkategorienAnlegen: weg("keine", "kategorien"),
  kategorieLoeschen: weg("alle", "kategorien", "budgets", "ruecklagen"),
  kontoLoeschen: weg("keine", "konten"),
  kontoStilllegen: weg("keine", "konten"),
  kontoWiederaufnehmen: weg("keine", "konten"),
  kontoVollstaendigLoeschen: weg("alle", "konten", "import", "fints", "depot", "vertraege", "ruecklagen", "budgets"),
  kontostandFesthalten: weg("keine", "konten"),
  anfangsbestandAbgleichen: weg("mitschrift", "konten"),
  // Bankzugänge
  bankzugangSpeichern: weg("keine", "fints"),
  bankzugangAendern: weg("keine", "fints"),
  bankkontenUebernehmen: weg("keine", "konten", "fints"),
  umsatzformatSetzen: weg("keine", "fints"),
  bankzugangLoeschen: weg("keine", "fints", "import"),
  kontozuordnungSpeichern: weg("keine", "fints"),
  kontozuordnungLoeschen: weg("keine", "fints"),
  // Vermögen und Depot
  vorsorgezielFestlegen: weg("keine", "vermoegen"),
  vorsorgezielLoeschen: weg("keine", "vermoegen", "depot"),
  vorsorgeAendern: weg("keine", "vermoegen"),
  vorsorgeAnnahmeLoeschen: weg("keine", "vermoegen"),
  depotAendern: weg("keine", "depot"),
  depotAngabenAendern: weg("keine", "depot"),
  vermoegenswertErstellen: weg("keine", "vermoegen"),
  vermoegenswertAngabenAendern: weg("keine", "vermoegen"),
  schuldErstellen: weg("keine", "vermoegen"),
  schuldAngabenAendern: weg("keine", "vermoegen"),
  // Am Konto ist es seine Klasse, am Depot und am Vermögenswert ein Verweis.
  vorsorgeZaehlt: weg("keine", "konten", "depot", "vermoegen"),
  vermoegenswertAnlegen: weg("keine", "vermoegen"),
  vermoegenswertAendern: weg("keine", "vermoegen"),
  vermoegenswertFuehren: weg("keine", "vermoegen"),
  vermoegenswertLoeschen: weg("keine", "vermoegen"),
  wertEintragen: weg("keine", "vermoegen"),
  wertEntfernen: weg("keine", "vermoegen"),
  schuldAnlegen: weg("keine", "vermoegen"),
  schuldAendern: weg("keine", "vermoegen"),
  schuldFuehren: weg("keine", "vermoegen"),
  schuldLoeschen: weg("keine", "vermoegen"),
  restschuldEintragen: weg("keine", "vermoegen"),
  restschuldEntfernen: weg("keine", "vermoegen"),
  // Rücklagen
  ruecklageAnlegen: weg("keine", "ruecklagen"),
  ruecklageAktualisieren: weg("keine", "ruecklagen"),
  ruecklageErstellen: weg("keine", "ruecklagen"),
  ruecklageAendern: weg("keine", "ruecklagen"),
  ersatzErstellen: weg("keine", "ruecklagen"),
  ersatzAendern: weg("keine", "ruecklagen"),
  ruecklageKategorieAendern: weg("keine", "ruecklagen"),
  ruecklageFormAendern: weg("keine", "ruecklagen"),
  ruecklageAlsSparziel: weg("keine", "ruecklagen"),
  altruecklageAusbuchen: weg("mitschrift", "ruecklagen"),
  ruecklageRateLoeschen: weg("keine", "ruecklagen"),
  ruecklageZuordnen: weg("mitschrift"),
  ruecklageAbschliessen: weg("keine", "ruecklagen"),
  ruecklageAusbuchen: weg("mitschrift", "ruecklagen"),
  // Nimmt die Zuordnungen der Rücklage mit, ohne die Buchungen dahinter zu kennen.
  ruecklageLoeschen: weg("alle", "ruecklagen"),
  // Verträge
  vertragAnlegen: weg("mitschrift", "vertraege"),
  vertragAktualisieren: weg("mitschrift", "vertraege"),
  vertragLoeschen: weg("mitschrift", "vertraege"),
  vertragErstellen: weg("mitschrift", "vertraege"),
  vertragAendern: weg("mitschrift", "vertraege"),
  vertragsregelAendern: weg("mitschrift", "vertraege"),
  vertragskategorieUebertragen: weg("mitschrift"),
  vertragserkennungSpeichern: weg("mitschrift", "vertraege"),
  vertragZuordnenVonHand: weg("mitschrift"),
  vertraegeSammelZuordnen: weg("mitschrift"),
  vertragZuordnungZuruecksetzen: weg("mitschrift"),
  // Belege und Eingang
  importUebernehmen: weg("alle", "import", "vertraege", "klassifikator"),
  umsatzSpeichern: weg("mitschrift", "import"),
  umsaetzeSammelKategorisieren: weg("keine", "import"),
  umsaetzeSammelVerwerfen: weg("keine", "import"),
  umsaetzeBuchen: weg("mitschrift", "import"),
  inboxVerbuchen: weg("mitschrift", "import"),
  inboxRestVerwerfen: weg("mitschrift", "import"),
  entwuerfeVerbuchen: weg("mitschrift", "import"),
  entwuerfeZuordnen: weg("mitschrift", "import"),
  entwuerfeWeglegen: weg("mitschrift", "import"),
  entwurfZurueckholen: weg("mitschrift", "import"),
  // Erkennen
  modellTrainieren: weg("keine", "klassifikator"),
  herkunftUmschalten: weg("keine", "klassifikator", "einstellungen"),
  wortSperren: weg("keine", "klassifikator"),
  wortFreigeben: weg("keine", "klassifikator"),
  grundausstattungZurueck: weg("keine", "klassifikator"),
  kategorieAbgleichAnwenden: weg("mitschrift", "kategorien"),
  // Buchungen
  dublettenFreigeben: weg("mitschrift", "import"),
  dublettenFreigabeAufheben: weg("mitschrift", "import"),
  umbuchungErfassen: weg("mitschrift"),
  buchungenSammelbearbeiten: weg("mitschrift"),
  kategorieSetzen: weg("mitschrift"),
  buchungenLoeschen: weg("mitschrift", "import"),
  buchungErfassen: weg("mitschrift"),
  buchungBearbeiten: weg("mitschrift"),
  buchungLoeschen: weg("mitschrift", "import"),
  pruefmarkerSetzen: weg("mitschrift"),
  buchungenAbhaken: weg("mitschrift"),
  umbuchungLoeschen: weg("mitschrift", "import"),
  bankzeileVerwerfen: weg("mitschrift", "import"),
  buchungSplitten: weg("mitschrift"),
  splitAufheben: weg("mitschrift"),
  buchungenPaaren: weg("mitschrift"),
  gegenbeinErzeugen: weg("mitschrift"),
  umbuchungsBeinBearbeiten: weg("mitschrift"),
  paarungLoesen: weg("mitschrift"),
  buchungZuruecksetzen: weg("mitschrift"),
  buchungAendern: weg("mitschrift", "import"),
  buchungAufteilen: weg("mitschrift"),
  buchungsaufteilungAufheben: weg("mitschrift"),
  buchungUmbuchen: weg("mitschrift"),
  umbuchungLoesen: weg("mitschrift"),
  buchungEntfernen: weg("mitschrift", "import"),
  buchungsaenderungenZuruecknehmen: weg("mitschrift"),
  // Der Start legt an, was fehlt, und pflegt die Verträge über den ganzen Bestand.
  appStarten: weg("alle", "kategorien", "vertraege", "einstellungen"),
  // Der Bankabruf geht nicht über die Leitung, sondern als Auftrag (`leitung/abrufclient.ts`);
  // er bringt Buchungen, Belege, Vormerkungen und Depotstände auf jedes Konto eines Zugangs.
  bankAbrufen: weg("alle", "import", "fints", "depot", "konten", "vertraege"),
  bankAbrufenMit: weg("alle", "import", "fints", "depot", "konten", "vertraege"),
  // Die Prüfung eines Zugangs merkt sich, was die Bank über sich sagt.
  bankzugangPruefen: weg("keine", "fints"),
  bankzugangPruefenMit: weg("keine", "fints"),
};

// --- Die Mitschrift der Buchungen ---------------------------------------------

/**
 * Felder einer Buchung, die nur die Zeile selbst zeigt — keine Summe, kein Saldo, keine
 * Auswahl über Buchungen liest sie. Alles, was hier nicht steht und nicht `LAGE` ist, gilt als
 * Einordnung: ein neues Feld an der Buchung ist damit vorsichtig eingeordnet, bis jemand
 * entscheidet, dass es nur die Zeile betrifft.
 */
const NUR_ZEILE = ["notiz", "zuPruefen", "kategorieHerkunft", "rohHash"] as const;
/** Felder, die Saldo oder Reihenfolge einer Liste verschieben. */
const LAGE = ["kontoId", "datum", "betrag"] as const;

/** Die Buchung, wie sie gespeichert wird: fehlende Felder in der Form, die die Tabelle trägt. */
function gespeichert(b: IstBuchung): Record<string, unknown> {
  return {
    kontoId: b.kontoId,
    datum: b.datum,
    betrag: b.betrag,
    kategorieId: b.kategorieId ?? null,
    kategorieHerkunft: b.kategorieHerkunft ?? "automatisch",
    charakter: b.charakter,
    quelle: b.quelle,
    notiz: b.notiz ?? null,
    transferId: b.transferId ?? null,
    gegenkontoId: b.gegenkontoId ?? null,
    rohHash: b.rohHash ?? null,
    zuPruefen: !!b.zuPruefen,
    budgetrelevant: b.budgetrelevant !== false,
    aufteilungen: (b.aufteilungen ?? []).map((a) => [a.kategorieId, a.betrag, a.notiz ?? null]),
  };
}

const gleich = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Wie weit der Schritt von `alt` zu `neu` reicht; `null`, wenn sich nichts geändert hat.
 * Eine neue oder gelöschte Buchung verschiebt immer die Lage.
 */
export function reichweiteZwischen(alt: IstBuchung | undefined, neu: IstBuchung | undefined): Reichweite | null {
  if (!alt && !neu) return null;
  if (!alt || !neu) return "lage";
  const a = gespeichert(alt);
  const n = gespeichert(neu);
  if (LAGE.some((f) => !gleich(a[f], n[f]))) return "lage";
  const einordnung = Object.keys(n).filter((f) => !(LAGE as readonly string[]).includes(f) && !(NUR_ZEILE as readonly string[]).includes(f));
  if (einordnung.some((f) => !gleich(a[f], n[f]))) return "einordnung";
  return NUR_ZEILE.some((f) => !gleich(a[f], n[f])) ? "zeile" : null;
}

/**
 * Was ein Aufruf an Buchungen geändert hat, gesammelt während er läuft.
 *
 * Bis `grenze` Buchungen wird jede einzeln geführt; darüber (ein grosser Stapel aus dem
 * Eingang) heisst die Antwort „alle": dann lohnte weder das Nachsehen vorher noch eine Liste,
 * die ein Bildschirm doch nur als „ganz neu" lesen würde.
 */
export class Aenderungsmitschrift {
  /** Buchung → die Konten, auf denen sie stand und steht. */
  private readonly buchungen = new Map<string, Set<string>>();
  /** Buchungen, deren Konto erst am Ende nachgesehen wird, mit ihrer Reichweite. */
  private readonly offen = new Map<string, Reichweite>();
  private readonly konten = new Set<string>();
  private readonly bereiche = new Set<Aenderungsbereich>();
  private reichweite: Reichweite | null = null;
  private alles = false;

  constructor(private readonly grenze: number) {}

  /** Ob jede Buchung noch einzeln geführt wird — sonst lohnt kein Nachsehen mehr. */
  get einzeln(): boolean {
    return !this.alles && this.buchungen.size + this.offen.size <= this.grenze;
  }

  /** Eine Buchung, von `alt` zu `neu` (eine fehlt: angelegt bzw. gelöscht). */
  schritt(alt: IstBuchung | undefined, neu: IstBuchung | undefined): void {
    const r = reichweiteZwischen(alt, neu);
    const id = (neu ?? alt)?.id;
    if (!r || !id) return;
    // Stand sie schon offen da (zugeordnet, bevor sie gespeichert wurde), gilt auch das.
    this.reichweite = hoehereReichweite(hoehereReichweite(this.reichweite, r), this.offen.get(id) ?? null);
    const konten = this.buchungen.get(id) ?? new Set<string>();
    for (const k of [alt?.kontoId, neu?.kontoId]) if (k) konten.add(k);
    this.buchungen.set(id, konten);
    this.offen.delete(id);
    this.grenzePruefen();
  }

  /**
   * Eine Buchung, deren Konto der Weg nicht in der Hand hat (eine Zuordnung, ein Beleg). Ihr
   * Konto wird am Ende nachgesehen; gibt es sie dann nicht mehr, fällt sie heraus — eine
   * gelöschte Buchung meldet ihr Löschen selbst (`schritt`).
   */
  buchung(id: string, r: Reichweite): void {
    if (this.buchungen.has(id)) {
      this.reichweite = hoehereReichweite(this.reichweite, r);
      return;
    }
    this.offen.set(id, hoehereReichweite(this.offen.get(id) ?? null, r)!);
    this.grenzePruefen();
  }

  /** Ein Konto, dessen Liste sich als Ganzes verschiebt (sein Anfangsbestand). */
  konto(id: string, r: Reichweite): void {
    this.konten.add(id);
    this.reichweite = hoehereReichweite(this.reichweite, r);
  }

  bereich(b: Aenderungsbereich): void {
    this.bereiche.add(b);
  }

  /** Nicht einzugrenzen. */
  allesGeaendert(): void {
    this.alles = true;
  }

  private grenzePruefen(): void {
    if (this.buchungen.size + this.offen.size > this.grenze) this.alles = true;
  }

  /** Die Meldung; `kontenVon` sieht die Konten der offenen Buchungen nach (die es noch gibt). */
  async meldung(kontenVon: (ids: readonly string[]) => Promise<ReadonlyMap<string, string>>): Promise<Aenderungsmeldung> {
    const bereiche = AENDERUNGSBEREICHE.filter((b) => this.bereiche.has(b));
    if (this.alles) return meldungenVereinen({ ...ALLES_GEAENDERT, bereiche: [] }, { buchungen: [], konten: [], reichweite: null, bereiche });
    let reichweite = this.reichweite;
    const ids = new Set(this.buchungen.keys());
    const konten = new Set(this.konten);
    for (const k of this.buchungen.values()) for (const x of k) konten.add(x);
    if (this.offen.size > 0) {
      const gefunden = await kontenVon([...this.offen.keys()]);
      for (const [id, r] of this.offen) {
        const konto = gefunden.get(id);
        if (!konto) continue;
        ids.add(id);
        konten.add(konto);
        reichweite = hoehereReichweite(reichweite, r);
      }
    }
    return { buchungen: [...ids], konten: [...konten], reichweite: ids.size > 0 || konten.size > 0 ? reichweite : null, bereiche };
  }
}

// --- Die Meldung am Versprechen -----------------------------------------------

/**
 * Die Mitschrift eines laufenden oder fertigen Aufrufs, am Versprechen, das er zurückgab. Ein
 * `WeakMap`: ist das Versprechen vergessen, ist es die Meldung auch.
 */
const MITSCHRIFTEN = new WeakMap<Promise<unknown>, Promise<Aenderungsmeldung>>();

/** Hängt die Meldung an das Versprechen eines Aufrufs (`dienste.ts`, `gemeldet`). */
export function gemeldetVermerken<T>(versprechen: Promise<T>, meldung: Promise<Aenderungsmeldung>): Promise<T> {
  MITSCHRIFTEN.set(versprechen, meldung);
  return versprechen;
}

/** Was nur die Tabelle sagt, ohne Mitschrift. */
function ausDerTabelle(w: Schreibweg): Aenderungsmeldung {
  const bereiche = { buchungen: [], konten: [], reichweite: null, bereiche: w.bereiche } as const;
  return w.buchungen === "keine" ? bereiche : meldungenVereinen({ ...ALLES_GEAENDERT, bereiche: [] }, bereiche);
}

/**
 * Die Meldung zum Aufruf `name`, der `versprechen` zurückgegeben hat — erst, wenn er fertig
 * ist. `null` für einen Aufruf, der nichts schreibt.
 *
 * Die Tabelle gibt die Bereiche; die Buchungen kommen aus der Mitschrift, wenn der Weg eine
 * hat. Fehlt sie (der Aufruf wurde umwickelt) oder kann der Weg nicht eingrenzen (`alle`),
 * heisst es für Buchungen „alle“ — die Antwort, die nie etwas stehen lässt.
 */
export function meldungZu(name: string, versprechen: unknown): Promise<Aenderungsmeldung> | null {
  const w = SCHREIBWEGE[name];
  if (!w) return null;
  const mitschrift = versprechen instanceof Promise ? MITSCHRIFTEN.get(versprechen) : undefined;
  if (!mitschrift || w.buchungen === "alle") return Promise.resolve(ausDerTabelle(w));
  return mitschrift.then((m) => meldungenVereinen(m, { buchungen: [], konten: [], reichweite: null, bereiche: w.bereiche }));
}
