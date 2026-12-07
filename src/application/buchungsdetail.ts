// Was der Buchungsdialog über EINE Zeile zeigt — gerechnet am Ort der Daten.
//
// Der Dialog zeigt eine Buchung MIT ihrem Zusammenhang: Herkunft aus dem Import, das
// Gegenbein einer Umbuchung, den Vertrag dahinter, Dublettenverdacht, Einordnung, die Wahl
// einer Rücklage, die Auswahlen der Maske. Bis 2026-08-19 suchte er sich das aus acht
// Repositories selbst zusammen, danach bekam er es aus `buchungsdetailLaden` — aber als
// Basis: jede Buchung, jeden Beleg, jeden Lauf, jede Freigabe und die Einordnung aller
// Buchungen des Bestands, und die Oberfläche suchte daraus die eine Zeile heraus. Im
// Server-Betrieb ging so bei jedem Öffnen eines Buchungsdialogs der ganze Bestand über die
// Leitung. Seit 2026-12-07 fragt der Dialog für die Zeile, die er zeigt, und bekommt fertig,
// was er zeigt (`adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt nur an").
//
// Was mitkommt und nicht mit dem Bestand wächst, sind die Auswahlen der Maske: Konten,
// Kategorien, Verträge und welche Konten an einer Bank hängen. Die Kandidaten für das
// Gegenbein einer Umbuchung fragt der Dialog eigens nach, wenn er sie zeigt
// (`buchung/gegenbeinkandidaten.ts`).
//
// Alles LESENDE steht hier. Die Schreibfälle bleiben eigene Use-Cases (buchungErfassen,
// buchungSplitten, zuordnungVonHand …) — sie sind schon jeweils an ihrem Ort.
//
// Direkt in `src/application/` und nicht in `buchung/`: der Zusammenhang, den der Dialog
// zeigt, kommt aus Verträgen und Rücklagen, und beide stehen in der Rangfolge über der
// Buchung. Eine Sicht über mehrere Bereiche gehört keinem von ihnen.

import { belegZuBuchung } from "./buchung/belegZuBuchung";
import { einordnungJeBuchung, einordnungVon, type Buchungseinordnung } from "./einordnungssicht";
import type {
  IstBuchung,
  Kategorie,
  Vertrag,
  Vertragszuordnung,
  Zahlungskonto,
} from "../core";
import type { ImportLauf, Umsatz } from "./import";
import {
  entwurfVerdacht,
  freigegebenePaare,
  ledgerVerdacht,
  type Dublettenfreigabe,
  type Dublettenverdacht,
} from "./dubletten/dublettensicht";
import type {
  BudgetRepository,
  DublettenfreigabeRepository,
  ImportLaufRepository,
  KategorieRepository,
  LedgerPort,
  UmsatzRepository,
  VertragRepository,
  VertragszuordnungRepository,
  ZahlungskontoRepository,
  RuecklagenRepository,
  RuecklagenzuordnungRepository,
} from "./ports";
import { alleRuecklagen, ruecklagenbestandLaden } from "./ruecklagen/ruecklagenbestand";
import { ruecklagenwahlJeBuchung, type Ruecklagenwahl } from "./ruecklagen/ruecklageZuordnen";

export interface BuchungsdetailDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly kategorieRepo: KategorieRepository;
  readonly umsatzRepo: UmsatzRepository;
  readonly laufRepo: ImportLaufRepository;
  readonly ledger: LedgerPort;
  readonly vertragRepo: VertragRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
  readonly freigabeRepo: DublettenfreigabeRepository;
  /** Für die Einordnung — dieselbe Begründung wie in `KontenDeps`. */
  readonly budgetRepo: BudgetRepository;
  /**
   * Für die Einordnung: welche Rücklage eine Ausgabe über ihre Kategorie findet, und nur
   * ein Kauf, den eine Rücklage trug, gilt als Entnahme.
   */
  readonly ruecklagenRepo: RuecklagenRepository;
  /** Für die Einordnung: die ausdrücklichen Zuordnungen zu einer Rücklage. */
  readonly ruecklagenzuordnungRepo: RuecklagenzuordnungRepository;
  /**
   * Die Konto-Zuordnungen der Bankzugänge — daran hängt, welches Konto ONLINE geführt
   * wird. Optional, damit ein Aufrufer ohne Bankanbindung (Tests, Analyse) den Dialog
   * bekommt, ohne ein Repository mitzubringen, das er nicht hat: fehlt es, gilt kein
   * Konto als online, und das ist genau der Stand vor der Bankanbindung.
   */
  readonly kontozuordnungen?: () => Promise<readonly { readonly zahlungskontoId: string }[]>;
}

