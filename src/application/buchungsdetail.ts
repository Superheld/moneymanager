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
  BelegeImUmfeld,
  BelegeNachBuchung,
  BudgetRepository,
  BuchungenNachId,
  BuchungenNachTransfer,
  BuchungenVorhanden,
  DublettenfreigabeRepository,
  ImportLaufRepository,
  KategorieRepository,
  LaeufeNachId,
  LedgerPort,
  UmsatzRepository,
  VertragRepository,
  VertragszuordnungRepository,
  ZahlungskontoRepository,
  RuecklagenRepository,
  RuecklagenzuordnungRepository,
  RuecklagenzuordnungenNachBuchung,
  ZuordnungenNachBuchung,
} from "./ports";
import { alleRuecklagen, ruecklagenbestandZuBuchungenLaden } from "./ruecklagen/ruecklagenbestand";
import { ruecklagenwahlJeBuchung, type Ruecklagenwahl } from "./ruecklagen/ruecklageZuordnen";

/**
 * Die Ports des Dialogs — neben den grossen die kleinen für das gezielte Lesen (`ports.ts`,
 * „Gezielt lesen: was der Kontoauszug und der Buchungsdialog brauchen").
 */
export interface BuchungsdetailDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly kategorieRepo: KategorieRepository;
  /** `alle()` nur für den Entwurf ohne Konto (`entwurfsbestand`). */
  readonly umsatzRepo: UmsatzRepository & BelegeNachBuchung & BelegeImUmfeld;
  readonly laufRepo: ImportLaufRepository & LaeufeNachId;
  readonly ledger: LedgerPort & BuchungenNachId & BuchungenNachTransfer & BuchungenVorhanden;
  readonly vertragRepo: VertragRepository;
  readonly zuordnungRepo: VertragszuordnungRepository & ZuordnungenNachBuchung;
  readonly freigabeRepo: DublettenfreigabeRepository;
  /** Für die Einordnung — dieselbe Begründung wie in `KontenDeps`. */
  readonly budgetRepo: BudgetRepository;
  /**
   * Für die Einordnung: welche Rücklage eine Ausgabe über ihre Kategorie findet, und nur
   * ein Kauf, den eine Rücklage trug, gilt als Entnahme.
   */
  readonly ruecklagenRepo: RuecklagenRepository;
  /** Für die Einordnung: die ausdrücklichen Zuordnungen zu einer Rücklage. */
  readonly ruecklagenzuordnungRepo: RuecklagenzuordnungRepository & RuecklagenzuordnungenNachBuchung;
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

/**
 * Was der Dialog über EINE Zeile zeigt.
 *
 * **Gelesen wird, was diese Zeile braucht** (seit 2026-12-13), jedes Stück über einen eigenen
 * kleinen Port (`ports.ts`, „Gezielt lesen"). Bis dahin kamen jede Buchung, jeder Beleg, jeder
 * Lauf und jede Vertragszuordnung des Bestands, und die Zeile wurde darin gesucht. Jetzt:
 *
 * - die Buchung nach Id, ihre Beine über die `transferId` (das Gegenbein, und beim Löschen die
 *   Belege aller Beine), deren Belege (`zuBuchungen`, in der Reihenfolge von `alle()`, damit
 *   `belegZuBuchung` denselben ersten nimmt);
 * - für den Dublettenverdacht das Umfeld, das die Prüfung liest (`BelegeImUmfeld`): bei einer
 *   Buchung `ledgerVerdacht` mit `nurFuer` (dasselbe Urteil wie über den Bestand, Begründung
 *   dort) und dazu, ob die Buchungen dieses Umfelds noch stehen; bei einem Entwurf
 *   `entwurfVerdacht` über sein Konto und seine Quellzeilen;
 * - Lauf, Zuordnung und Rücklagen-Zuordnungen nur dieser Zeile — Einordnung und
 *   Rücklagenwahl lesen keine anderen (`einordnungUndWahl`).
 *
 * Die Freigaben kommen ganz (wenige, von Hand gesetzte Paare), ebenso die Auswahlen der
 * Maske und Budgets, Verträge, Rücklagen: Stammbestand, der nicht mit den Buchungen wächst.
 */