/**
 * Wonach der Dialog fragt: die Buchung, die er zeigt, und/oder der Entwurf (eine noch nicht
 * verbuchte Bankzeile), den er prüft. Beide fehlen beim Anlegen von Hand — dann kommen nur
 * die Auswahlen.
 *
 * Beide zugleich gibt es auch: aus einem Entwurf heraus öffnet „Gegenstück ansehen" die
 * gebuchte Zeile des Zwillings, und der Dialog prüft danach weiter den Entwurf. Die Frage
 * nach der Dublette bleibt dann die des Entwurfs.
 */
export interface Buchungsdetailfrage {
  readonly istId?: string;
  readonly umsatzId?: string;
}

/** Was die Dublettenprüfung zu dieser Zeile sagt — samt der Zeile, die sie meint. */
export interface Dublettenbefund {
  readonly verdacht: Dublettenverdacht;
  readonly zwilling: Umsatz;
  /** Die Buchung hinter dem Zwilling — nur ein verbuchter lässt sich im Dialog öffnen. */
  readonly zwillingBuchung?: IstBuchung;
}

export interface Buchungsdetail {
  // ── Die Auswahlen der Maske: Stammdaten, die nicht mit dem Bestand wachsen ──────────
  readonly konten: readonly Zahlungskonto[];
  readonly kategorien: readonly Kategorie[];
  readonly vertraege: readonly Vertrag[];
  /**
   * Konten, die an einer Bankverbindung hängen.
   *
   * Auf ihnen bestimmt die BANK, was steht: Datum und Betrag sind dort Tatsachen, keine
   * Eingabe, und eine von Hand geänderte Zahl wäre eine Behauptung gegen den Kontoauszug,
   * die beim nächsten Abgleich als Abweichung auftaucht — ohne dass noch jemand wüsste,
   * dass sie von Hand entstanden ist. Was sich hier ändern lässt, ist die EINORDNUNG
   * (Bezeichnung, Kategorie, Vertrag): die gehört dem Nutzer, nicht der Bank.
   */
  readonly onlineKonten: ReadonlySet<string>;

  // ── Was über DIESE Zeile bekannt ist ───────────────────────────────────────────────
  /** Die gefragte Buchung im frischen Stand — fehlt, wenn es sie nicht (mehr) gibt. */
  readonly buchung?: IstBuchung;
  /** Der gefragte Entwurf im frischen Stand — der Dialog kann ihn selbst geändert haben. */
  readonly entwurf?: Umsatz;
  /** Der Beleg der Buchung: Empfänger, Zweck und Herkunft stehen dort. */
  readonly beleg?: Umsatz;
  /** Der Import-Lauf, aus dem der Entwurf, sonst der Beleg stammt. */
  readonly lauf?: ImportLauf;
  /** Das andere Bein, wenn die Buchung Teil einer Umbuchung ist. */
  readonly gegenbuchung?: IstBuchung;
  /**
   * Was die Dublettenprüfung sagt — DIESELBE Rechnung wie im Kontoauszug.
   *
   * Zwei Fragen, zwei Wege (beide in `dublettensicht`): eine gebuchte Zeile fragt „steht
   * das zweimal im Saldo?" (`ledgerVerdacht`), ein Entwurf „ist das schon bekannt?" und
   * zählt auch Verworfenes mit (`entwurfVerdacht`). Der Dialog hat sich das lange selbst
   * gerechnet, und zwar anders als der Auszug — zwei Auskünfte über dieselbe Buchung.
   */
  readonly dublette?: Dublettenbefund;
  /**
   * Eine „ist kein Duplikat"-Entscheidung zu dieser Zeile — sichtbar, damit sie umkehrbar
   * bleibt. Festgehalten wird sie zwischen zwei Umsätzen, nicht zwei Buchungen: ein Entwurf
   * hat noch keine Buchung.
   */
  readonly freigabe?: Dublettenfreigabe;
  /** Die Vertragszuordnung der Buchung, falls es eine gibt (auch „keiner" von Hand). */
  readonly zuordnung?: Vertragszuordnung;
  /** Der Vertrag dahinter. */
  readonly vertrag?: Vertrag;
  /**
   * Was die GESPEICHERTE Buchung kaufmännisch ist — DIESELBE Abbildung wie im Kontoauszug,
   * aus derselben Funktion. Stünde hier eine andere Art als an der Zeile, aus der der
   * Dialog geöffnet wurde, wäre der Satz dazu die Erklärung von nichts.
   */
  readonly einordnung: readonly Buchungseinordnung[];
  /** Die Anteile, für die eine Rücklage zu wählen ist (`ruecklagenwahlJeBuchung`); leer, wo es nichts zu wählen gibt. */
  readonly ruecklagenwahl: readonly Ruecklagenwahl[];
  /**
   * Die Belege der Buchung und, bei einer Umbuchung, aller ihrer Beine: was beim Löschen
   * zurück in den Eingang geht. Ein Bein, das allein gelöscht würde, bliebe verwaist —
   * deshalb nimmt das Löschen eine Umbuchung ganz, und ihre Belege mit.
   */
  readonly belege: readonly Umsatz[];
}

const KEINE: readonly never[] = [];

export async function buchungsdetailLaden(
  deps: BuchungsdetailDeps,
  frage: Buchungsdetailfrage,
): Promise<Buchungsdetail> {
  const [konten, kategorien, umsaetze, laeufe, buchungen, vertraege, zuordnungen, freigaben, budgets] =
    await Promise.all([
      deps.kontoRepo.alle(),
      deps.kategorieRepo.alle(),
      deps.umsatzRepo.alle(),
      deps.laufRepo.alle(),
      deps.ledger.alle(),
      deps.vertragRepo.alle(),
      deps.zuordnungRepo.alle(),
      deps.freigabeRepo.alle(),
      deps.budgetRepo.alle(),
    ]);
  const zuordnungenOnline = deps.kontozuordnungen ? await deps.kontozuordnungen() : [];
  const auswahl = {
    konten,
    kategorien,
    vertraege,
    onlineKonten: new Set(zuordnungenOnline.map((z) => z.zahlungskontoId)),
  };

  const buchung = frage.istId ? buchungen.find((b) => b.id === frage.istId) : undefined;
  const entwurf = frage.umsatzId ? umsaetze.find((u) => u.id === frage.umsatzId) : undefined;
  if (!buchung && !entwurf) return { ...auswahl, einordnung: KEINE, ruecklagenwahl: KEINE, belege: KEINE };

  const umsatzZuBuchung = belegZuBuchung(umsaetze);
  const beleg = buchung ? umsatzZuBuchung.get(buchung.id) : undefined;
  const eigener = entwurf ?? beleg;
  const freigegeben = freigegebenePaare(freigaben);

  // Ein Entwurf fragt „ist das schon bekannt?", eine gebuchte Zeile „steht das zweimal im
  // Saldo?" — die zweite Frage braucht den ganzen Bestand, deshalb hier und nicht im Dialog.
  const verdacht = entwurf
    ? entwurfVerdacht(entwurf, umsaetze, freigegeben)
    : buchung
      ? ledgerVerdacht(umsaetze, new Set(buchungen.map((b) => b.id)), freigegeben).get(buchung.id)
      : undefined;
  const zwilling = verdacht ? umsaetze.find((u) => u.id === verdacht.zwillingUmsatzId) : undefined;
  const zwillingBuchung = zwilling?.istbuchungId ? buchungen.find((b) => b.id === zwilling.istbuchungId) : undefined;

  const zuordnung = buchung ? zuordnungen.find((z) => z.istbuchungId === buchung.id) : undefined;
  const beine = buchung?.transferId ? buchungen.filter((b) => b.transferId === buchung.transferId) : buchung ? [buchung] : [];

  return {
    ...auswahl,
    buchung,
    entwurf,
    beleg,
    lauf: eigener ? laeufe.find((l) => l.id === eigener.laufId) : undefined,
    gegenbuchung: buchung?.transferId
      ? buchungen.find((b) => b.transferId === buchung.transferId && b.id !== buchung.id)
      : undefined,
    dublette: verdacht && zwilling ? { verdacht, zwilling, zwillingBuchung } : undefined,
    freigabe: eigener ? freigaben.find((f) => f.umsatzA === eigener.id || f.umsatzB === eigener.id) : undefined,
    zuordnung,
    vertrag: zuordnung?.vertragId ? vertraege.find((v) => v.id === zuordnung.vertragId) : undefined,
    ...(buchung
      ? await einordnungUndWahl(deps, buchung, { kategorien, budgets, konten, zuordnungen, vertraege })
      : { einordnung: KEINE, ruecklagenwahl: KEINE }),
    belege: beine.flatMap((b) => {
      const u = umsatzZuBuchung.get(b.id);
      return u ? [u] : [];
    }),
  };
}