export async function buchungsdetailLaden(
  deps: BuchungsdetailDeps,
  frage: Buchungsdetailfrage,
): Promise<Buchungsdetail> {
  const [konten, kategorien, vertraege, freigaben, budgets, gefragt, entwurfsumfeld] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.kategorieRepo.alle(),
    deps.vertragRepo.alle(),
    deps.freigabeRepo.alle(),
    deps.budgetRepo.alle(),
    frage.istId ? deps.ledger.nachIds([frage.istId]) : Promise.resolve<IstBuchung[]>([]),
    frage.umsatzId ? deps.umsatzRepo.umfeldDesEntwurfs(frage.umsatzId) : Promise.resolve<Umsatz[]>([]),
  ]);
  const zuordnungenOnline = deps.kontozuordnungen ? await deps.kontozuordnungen() : [];
  const auswahl = {
    konten,
    kategorien,
    vertraege,
    onlineKonten: new Set(zuordnungenOnline.map((z) => z.zahlungskontoId)),
  };

  const buchung = gefragt.find((b) => b.id === frage.istId);
  const entwurf = frage.umsatzId ? entwurfsumfeld.find((u) => u.id === frage.umsatzId) : undefined;
  if (!buchung && !entwurf) return { ...auswahl, einordnung: KEINE, ruecklagenwahl: KEINE, belege: KEINE };

  const beine = buchung?.transferId ? await deps.ledger.nachTransfer(buchung.transferId) : buchung ? [buchung] : [];
  const [belegeDerBeine, buchungsumfeld, zuordnungen] = await Promise.all([
    beine.length > 0 ? deps.umsatzRepo.zuBuchungen(beine.map((b) => b.id)) : Promise.resolve<Umsatz[]>([]),
    // Die Dublettenfrage einer gebuchten Zeile — nur, wenn kein Entwurf gefragt ist.
    buchung && !entwurf ? deps.umsatzRepo.umfeldDerBuchungen([buchung.id]) : Promise.resolve<Umsatz[]>([]),
    buchung ? deps.zuordnungRepo.zuBuchungen([buchung.id]) : Promise.resolve<Vertragszuordnung[]>([]),
  ]);

  const umsatzZuBuchung = belegZuBuchung(belegeDerBeine);
  const beleg = buchung ? umsatzZuBuchung.get(buchung.id) : undefined;
  const eigener = entwurf ?? beleg;
  const freigegeben = freigegebenePaare(freigaben);

  // Ein Entwurf fragt „ist das schon bekannt?", eine gebuchte Zeile „steht das zweimal im
  // Saldo?" — beide über den Bestand gerechnet, deshalb hier und nicht im Dialog.
  const umfeld = entwurf ? await entwurfsbestand(deps, entwurf, entwurfsumfeld) : buchungsumfeld;
  const verdacht = entwurf
    ? entwurfVerdacht(entwurf, umfeld, freigegeben)
    : buchung
      ? await buchungsverdacht(deps, buchung.id, umfeld, freigegeben)
      : undefined;
  const zwilling = verdacht ? umfeld.find((u) => u.id === verdacht.zwillingUmsatzId) : undefined;
  const [zwillingBuchungen, laeufe] = await Promise.all([
    zwilling?.istbuchungId ? deps.ledger.nachIds([zwilling.istbuchungId]) : Promise.resolve<IstBuchung[]>([]),
    eigener ? deps.laufRepo.nachIds([eigener.laufId]) : Promise.resolve<ImportLauf[]>([]),
  ]);
  const zwillingBuchung = zwilling?.istbuchungId ? zwillingBuchungen.find((b) => b.id === zwilling.istbuchungId) : undefined;

  const zuordnung = buchung ? zuordnungen.find((z) => z.istbuchungId === buchung.id) : undefined;

  return {
    ...auswahl,
    buchung,
    entwurf,
    beleg,
    lauf: eigener ? laeufe.find((l) => l.id === eigener.laufId) : undefined,
    gegenbuchung: buchung?.transferId
      ? beine.find((b) => b.transferId === buchung.transferId && b.id !== buchung.id)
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
 * Der Bestand, gegen den ein Entwurf geprüft wird — sein Umfeld (`umfeldDesEntwurfs`).
 *
 * Mit einer Ausnahme: ein Entwurf ohne Konto. Das gibt es nur ohne Verarbeitungsstand (die
 * Spalte ist dort Pflicht), und kein Schreibweg der App hinterlässt so eine Zahlung. Sein
 * Vergleich liefe über alle Zahlungen, die ebenfalls ohne Konto sind; die hat das Umfeld nicht,
 * es geht über die Konten. Für diesen Fall bleibt es beim vollen Bestand, statt still anders zu
 * urteilen.
 */
async function entwurfsbestand(deps: BuchungsdetailDeps, entwurf: Umsatz, umfeld: readonly Umsatz[]): Promise<readonly Umsatz[]> {
  return entwurf.zahlungskontoId ? umfeld : deps.umsatzRepo.alle();
}

/**
 * „Steht das zweimal im Saldo?" für EINE Buchung, über ihr Umfeld: dasselbe Urteil wie über
 * den Bestand (`ledgerVerdacht` mit `nurFuer`). Ob die Buchungen der übrigen Belege noch
 * stehen, fragt das Ledger, ohne sie zu laden.
 */
export async function buchungsverdacht(
  deps: { readonly ledger: BuchungenVorhanden },
  istId: string,
  umfeld: readonly Umsatz[],
  freigegeben: ReadonlySet<string>,
): Promise<Dublettenverdacht | undefined> {
  const andere = new Set<string>();
  for (const u of umfeld) if (u.istbuchungId && u.istbuchungId !== istId) andere.add(u.istbuchungId);
  const vorhanden = andere.size > 0 ? await deps.ledger.vorhandene([...andere]) : new Set<string>();
  return ledgerVerdacht(umfeld, new Set([istId, ...vorhanden]), freigegeben, new Set([istId])).get(istId);
}

/**
 * Einordnung und Rücklagenwahl EINER Buchung — mit denselben Funktionen wie im Kontoauszug.
 *
 * Gerechnet wird nur über diese eine Buchung: beide Funktionen ordnen je Buchung ein, und
 * was sie dafür über den Bestand wissen müssen (Budgets, Verträge, Rücklagen und deren
 * Käufe), steht in ihrem Kontext, nicht in der Liste der Buchungen. Von den Zuordnungen
 * (Vertrag, Rücklage) lesen beide nur die dieser Buchung; mehr wird nicht geladen.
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
  const rb = await ruecklagenbestandZuBuchungenLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo, [buchung.id]);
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