/**
 * Einordnung und Rücklagenwahl EINER Buchung — mit denselben Funktionen wie im Kontoauszug.
 *
 * Gerechnet wird nur über diese eine Buchung: beide Funktionen ordnen je Buchung ein, und
 * was sie dafür über den Bestand wissen müssen (Budgets, Verträge, Rücklagen und deren
 * Käufe), steht in ihrem Kontext, nicht in der Liste der Buchungen.
 */
async function einordnungUndWahl(
  deps: BuchungsdetailDeps,
  buchung: IstBuchung,
  e: {
    kategorien: readonly Kategorie[];
    budgets: Awaited<ReturnType<BudgetRepository["alle"]>>;
    konten: readonly Zahlungskonto[];
    zuordnungen: readonly Vertragszuordnung[];
    vertraege: readonly Vertrag[];
  },
): Promise<{ einordnung: readonly Buchungseinordnung[]; ruecklagenwahl: readonly Ruecklagenwahl[] }> {
  const rb = await ruecklagenbestandLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo);
  const einordnungen = einordnungJeBuchung({ buchungen: [buchung], ...e, ...rb });
  const einordnung = einordnungVon(einordnungen, buchung.id);
  // Welche Anteile gerade auf eine Zuordnung warten — aus derselben Einordnung wie die Pille.
  const wartend = new Set<string>();
  for (const x of einordnung) if (x.wartetAuf) wartend.add(`${buchung.id}\u0000${x.kategorieId ?? ""}`);
  // Alle Rücklagen, beendete eingeschlossen: zur Wahl stehen nur laufende, aber eine
  // Zuordnung auf eine beendete soll ihren Namen zeigen. Ohne Wahl bleibt, was einem
  // Vertrag gehört — dort entscheidet die Zuordnung nichts (dieselbe Regel wie in der
  // Einordnung, `vertragId` zählt).
  const wahl = ruecklagenwahlJeBuchung(
    [buchung], e.kategorien, alleRuecklagen(rb), rb.ruecklagenzuordnungen, wartend,
    new Set(e.zuordnungen.filter((z) => z.vertragId).map((z) => z.istbuchungId)),
  );
  return { einordnung, ruecklagenwahl: wahl.get(buchung.id) ?? KEINE };
}
