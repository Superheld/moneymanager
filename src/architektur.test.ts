// Der Wächter über die Schichtgrenzen.
//
// Warum ein Test und kein ESLint: das Projekt hat gar keinen Linter, und
// `@typescript-eslint/parser` unterstützt das hier installierte TypeScript 7 nicht
// (Peer bis 6.0). Ein Test kostet keine Abhängigkeit, läuft in `npm test` und hängt
// damit schon in der CI. Und er kann mehr als eine Import-Regel: die ALTLAST unten ist
// prüfbar, sie darf nicht verrotten.
//
// Die Regel selbst steht in CLAUDE.md. Hier steht sie ausführbar.
//
//   adapters ──▶ application ──▶ core
//
// Die STRENGE Fassung (Entscheidung 2026-08-19): die UI kennt `core` und
// `adapters/persistence` NICHT. Sie importiert Domänen-Vokabular und Use-Cases aus
// `application/`, sonst nichts. Warum streng: eine Domänenregel, die die UI umgehen
// kann, wird sie irgendwann umgehen — beim Budgetverbrauch ist genau das passiert
// (Vertragszahlungen zählten doppelt, weil jeder Screen seine eigene Buchungsliste
// zusammenstellte).

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, dirname, sep } from "node:path";
import { RANG_ALTLAST, RECHNUNG_ALTLAST } from "./architektur.altlast";

/** Das Verzeichnis `src/`; alle Pfade dieser Prüfung sind relativ dazu. */
const SRC = resolve(__dirname);

/**
 * UI-Dateien, die noch direkt auf `core` oder `adapters/persistence` zugreifen.
 *
 * **Sie ist leer.** Die gesamte Oberfläche geht über `application/`; solange die
 * Migration lief, stand die Restschuld hier — sichtbar im Repo statt in einem Ticket.
 *
 * Sie bleibt stehen, weil sie zwei Dinge kann, die ein gelöschtes Array nicht kann: sie
 * benennt den Ausnahmefall, falls es je wieder einen gibt, und der Test darunter hält
 * sie ehrlich — ein Eintrag, der nichts mehr verletzt, lässt ihn fehlschlagen. Neue
 * Einträge gehören nicht hinein: was neu gebaut wird, wird gleich richtig gebaut.
 */
const ALTLAST: readonly string[] = [];

/** Alle Produktivdateien unter `src/` — Tests zählen nicht (sie dürfen schichtübergreifend prüfen). */
function produktivDateien(verzeichnis = SRC): string[] {
  const raus: string[] = [];
  for (const eintrag of readdirSync(verzeichnis)) {
    if (eintrag === "node_modules") continue;
    const voll = join(verzeichnis, eintrag);
    if (statSync(voll).isDirectory()) {
      raus.push(...produktivDateien(voll));
    } else if (/\.tsx?$/.test(eintrag) && !/\.(test|d)\./.test(eintrag)) {
      raus.push(voll);
    }
  }
  return raus;
}

/** Die Schicht, in der eine Datei liegt — „core", „application", „adapters/ui" … */
function schicht(datei: string): string {
  // BEIDE Trenner, und das ist kein Gürtel-und-Hosenträger. `relative` liefert auf
  // Windows Backslashes; ein `split("/")` ergibt dort genau ein Element, `teile[0]` ist
  // der ganze Pfad, und keine einzige Datei wird je „core" zugeordnet. Die Tests unten
  // liefen damit nicht rot, sondern GRÜN über eine leere Menge — der Wächter hätte auf
  // Windows nichts mehr geprüft und es nicht gesagt. Der Test „sieht überhaupt etwas"
  // weiter unten ist die zweite Hälfte derselben Absicherung.
  const teile = relative(SRC, datei).split(/[\\/]/);
  if (teile[0] === "adapters") return `adapters/${teile[1]}`;
  return teile[0];
}

/**
 * Die Schichten, die eine Datei über RELATIVE Importe erreicht. Pakete (react, i18next)
 * interessieren hier nicht — die Regel gilt der Richtung im eigenen Code.
 */
function importierteSchichten(datei: string): Set<string> {
  const quelle = readFileSync(datei, "utf8");
  const ziele = new Set<string>();
  for (const [, pfad] of quelle.matchAll(/from\s*"([^"]+)"/g)) {
    if (!pfad.startsWith(".")) continue;
    const aufgeloest = resolve(dirname(datei), pfad);
    if (!aufgeloest.startsWith(SRC)) continue;
    ziele.add(schicht(aufgeloest));
  }
  return ziele;
}

const DATEIEN = produktivDateien();
const kurz = (d: string) => relative(SRC, d);

describe("Schichtgrenzen", () => {
  /**
   * Der Wächter über den Wächter: sieht er überhaupt Dateien?
   *
   * Jede Prüfung unten filtert `DATEIEN` auf eine Schicht und meldet die Verstösse darin.
   * Findet der Filter nichts, ist die Liste leer und der Test grün — er sagt dann „keine
   * Verstösse", meint aber „nicht hingesehen". Genau das ist auf Windows passiert, weil
   * `schicht()` den Pfad nicht mehr zerlegen konnte, und niemand hätte es gemerkt.
   */
  it("sieht überhaupt etwas — jede geprüfte Schicht trägt Dateien", () => {
    const leer = ["core", "application", "adapters/ui", "adapters/persistence"].filter(
      (s) => !DATEIEN.some((d) => schicht(d) === s),
    );
    expect(leer, "diese Schichten wurden von keiner Datei getroffen").toEqual([]);
  });

  // Die Grenze, die schon immer hält — und die wichtigste: ein Kern ohne IO ist der
  // Grund, warum die ganze Suite in Sekunden durchläuft.
  it("core importiert nichts nach außen", () => {
    const verstoesse = DATEIEN.filter((d) => schicht(d) === "core")
      .map((d) => ({ datei: kurz(d), zieht: [...importierteSchichten(d)].filter((z) => z !== "core") }))
      .filter((v) => v.zieht.length > 0);
    expect(verstoesse).toEqual([]);
  });

  it("application kennt nur core", () => {
    const erlaubt = new Set(["core", "application"]);
    const verstoesse = DATEIEN.filter((d) => schicht(d) === "application")
      .map((d) => ({ datei: kurz(d), zieht: [...importierteSchichten(d)].filter((z) => !erlaubt.has(z)) }))
      .filter((v) => v.zieht.length > 0);
    expect(verstoesse).toEqual([]);
  });

  it("die UI greift weder auf core noch auf die Persistenz durch", () => {
    const verboten = new Set(["core", "adapters/persistence"]);
    const verstoesse = DATEIEN.filter((d) => schicht(d) === "adapters/ui")
      .filter((d) => !ALTLAST.includes(kurz(d)))
      .map((d) => ({ datei: kurz(d), zieht: [...importierteSchichten(d)].filter((z) => verboten.has(z)) }))
      .filter((v) => v.zieht.length > 0);
    expect(verstoesse).toEqual([]);
  });

  // Eingebetteter Fremdcode (`vendor/`) ist Infrastruktur, kein Kern. Er kennt dieses
  // Projekt nicht — und sobald er es kennte, liesse er sich nicht mehr gegen seine
  // Herkunft abgleichen: jeder Import in unsere Richtung waere eine Aenderung, die beim
  // naechsten Abgleich entweder verlorengeht oder ihn blockiert.
  it("vendor kennt das Projekt nicht", () => {
    const verstoesse = DATEIEN.filter((d) => schicht(d) === "vendor")
      .map((d) => ({ datei: kurz(d), zieht: [...importierteSchichten(d)].filter((z) => z !== "vendor") }))
      .filter((v) => v.zieht.length > 0);
    expect(verstoesse).toEqual([]);
  });

  // Und die Gegenrichtung: fremde Datenformen kommen nur über einen Adapter herein, der
  // sie uebersetzt. Zoege die UI direkt aus `vendor/`, stuenden Fliesskomma-Betraege und
  // fremde Feldnamen mitten im Screen — genau das, was die Schichtgrenze verhindert.
  it("nur die Adapter benutzen vendor — nicht der Kern, nicht die Anwendung, nicht die UI", () => {
    const draussen = new Set(["core", "application", "adapters/ui"]);
    const verstoesse = DATEIEN.filter((d) => draussen.has(schicht(d)))
      .map((d) => ({ datei: kurz(d), zieht: [...importierteSchichten(d)].filter((z) => z === "vendor") }))
      .filter((v) => v.zieht.length > 0);
    expect(verstoesse).toEqual([]);
  });

  // Der Einstieg (`App.tsx`, `main.tsx`) liegt direkt in `src/` und gehört damit zu keiner
  // der Schichten oben — `schicht()` liefert für ihn seinen eigenen Dateinamen, und kein
  // Filter trifft ihn. Bis 2026-11-10 holte sich `App.tsx` dort unbemerkt ein Repository.
  // Für ihn gilt dieselbe Regel wie für die Oberfläche, deren Teil er ist.
  it("der Einstieg direkt in src/ greift weder auf core noch auf die Persistenz durch", () => {
    const verboten = new Set(["core", "adapters/persistence"]);
    const direktInSrc = DATEIEN.filter((d) => dirname(d) === SRC);
    expect(direktInSrc.map(kurz), "der Einstieg wurde nicht gefunden").toContain("App.tsx");
    const verstoesse = direktInSrc
      .map((d) => ({ datei: kurz(d), zieht: [...importierteSchichten(d)].filter((z) => verboten.has(z)) }))
      .filter((v) => v.zieht.length > 0);
    expect(verstoesse).toEqual([]);
  });

  // Ohne diese Prüfung wäre die ALTLAST eine Liste, die niemand je wieder anfasst: ein
  // migrierter Screen bliebe darin stehen, und beim nächsten Direktzugriff fiele es
  // keinem auf. Sie muss mit jeder Migration kürzer werden.
  it("die Altlast-Liste enthält nur, was wirklich noch verletzt", () => {
    const verboten = new Set(["core", "adapters/persistence"]);
    const ueberfluessig = ALTLAST.filter((eintrag) => {
      const datei = join(SRC, eintrag);
      if (!DATEIEN.includes(datei)) return true; // Datei gibt es nicht mehr
      return [...importierteSchichten(datei)].every((z) => !verboten.has(z));
    });
    expect(ueberfluessig).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Modulgrenzen — welcher Bereich welchen anderen kennen darf
// ---------------------------------------------------------------------------
//
// Die Schichtgrenzen oben sagen, in welche RICHTUNG eine Schicht blickt. Innerhalb einer
// Schicht liegen die Bereiche nebeneinander (`core/budgets/`, `core/ruecklagen/` …), und
// zwischen ihnen gibt es Richtungen, die gelten sollen, ohne dass der Compiler sie kennt.
// Hier stehen sie als Daten, in zwei Formen:
//
// - die RANGFOLGE (`RANG`): jeder Bereich hat eine Stufe und kennt nur Bereiche UNTER sich.
//   Sie gilt für Code — Importe, Namen über die Fassaden, Aufrufe über `dienste`.
// - einzelne GRENZEN (`MODULGRENZEN`): ein Paar „A kennt B nicht", das zusätzlich die
//   Texte und die Bausteine einschliesst. Was dort steht, muss die Rangfolge schon sagen;
//   die Grenze ist die strengere Fassung desselben.
//
// Beides gilt in Kern, Anwendung und Oberfläche zugleich, mit denselben Bereichsnamen —
// sie heissen in allen drei Schichten gleich, und genau dafür (`CLAUDE.md` des Projekts, „Wie die
// Schichten innen gegliedert sind").
//
// Was ZWEI Bereiche gegeneinander abwägt, gehört keinem von beiden, sondern direkt in den
// Ordner der Schicht (`core/zustaendigkeit.ts`). Was dort liegt, ist deshalb von jeder Regel
// ausgenommen, in BEIDE Richtungen: es kennt alle Bereiche, und ein Bereich darf benutzen,
// was es abgewogen hat. Das ist eine bewusste Grenze dieser Prüfung — ein Weg Bereich →
// bereichsübergreifende Datei → anderer Bereich bleibt unsichtbar. Er ist gewollt, solange
// diese Datei wirklich abwägt; eine Datei, die nur dorthin zieht, um der Regel zu entgehen, sieht der
// Test nicht, die Durchsicht schon.

interface Modulgrenze {
  /** Der Bereich, für den die Regel gilt. */
  readonly bereich: string;
  /** Der Bereich, den er nicht kennen darf — weder Code noch Texte. */
  readonly kenntNicht: string;
}

/**
 * Die Grenzen, die STRENGER gelten als die Rangfolge: auch für i18n-Schlüssel und für die
 * Bausteine, die der Bereich benutzt. Ob er den Code des anderen kennt, prüft die
 * Rangfolge; der Test „jede Grenze steht auch in der Rangfolge" hält beide beisammen.
 *
 * - **Rücklagen kennen keine Budgets** (2026-11-16). Ein Budget zählt „ohne die Rücklage
 *   auf seiner Unterkategorie" und muss deshalb von ihr wissen; eine Rücklage braucht für
 *   ihren Stand kein Budget. Wo das Budget doch mitspricht — am selben Knoten gewinnt es —,
 *   ist das eine Abwägung zwischen beiden und steht bereichsübergreifend in
 *   `core/zustaendigkeit.ts`.
 */
const MODULGRENZEN: readonly Modulgrenze[] = [{ bereich: "ruecklagen", kenntNicht: "budgets" }];

/**
 * Die Rangfolge der Fachbereiche, unten → oben (2026-11-17). Ein Bereich kennt nur Bereiche
 * mit KLEINERER Zahl; gleichrangige kennen sich nicht. Der Grund je Stufe steht in der
 * `CLAUDE.md` des Projekts; hier nur, was beim Lesen der Tabelle sonst stolpern lässt.
 *
 * Jeder Ordner direkt unter `core/`, `application/` und `adapters/ui/` braucht hier einen
 * Eintrag (oder einen in `ABBILDUNG` bzw. `KEIN_BEREICH`) — ein unbekannter Ordner macht
 * den Test rot. Sonst liefe ein neuer Bereich still ohne Regel.
 */
const RANG: Readonly<Record<string, number>> = {
  stammdaten: 0,
  kategorien: 0, // der Baum; das Training darüber ist `klassifikator`
  zugang: 0,
  sicherung: 0, // nur die Rotation der Sicherungen, kennt nichts als `basis`
  konten: 1,
  import: 2, // der Beleg — die Buchung verweist auf ihn, nicht umgekehrt
  dubletten: 3,
  fints: 3,
  buchung: 4,
  depot: 4,
  vertraege: 5,
  // Das Training und die Kategorisierungskette — in der Oberfläche `ui/training` (siehe
  // `ABBILDUNG`).
  klassifikator: 6,
  ruecklagen: 7,
  budgets: 8,
  vermoegen: 9,
  // Die Sichten: sie ziehen zusammen, was darunter liegt, und niemand braucht sie.
  analyse: 10,
  uebersicht: 10,
  einstellungen: 10,
  // Die Review-Inbox: Belege prüfen, zuordnen und verbuchen. Sie öffnet den Buchungsdialog
  // und fragt Dubletten, Umbuchungen und Verträge — eine Sicht über den Beleg, nicht der Beleg.
  // Nur in der Oberfläche; die Use-Cases dahinter gehören ihren Bereichen.
  review: 10,
  // Der Kontoauszug („Buchungen", `ScreenId` `konten`): Buchungen eines Kontos mit
  // Einordnung, Dubletten, Verträgen, Vormerkungen und Depot. Er zeigt das Konto, ist aber
  // nicht das Konto — eine Sicht über alles, was auf ihm geschieht. Nur in der Oberfläche.
  kontoauszug: 10,
  // Die Kontenverwaltung zeigt Konten UND Bankzugänge auf einem Bildschirm, und beim Anlegen
  // eines Kontos wird der Bankzugang gewählt. Wer zusammensetzt, steht mindestens so hoch
  // wie das Höchste, das er zeigt. Nur in der Oberfläche.
  kontenverwaltung: 10,
};

/**
 * Ordner, die unter anderem Namen ein Bereich der Rangfolge SIND.
 *
 * - `training` heisst in der Oberfläche so, weil die Navigation den Bereich so nennt;
 *   fachlich ist es der Klassifikator wie in Kern und Anwendung, nicht der Kategorienbaum.
 * - `vorsorge` ist ein Teil von Vermögen: das Vorsorgevermögen ist das Nettovermögen, die
 *   Regeln stehen in `core/vermoegen/CLAUDE.md`, die Oberfläche im Vermögen-Screen. Die
 *   Ordner bleiben vorerst; für die Regel ist es ein Bereich, Bezüge untereinander sind frei.
 */
const ABBILDUNG: Readonly<Record<string, string>> = { training: "klassifikator", vorsorge: "vermoegen" };

/** Ordner, die bewusst KEIN Bereich sind: Primitive quer durch alles, geteilte Bausteine. */
const KEIN_BEREICH: readonly string[] = ["basis", "bausteine"];

/**
 * Die neue Oberfläche liegt in `ui/neu/` und hat darunter dieselben Bereichsordner wie die
 * alte. Für jede Regel hier ist sie deshalb kein eigener Bereich, sondern eine zweite Ebene:
 * `ui/neu/budgets` IST `budgets`, mit seinem Rang und seinen Grenzen. Was direkt in `neu/`
 * liegt, ist der Rahmen und zählt wie eine Datei direkt in `ui/`.
 */
const NEU = "neu";

/** Die Schichten, die nach Bereichen gegliedert sind. */
const SCHICHTEN_MIT_BEREICHEN: readonly string[] = ["core", "application", "adapters/ui"];

/** Pfad relativ zu `src/`, immer mit `/` — damit die Altlast auf jeder Plattform gleich aussieht. */
const pfadname = (d: string) => kurz(d).split(/[\\/]/).join("/");

/** Der Bereich einer Datei innerhalb ihrer Schicht — `undefined` für Dateien direkt im Ordner der Schicht. */
function bereich(datei: string): string | undefined {
  const s = schicht(datei);
  if (!SCHICHTEN_MIT_BEREICHEN.includes(s)) return undefined;
  const teile = relative(join(SRC, s), datei).split(/[\\/]/);
  if (s === "adapters/ui" && teile[0] === NEU) teile.shift();
  return teile.length > 1 ? teile[0] : undefined;
}

/** Ein relativer Importpfad als Datei — wie TypeScript ihn auflöst, soweit es hier vorkommt. */
function aufloesen(von: string, pfad: string): string | undefined {
  const basis = resolve(dirname(von), pfad);
  for (const k of [basis, `${basis}.ts`, `${basis}.tsx`, join(basis, "index.ts"), join(basis, "index.tsx")]) {
    try {
      if (statSync(k).isFile()) return k;
    } catch {
      // gibt es nicht — nächster Kandidat
    }
  }
  return undefined;
}

/**
 * Der Quelltext ohne ganze Kommentarzeilen und ohne Blockkommentare am Zeilenanfang.
 * Nötig, weil die Fassaden ihre Listen kommentieren — ein „(`budgetStand`, …)" darin ist
 * kein Export. Kommentare HINTER Code bleiben stehen; sie kommen in Importlisten nicht vor.
 */
function ohneKommentare(quelle: string): string {
  return quelle.replace(/^\s*\/\*[\s\S]*?\*\//gm, "").replace(/^\s*\/\/.*$/gm, "");
}

/** Die Namen in einer Liste `{ a, type B, c as d }` — je Eintrag [Name dort, Name hier]. */
function namensliste(liste: string): [string, string][] {
  return liste
    .split(",")
    .map((t) => t.trim().replace(/^type\s+/, ""))
    .filter((t) => t.length > 0)
    .map((t) => {
      const [dort, hier] = t.split(/\s+as\s+/);
      return [dort.trim(), (hier ?? dort).trim()];
    });
}

const importeJeDatei = new Map<string, { ziel: string; namen: string[] }[]>();

/** Die relativen Importe einer Datei, je Ziel die benannten Namen (die Namen DORT). */
function importe(datei: string): { ziel: string; namen: string[] }[] {
  const gemerkt = importeJeDatei.get(datei);
  if (gemerkt) return gemerkt;
  const quelle = ohneKommentare(readFileSync(datei, "utf8"));
  const raus: { ziel: string; namen: string[] }[] = [];
  importeJeDatei.set(datei, raus);
  for (const [, klausel, pfad] of quelle.matchAll(/\bimport\s+([^;]*?)\s*from\s*"([^"]+)"/g)) {
    if (!pfad.startsWith(".")) continue;
    const ziel = aufloesen(datei, pfad);
    if (!ziel) continue;
    const liste = /\{([^}]*)\}/.exec(klausel)?.[1] ?? "";
    raus.push({ ziel, namen: namensliste(liste).map(([dort]) => dort) });
  }
  return raus;
}

const herkunftJeDatei = new Map<string, Map<string, string>>();

/**
 * Woher jeder Name kommt, den eine Datei exportiert: aus ihr selbst oder — über
 * `export … from` und `export * from` — aus der Datei, die ihn DEKLARIERT.
 *
 * Ohne das sähe die Regel nur die Hälfte: Anwendung und Oberfläche importieren nie aus
 * einzelnen Kerndateien, sondern aus den Fassaden (`core/index.ts`, `application/index.ts`).
 * Ein Typ aus `core/budgets/` käme dort als Import von „core" an und keinem Bereich
 * zu — und eine Rücklage, die ihn benutzt, liefe grün durch.
 */
function exportHerkunft(datei: string, unterwegs = new Set<string>()): Map<string, string> {
  const gemerkt = herkunftJeDatei.get(datei);
  if (gemerkt) return gemerkt;
  const raus = new Map<string, string>();
  if (unterwegs.has(datei)) return raus;
  unterwegs.add(datei);
  const quelle = ohneKommentare(readFileSync(datei, "utf8"));
  const deklariert =
    /\bexport\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;
  for (const [, name] of quelle.matchAll(deklariert)) raus.set(name, datei);
  for (const [, liste, pfad] of quelle.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    const ziel = pfad.startsWith(".") ? aufloesen(datei, pfad) : undefined;
    if (!ziel) continue;
    const dort = exportHerkunft(ziel, unterwegs);
    for (const [name, hier] of namensliste(liste)) raus.set(hier, dort.get(name) ?? ziel);
  }
  for (const [, pfad] of quelle.matchAll(/\bexport\s+(?:type\s+)?\*\s+from\s*"([^"]+)"/g)) {
    const ziel = pfad.startsWith(".") ? aufloesen(datei, pfad) : undefined;
    if (!ziel) continue;
    for (const [name, herkunft] of exportHerkunft(ziel, unterwegs)) if (!raus.has(name)) raus.set(name, herkunft);
  }
  herkunftJeDatei.set(datei, raus);
  return raus;
}

const DIENSTE = join(SRC, "adapters", "dienste.ts");
/**
 * Die Tür: die Oberfläche ruft über sie, nicht über `dienste.ts` (siehe dort). Für die
 * Rangfolge ist sie dieselbe Sache — ein Name aus der Tür führt auf dieselben Use-Cases wie
 * der gleichnamige aus `dienste`; sähe die Prüfung sie nicht so, wäre sie für die ganze
 * Oberfläche blind geworden.
 */
const DIENSTZUGANG = join(SRC, "adapters", "dienstzugang.ts");

/**
 * Was eine Funktion aus `adapters/dienste.ts` aufruft: die Dateien, aus denen die Namen in
 * ihrem Rumpf stammen. Die Oberfläche ruft Use-Cases nicht selbst, sondern über diese
 * Verdrahtung — ohne den Blick hinein wäre „ruft einen Use-Case der Budgets auf" für die
 * Regel nur „importiert aus dienste".
 *
 * Der Rumpf reicht bis zur nächsten Zeile, die am Rand mit `export`, `function`, `const`
 * oder einem Kommentar beginnt; so ist die Datei gebaut. Gezählt werden nur Namen, die
 * `dienste` selbst importiert — Repositories und Konstanten zählen nicht.
 */
function dienstHerkunft(name: string): string[] {
  const quelle = readFileSync(DIENSTE, "utf8");
  const zeilen = quelle.split("\n");
  const start = zeilen.findIndex((z) => new RegExp(`^export\\s+(?:async\\s+)?function\\s+${name}\\b`).test(z));
  if (start < 0) return [DIENSTE];
  let ende = start + 1;
  while (ende < zeilen.length && !/^(export|function|async|const|let|\/\/|\/\*)/.test(zeilen[ende])) ende++;
  const rumpf = zeilen.slice(start, ende).join("\n");
  const raus = new Set<string>();
  for (const [, liste, pfad] of ohneKommentare(quelle).matchAll(/\bimport\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    const ziel = pfad.startsWith(".") ? aufloesen(DIENSTE, pfad) : undefined;
    if (!ziel) continue;
    // Gesucht wird der Name, unter dem `dienste` ihn führt — bei `budgetLoeschen as
    // budgetLoeschenUseCase` der zweite —, zurückverfolgt wird der erste.
    for (const [dort, hier] of namensliste(liste)) {
      if (new RegExp(`\\b${hier}\\b`).test(rumpf)) raus.add(exportHerkunft(ziel).get(dort) ?? ziel);
    }
  }
  return [...raus];
}

/**
 * Jede Datei, aus der eine Datei etwas bezieht, bis zu ihrem Ursprung verfolgt: direkt,
 * über eine Fassade (`index.ts`) bis zur deklarierenden Datei, über `dienste` bis zu den
 * Use-Cases dahinter.
 */
function bezuege(datei: string): string[] {
  const raus = new Set<string>();
  for (const { ziel, namen } of importe(datei)) {
    if (ziel === DIENSTE || ziel === DIENSTZUGANG) {
      for (const n of namen) for (const h of dienstHerkunft(n)) raus.add(h);
    } else if (/[\\/]index\.tsx?$/.test(ziel)) {
      const herkunft = exportHerkunft(ziel);
      for (const n of namen) raus.add(herkunft.get(n) ?? ziel);
      if (namen.length === 0) raus.add(ziel);
    } else {
      raus.add(ziel);
    }
  }
  return [...raus];
}

/** Steht in der Datei ein i18n-Schlüssel aus dem Namensraum `bereich.`? In jeder Form. */
function schluesselAus(datei: string, namensraum: string): string[] {
  const quelle = readFileSync(datei, "utf8");
  return [...quelle.matchAll(new RegExp(`["'\`]((?:${NEU}\\.)?${namensraum}\\.[\\w.]+)`, "g"))].map((m) => m[1]);
}

const UI_BAUSTEINE = [join(SRC, "adapters", "ui", "bausteine"), join(SRC, "adapters", "ui", NEU, "bausteine")];

/** Die Bereiche der Oberfläche, die eine Datei aus `bausteine/` direkt importieren — gemessen. */
function nutzerBereiche(baustein: string): Set<string> {
  const raus = new Set<string>();
  for (const d of DATEIEN) {
    if (schicht(d) !== "adapters/ui") continue;
    const b = bereich(d);
    if (!b || b === "bausteine") continue;
    if (importe(d).some((i) => i.ziel === baustein)) raus.add(b);
  }
  return raus;
}

describe("Modulgrenzen", () => {
  // Wie oben: eine Regel, die nichts sieht, ist grün. Hier gibt es mehr Stellen, an denen
  // sie blind werden kann — die Bereichsordner, die Fassaden, `dienste`, die Bausteine,
  // das Suchmuster der Schlüssel —, und jede wird einzeln geprüft.
  it("sieht überhaupt etwas — Bereiche, Fassaden, dienste, Bausteine, Schlüssel", () => {
    const blind: string[] = [];
    for (const g of MODULGRENZEN) {
      for (const s of SCHICHTEN_MIT_BEREICHEN) {
        for (const b of [g.bereich, g.kenntNicht]) {
          if (!DATEIEN.some((d) => schicht(d) === s && bereich(d) === b)) blind.push(`keine Datei in ${s}/${b}`);
        }
      }
      for (const fassade of [join(SRC, "core", "index.ts"), join(SRC, "application", "index.ts")]) {
        if (![...exportHerkunft(fassade).values()].some((h) => bereich(h) === g.kenntNicht)) {
          blind.push(`${pfadname(fassade)} führt keinen Namen auf ${g.kenntNicht} zurück`);
        }
      }
      const dienstNamen = [...exportHerkunft(DIENSTE).keys()];
      if (!dienstNamen.some((n) => dienstHerkunft(n).some((h) => bereich(h) === g.kenntNicht))) {
        blind.push(`keine Funktion in dienste führt auf ${g.kenntNicht} zurück`);
      }
      const bausteine = DATEIEN.filter((d) => UI_BAUSTEINE.includes(dirname(d)));
      if (!bausteine.some((b) => nutzerBereiche(b).has(g.bereich))) blind.push(`kein Baustein wird von ${g.bereich} benutzt`);
      const ui = DATEIEN.filter((d) => schicht(d) === "adapters/ui" && bereich(d) === g.kenntNicht);
      if (!ui.some((d) => schluesselAus(d, g.kenntNicht).length > 0)) blind.push(`kein Schlüssel ${g.kenntNicht}.… gefunden`);
    }
    expect(blind).toEqual([]);
  });

  // Die Oberfläche eines Bereichs benutzt keine Texte aus dem Namensraum des anderen —
  // auch nicht, wo sie gleich lauten. Ein geteilter Schlüssel ändert sich sonst im einen
  // Bereich und mit ihm still im anderen.
  it("die Oberfläche eines Bereichs benutzt keine Schlüssel des anderen", () => {
    const verstoesse = MODULGRENZEN.flatMap((g) =>
      DATEIEN.filter((d) => schicht(d) === "adapters/ui" && bereich(d) === g.bereich).flatMap((d) =>
        schluesselAus(d, g.kenntNicht).map((k) => `${pfadname(d)} → ${k}`),
      ),
    );
    expect(verstoesse).toEqual([]);
  });

  // Ein Baustein, den ein Bereich benutzt, ist für die Dauer dieser Nutzung ein Teil von
  // ihm: was er nicht kennen darf, darf der Baustein auch nicht — weder Code noch Texte.
  // Geprüft wird, wer ihn DIREKT importiert; ein Baustein in einem Baustein erbt das nicht.
  it("ein Baustein trägt keinen Bereich in einen anderen", () => {
    const verstoesse: string[] = [];
    for (const g of MODULGRENZEN) {
      for (const b of DATEIEN.filter((d) => UI_BAUSTEINE.includes(dirname(d)))) {
        if (!nutzerBereiche(b).has(g.bereich)) continue;
        for (const k of schluesselAus(b, g.kenntNicht)) verstoesse.push(`${pfadname(b)} → ${k}`);
        for (const z of bezuege(b)) if (bereich(z) === g.kenntNicht) verstoesse.push(`${pfadname(b)} → ${pfadname(z)}`);
      }
    }
    expect(verstoesse).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Die Rangfolge, ausführbar
// ---------------------------------------------------------------------------

/** Der Bereich einer Datei im Sinn der Rangfolge — nach `ABBILDUNG`; `undefined` ohne Rang. */
function rangBereich(datei: string): string | undefined {
  const b = bereich(datei);
  if (b === undefined) return undefined;
  const name = ABBILDUNG[b] ?? b;
  return name in RANG ? name : undefined;
}

interface Bereichsbezug {
  readonly von: string;
  readonly auf: string;
  /** `quelldatei → zieldatei`, Pfade relativ zu `src/` — die Einheit der Altlast. */
  readonly eintrag: string;
}

let bezuegeZwischenBereichen: Bereichsbezug[] | undefined;

/** Jeder Bezug einer Produktivdatei auf eine Datei eines ANDEREN Bereichs mit Rang. */
function bereichsbezuege(): Bereichsbezug[] {
  if (bezuegeZwischenBereichen) return bezuegeZwischenBereichen;
  const raus = new Map<string, Bereichsbezug>();
  for (const d of DATEIEN) {
    const von = rangBereich(d);
    if (von === undefined) continue;
    for (const z of bezuege(d)) {
      const auf = rangBereich(z);
      if (auf === undefined || auf === von) continue;
      const eintrag = `${pfadname(d)} → ${pfadname(z)}`;
      raus.set(eintrag, { von, auf, eintrag });
    }
  }
  bezuegeZwischenBereichen = [...raus.values()];
  return bezuegeZwischenBereichen;
}

/** Bezüge auf einen gleich- oder höherrangigen Bereich — die, die die Rangfolge verbietet. */
function rangverstoesse(): Bereichsbezug[] {
  return bereichsbezuege().filter((b) => RANG[b.auf] >= RANG[b.von]);
}

/** Die Ordner direkt unter den Schichten mit Bereichen, als `schicht/ordner`; `neu` zählt nicht selbst, seine Ordner schon. */
function bereichsordner(): string[] {
  return [...SCHICHTEN_MIT_BEREICHEN, `adapters/ui/${NEU}`].flatMap((s) =>
    readdirSync(join(SRC, s))
      .filter((e) => statSync(join(SRC, s, e)).isDirectory())
      .map((e) => `${s}/${e}`)
      .filter((o) => o !== `adapters/ui/${NEU}`),
  );
}

describe("Rangfolge der Bereiche", () => {
  // Ein neuer Ordner ohne Rang wäre ein Bereich ohne Regel: `rangBereich` liefert für ihn
  // `undefined`, und jeder Bezug von ihm und auf ihn fiele lautlos aus der Prüfung.
  it("jeder Bereichsordner hat einen Rang oder ist ausdrücklich kein Bereich", () => {
    const unbekannt = bereichsordner().filter((o) => {
      const name = o.split("/").pop() ?? o;
      return !(name in RANG) && !(name in ABBILDUNG) && !KEIN_BEREICH.includes(name);
    });
    expect(unbekannt, "diese Ordner brauchen einen Eintrag in RANG, ABBILDUNG oder KEIN_BEREICH").toEqual([]);
    const ohneZiel = Object.entries(ABBILDUNG).filter(([, ziel]) => !(ziel in RANG));
    expect(ohneZiel, "ABBILDUNG zeigt auf einen Bereich ohne Rang").toEqual([]);
  });

  // Wie oben: eine Regel, die nichts sieht, ist grün. Drei Stellen, an denen sie blind
  // werden kann — die Zuordnung der Dateien zu Bereichen, das Sammeln der Bezüge, der
  // Vergleich der Ränge —, und jede hat hier ihren eigenen Beleg.
  it("sieht überhaupt etwas — Bereiche mit Dateien, Bezüge, erlaubte Abwärtsbezüge", () => {
    const ohneDateien = Object.keys(RANG).filter((b) => !DATEIEN.some((d) => rangBereich(d) === b));
    expect(ohneDateien, "diese Bereiche tragen keine einzige Produktivdatei").toEqual([]);
    const alle = bereichsbezuege();
    expect(alle.length, "kein einziger Bezug zwischen Bereichen gefunden").toBeGreaterThan(0);
    // Ein Bezug, der erlaubt sein MUSS und über die Fassade läuft: Rücklagen kennen Konten.
    // Fehlt er, ist die Erkennung blind — und „keine Verstösse" hiesse „nicht hingesehen".
    expect(alle.some((b) => b.von === "ruecklagen" && b.auf === "konten"), "ruecklagen → konten nicht erkannt").toBe(true);
    expect(alle.some((b) => RANG[b.auf] < RANG[b.von]), "kein erlaubter Abwärtsbezug erkannt").toBe(true);
  });

  // Die einzelnen Grenzen prüfen Texte und Bausteine, die Rangfolge den Code. Sagte eine
  // Grenze etwas, das die Rangfolge erlaubt, prüfte niemand mehr den Code dieses Paares.
  it("jede einzelne Grenze steht auch in der Rangfolge", () => {
    const fehlt = MODULGRENZEN.filter((g) => !(RANG[g.kenntNicht] >= RANG[g.bereich])).map(
      (g) => `${g.bereich} ↛ ${g.kenntNicht}`,
    );
    expect(fehlt).toEqual([]);
  });

  // Geprüft wird jeder Bezug einer Produktivdatei des Bereichs — über alle Schichten
  // hinweg: auch eine Rücklage der Anwendung, die einen Typ aus `core/budgets/` über die
  // Fassade holt, kennt Budgets.
  it("ein Bereich bezieht nichts aus einem gleich- oder höherrangigen", () => {
    const geduldet = new Set(RANG_ALTLAST.flatMap((g) => g.eintraege));
    const neu = rangverstoesse()
      .filter((v) => !geduldet.has(v.eintrag))
      .map((v) => `${v.von} (${RANG[v.von]}) → ${v.auf} (${RANG[v.auf]}): ${v.eintrag}`)
      .sort();
    expect(neu).toEqual([]);
  });

  // Die Altlast muss mit jedem Umzug kürzer werden. Ohne diese Prüfung bliebe ein
  // abgebauter Eintrag stehen, und derselbe Bezug könnte später unbemerkt zurückkommen.
  // Und jeder Eintrag steht in der Gruppe seines Paares — sonst stimmt der Satz zum Abbau
  // darüber nicht mehr.
  it("die Altlast der Rangfolge enthält nur, was wirklich noch verletzt, und jeden Eintrag einmal", () => {
    const jetzt = new Map(rangverstoesse().map((v) => [v.eintrag, v]));
    const falsch: string[] = [];
    const gesehen = new Set<string>();
    for (const g of RANG_ALTLAST) {
      for (const e of g.eintraege) {
        if (gesehen.has(e)) falsch.push(`doppelt: ${e}`);
        gesehen.add(e);
        const v = jetzt.get(e);
        if (!v) falsch.push(`verletzt nichts mehr: ${e}`);
        else if (v.von !== g.von || v.auf !== g.auf) falsch.push(`steht unter ${g.von} → ${g.auf}, ist ${v.von} → ${v.auf}: ${e}`);
      }
    }
    expect(falsch).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Die neue Oberfläche — neben der alten, bis diese geht
// ---------------------------------------------------------------------------
//
// Alles oben gilt in `ui/neu/` mit (siehe `NEU`). Dazu kommt, was nur zwischen den beiden
// gilt: die alte soll sich eines Tages löschen lassen, ohne dass die neue etwas verliert, und
// solange beide da sind, soll eine Änderung an der einen die andere nicht treffen. Geteilt
// werden deshalb allein die Bausteine in `ui/bausteine/`.

const UI = join(SRC, "adapters", "ui");
const NEUE = DATEIEN.filter((d) => d.startsWith(join(UI, NEU) + sep));
const liegtIn = (ziel: string, ...ordner: string[]) => ziel.startsWith(join(...ordner) + sep);

describe("Die neue Oberfläche", () => {
  it("sieht überhaupt etwas — Rahmen, Bausteine und ihr Bezug auf die geteilten", () => {
    expect(NEUE.map(pfadname)).toContain("adapters/ui/neu/bereiche.tsx");
    expect(NEUE.some((d) => bereich(d) === "bausteine")).toBe(true);
    expect(NEUE.flatMap((d) => importe(d)).some((i) => liegtIn(i.ziel, UI, "bausteine"))).toBe(true);
  });

  it("die alte kennt die neue nicht", () => {
    const verstoesse = DATEIEN.filter((d) => liegtIn(d, UI) && !NEUE.includes(d)).flatMap((d) =>
      importe(d).filter((i) => liegtIn(i.ziel, UI, NEU)).map((i) => `${pfadname(d)} → ${pfadname(i.ziel)}`),
    );
    expect(verstoesse).toEqual([]);
  });

  it("die neue nimmt von der alten nur Bausteine, keinen Bildschirm", () => {
    const verstoesse = NEUE.flatMap((d) =>
      importe(d)
        .filter((i) => liegtIn(i.ziel, UI) && !liegtIn(i.ziel, UI, NEU) && !liegtIn(i.ziel, UI, "bausteine"))
        .map((i) => `${pfadname(d)} → ${pfadname(i.ziel)}`),
    );
    expect(verstoesse).toEqual([]);
  });

  // Der Rahmen kennt über die Registrierung jeden Bereich und hat selbst keinen Rang: ein
  // Bereich, der ihn importierte, erreichte darüber alle anderen, und die Rangfolge sähe es
  // nicht. Was er vom Rahmen braucht, steht in `neu/bausteine/rahmenKontext.ts`.
  it("kein Bereich und kein Baustein kennt den Rahmen", () => {
    const verstoesse = NEUE.filter((d) => bereich(d) !== undefined).flatMap((d) =>
      importe(d).filter((i) => dirname(i.ziel) === join(UI, NEU)).map((i) => `${pfadname(d)} → ${pfadname(i.ziel)}`),
    );
    expect(verstoesse).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Der Server — eine eigene Shell auf der Stufe von `src-tauri/`
// ---------------------------------------------------------------------------
//
// `server/` ist die Shell ohne Fenster: sie setzt die Datenbank-Naht und lauscht. Wie
// `src-tauri/` kennt sie `src/`, und `src/` kennt sie nicht — sonst hinge die App an einem
// Prozess, den es nur auf dem Pi gibt. Die erste Hälfte gilt für ALLES unter `src/`, auch
// für Tests. Die zweite begrenzt, WAS der Server aus `src/` zieht: die Persistenz (Naht,
// `migrate`, die Repositories), die Fassaden und `dienste`, die Version und den Spielstand.
// Die Oberfläche und die Interna der Anwendung gehören nicht dazu.
//
// `importierteSchichten` oben übergeht alles ausserhalb von `src/` (`aufgeloest.startsWith(SRC)`)
// und sähe einen Import von `server/` deshalb nie — die Prüfung hier löst selbst auf.

const SERVER = resolve(SRC, "..", "server");

/** Was der Server aus `src/` beziehen darf, relativ zu `src/`, ohne Endung. */
const SERVER_DARF = [
  /^adapters\/persistence\/[^/]+$/,
  /^adapters\/dienste$/,
  // Die Änderungsmeldung eines Aufrufs (`meldungZu`): der Server legt sie dem Ergebnis bei,
  // damit das Fenster dieselbe Meldung bekommt wie die App lokal — aus derselben Tabelle.
  /^adapters\/aenderungen$/,
  // Die Leitung: Kodierung, Version und die Liste der Aufrufe. Client und Server benutzen
  // dieselben Dateien, damit es keine zweite Fassung gibt, die auseinanderläuft.
  /^adapters\/leitung\/[^/]+$/,
  /^application\/(index|ports)$/,
  /^core\/index$/,
  // Die Sicherung: der Use-Case und sein Port. Der Server setzt den Port der Naht um
  // (`server/sicherung.ts`) und führt denselben Lauf wie die App (`sicherungPflegen`).
  /^application\/sicherung$/,
  /^version$/,
  // Der Bankabruf auf dem Server (Stufe 3c): der FinTS-Adapter, die DK-Bankenliste und die
  // Probebank — und genau diese drei. NICHT `adapters/fints/index` (er liest die Produktnummer
  // aus `import.meta.env`, und der Server bekommt seine aus der Verwaltung, nie aus der
  // Umgebung) und NICHT `adapters/fints/transport` (der Tauri-Umleiter über `fetch`; auf dem
  // Server gibt es kein CORS und nichts umzuleiten). Der Adapter bekommt die Freigabe des
  // Endpunkts hereingereicht (`FintsAdapterOptionen.endpunktFreigeben`), der Server reicht
  // eine Prüfung gegen die Bankenliste hinein. Ein weiterer Bezug auf `adapters/fints/` ist
  // eine eigene Entscheidung und kommt hier mit Begründung hinzu.
  /^adapters\/fints\/(fintsAdapter|bankenliste|probebank)$/,
  // Der erfundene Spielstand für `MM_SPIELSTAND=1` — Werkzeug, aber das einzige Stück
  // aus `testwerkzeug/`, das der Server ausdrücklich braucht.
  /^testwerkzeug\/seedDaten$/,
];

function alleDateien(verzeichnis: string, ausser: readonly string[] = ["node_modules", "dist"]): string[] {
  const raus: string[] = [];
  for (const eintrag of readdirSync(verzeichnis)) {
    if (ausser.includes(eintrag)) continue;
    const voll = join(verzeichnis, eintrag);
    if (statSync(voll).isDirectory()) raus.push(...alleDateien(voll, ausser));
    else if (/\.(ts|tsx|mjs)$/.test(eintrag)) raus.push(voll);
  }
  return raus;
}

/** Alle relativen Importe einer Datei, aufgelöst zu absoluten Pfaden (ohne Endung). */
function aufgeloesteImporte(datei: string): string[] {
  const quelle = readFileSync(datei, "utf8");
  return [...quelle.matchAll(/from\s*"(\.[^"]*)"/g)].map(([, pfad]) => resolve(dirname(datei), pfad).replace(/\.(tsx?|mjs)$/, ""));
}

describe("Die Tür zu den Use-Cases", () => {
  it("die Oberfläche und der Einstieg rufen über die Tür, nie über dienste.ts", () => {
    const oberflaeche = DATEIEN.filter((d) => schicht(d) === "adapters/ui" || dirname(d) === SRC);
    expect(oberflaeche.length, "keine Oberfläche gefunden").toBeGreaterThan(20);
    const verstoesse = oberflaeche.filter((d) => importe(d).some((i) => i.ziel === DIENSTE)).map(kurz);
    expect(verstoesse).toEqual([]);
  });

  it("und benutzt die Tür tatsächlich", () => {
    const nutzer = DATEIEN.filter((d) => importe(d).some((i) => i.ziel === DIENSTZUGANG));
    expect(nutzer.length).toBeGreaterThan(20);
  });

  /**
   * `buchungsbestand` trägt jede Buchung samt Belegen, für die Werkzeuge unter `/mcp`, die
   * im Prozess des Servers laufen. Über die Leitung geht er nicht (`leitung/aufrufe.ts`);
   * lokal stünde er der Oberfläche trotzdem offen, weil die Tür jeden Export führt. Holte
   * ein Bildschirm ihn, rechnete er wieder selbst über den Bestand — genau das, was der
   * Kontoauszug seit 2026-12-07 abgelegt hat (`adapters/ui/CLAUDE.md`, „Die Oberfläche
   * zeigt nur an“).
   */
  it("keine Oberfläche holt den ganzen Buchungsbestand", () => {
    const verstoesse = ANZEIGE_TUER.filter((d) =>
      [...ohneKommentare(readFileSync(d, "utf8")).matchAll(/\bimport\s+([^;]*?)\s*from\s*"([^"]+)"/g)].some(
        ([, klausel, pfad]) => pfad.startsWith(".") && aufloesen(d, pfad) === DIENSTZUGANG && /\bbuchungsbestand\b/.test(klausel),
      ),
    ).map(kurz);
    expect(verstoesse).toEqual([]);
  });
});

/** Oberfläche und Einstieg — wer die Tür benutzt. */
const ANZEIGE_TUER = DATEIEN.filter((d) => schicht(d) === "adapters/ui" || dirname(d) === SRC);

describe("Der Server", () => {
  const serverDateien = alleDateien(SERVER);
  const srcDateien = alleDateien(SRC);

  it("sieht überhaupt etwas — der Server trägt Dateien und zieht aus src/", () => {
    expect(serverDateien.map((d) => relative(SERVER, d))).toContain("datenbank.ts");
    const bezuege = serverDateien.flatMap(aufgeloesteImporte).filter((p) => p.startsWith(SRC));
    expect(bezuege.length, "kein einziger Bezug des Servers auf src/ gefunden").toBeGreaterThan(0);
  });

  it("nichts unter src/ kennt den Server", () => {
    const verstoesse = srcDateien
      .filter((d) => aufgeloesteImporte(d).some((p) => p === SERVER || p.startsWith(SERVER + "/")))
      .map(kurz);
    expect(verstoesse).toEqual([]);
  });

  it("der Server zieht aus src/ nur Persistenz, Fassaden, Version und Spielstand", () => {
    const verstoesse = serverDateien.flatMap((d) =>
      aufgeloesteImporte(d)
        .filter((p) => p.startsWith(SRC + "/"))
        .map((p) => relative(SRC, p).split("\\").join("/"))
        .filter((p) => !SERVER_DARF.some((erlaubt) => erlaubt.test(p)))
        .map((p) => `${relative(SERVER, d)} → src/${p}`),
    );
    expect(verstoesse).toEqual([]);
  });

  it("der Server zieht weder den Einstieg des FinTS-Adapters noch seinen Transport", () => {
    // `index.ts` trägt die Produktnummer der Desktop-App (Bauzeit), `transport.ts` das Tauri-
    // Plugin und einen Umleiter über das globale `fetch`. Beides gehört nicht in den Server.
    const bezuege = serverDateien.flatMap(aufgeloesteImporte).map((p) => relative(SRC, p).split("\\").join("/"));
    expect(bezuege.filter((p) => p === "adapters/fints/index" || p === "adapters/fints/transport" || p === "adapters/fints")).toEqual([]);
  });

  it("der Server benutzt die Oberfläche nicht, auch nicht an der Fassade vorbei", () => {
    // Der Schutz vor einer Erlaubnis, die zu weit gefasst wurde.
    const ui = serverDateien.flatMap(aufgeloesteImporte).filter((p) => p.startsWith(join(SRC, "adapters", "ui")));
    expect(ui).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Die Oberfläche zeigt nur an (seit 2026-12-07; die Regel in `adapters/ui/CLAUDE.md`).
//
// Die Schichtgrenzen oben sagen, WOHER die Oberfläche importiert; diese Prüfung sagt, WAS.
// Jeder Name, den sie als Wert aus `application/` holt, ist eine Entscheidung: entweder ein
// Helfer, der einen Wert oder einen einzelnen Datensatz nimmt (unten, nach Art), oder eine
// Rechnung über Bewegungsdaten — und die steht nur noch als Altlast da
// (`RECHNUNG_ALTLAST`). Ein neuer Name ist keines von beiden, bis jemand entschieden hat.
//
// **Was die Prüfung nicht sieht:** wie ein erlaubter Helfer benutzt wird. `istGeteilt` über
// jede Buchung eines Kontoauszugs zu rufen, ist eine Rechnung über den Bestand, auch wenn
// der Helfer nur eine Buchung nimmt. Dagegen hilft, dass die Oberfläche solche Listen gar
// nicht erst bekommt — das ist die zweite Hälfte der Regel, die Grösse der Antworten.
// ---------------------------------------------------------------------------

/** Was die Oberfläche aus `application/` holen darf, nach der Art, die es erlaubt. */
const OBERFLAECHE_DARF: Readonly<Record<string, readonly string[]>> = {
  // Konstanten und Aufzählungen: was eine Maske anbietet, ein Diagramm durchläuft, eine
  // Einstellung voreinstellt.
  konstanten: [
    "ABRUF_QUELLEN",
    "AUFGABENSEITE_HOECHSTENS",
    "AUSGABENSEITE_HOECHSTENS",
    "BUCHUNGSLISTE_HOECHSTENS",
    "BUDGETSEITE_HOECHSTENS",
    "ENTWURFSSEITE_HOECHSTENS",
    "ENTWURF_VERTRAG_ID",
    "EXPERIMENTE_AUS",
    "KONTOKLASSEN",
    "KONTOTYPEN",
    "KOSTENZEILEN",
    "MERKMALSARTEN",
    "MERKMALSHERKUENFTE",
    "HERKUNFTSSEITE_HOECHSTENS",
    "KOMMT_SEITE_HOECHSTENS",
    "MONATSSEITE_HOECHSTENS",
    "REGIONEN",
    "RHYTHMUS_MONATE",
    "RUECKLAGENSEITE_HOECHSTENS",
    "STANDARD_EINSTELLUNGEN",
    "VERBINDLICHKEITSARTEN",
    "VERTRAGSSEITE_HOECHSTENS",
    "VERMOEGENSARTEN",
    "VORSCHAU_TAGE",
    "MAX_VORSCHLAG_TAGE",
    "MINDESTLAENGE",
    "ZEITSPERRE_STUFEN",
    "VERLAUFSSPANNEN",
    "VERMOEGENSSPANNEN",
  ],
  // Der Fehler mit fachlichem Schlüssel: die Oberfläche erkennt ihn und übersetzt ihn.
  fehler: ["FachlicherFehler"],
  // Einen Wert umformen: Geld, Währung, Datum, ein Wort, einen Namen gegen ein Muster.
  umformen: [
    "anbieterSchluessel",
    "geldFormatieren",
    "geldFormatierenMitSymbol",
    "herkunftVon",
    "minorZuMajor",
    "musterTrifft",
    "parseBetrag",
    "quelleKeyFuer",
    "toIso",
    "typAusName",
    "vorzeichenbehaftet",
    "waehrungNachCode",
    "waehrungssymbol",
    "wortVon",
  ],
  // Einen Datensatz befragen oder fortschreiben, den der Bildschirm zeigt — oder zwei, die
  // er nebeneinander hat. Die Belege EINER Buchung zählen dazu (`nachRang`).
  datensatz: [
    "alsDuplikat",
    "hatZiel",
    "istAktiv",
    "istAltbestand",
    "istGeteilt",
    "istLoeschbar",
    "kannVorfall",
    "kategorisieren",
    "klasseVorschlag",
    "vermoegensartVorschlag",
    "schuldartVorschlag",
    "monatsRuecklage",
    "nachRang",
    "speicherzeitraumTage",
    "verwerfen",
    "zielGesamt",
    "zielfelder",
    "zurueckholen",
    "zuruecksetzen",
  ],
  // In den Stammdaten nachschlagen oder aus ihnen anbieten. Konten und Kategorien wachsen
  // nicht mit der Zeit; warum `waehlbareKonten` hier steht, sagt `application/index.ts`.
  stammdaten: ["hauptkategorie", "waehlbareKonten"],
  // Eine Vorschau auf das, was der Nutzer gerade eingibt oder als Datei hereinreicht — der
  // Import liest seine Datei, bevor irgendetwas davon im Bestand steht.
  vorschau: [
    "erkennungsentwurf",
    "fremdkategorienInDatei",
    "kontoMatchVorschlag",
    "mitRegelaenderung",
    "offenerRest",
    "ruecklagenplan",
    "vorbelegteZuordnung",
    "waehleAdapter",
    "wertverlustVorschau",
    "zielaenderungsplan",
  ],
  // Was nur ansteht und nicht anwächst: die Vormerkungen sind, was die Bank noch nicht
  // gebucht hat, keine Geschichte.
  ansteht: ["vormerkungslast"],
  // Eine Änderungsmeldung gegen das halten, wovon ein Teil des Bildschirms abhängt
  // (`application/aenderungsmeldung.ts`): entscheidet nur, OB er neu fragt — gerechnet wird
  // dabei nichts aus dem Bestand, die Meldung kam fertig vom Ort der Daten.
  meldung: ["betrifft", "buchungslisteBetroffen"],
};

const ANWENDUNG = join(SRC, "application");

/** Ist `name` in der Datei, aus der er stammt, ein Typ? (`isolatedModules` erlaubt den Import ohne `type`.) */
function istTyp(ziel: string, name: string): boolean {
  const herkunft = exportHerkunft(ziel).get(name) ?? ziel;
  return new RegExp(`\\bexport\\s+(?:declare\\s+)?(?:type|interface)\\s+${name}\\b`).test(readFileSync(herkunft, "utf8"));
}

/** Oberfläche und Einstieg: wer die Oberfläche baut. */
const ANZEIGE = DATEIEN.filter((d) => schicht(d) === "adapters/ui" || dirname(d) === SRC);

/**
 * Was EINE Datei als WERT aus `application/` holt, und ob sie es einmal ohne Namensliste tut
 * (`import * as`) — das entzöge sich der Prüfung ganz. Der Quelltext kommt herein, damit
 * sich die Erkennung an einer erfundenen Datei zeigen lässt (unten, „sieht überhaupt etwas").
 */
function wertimporteAus(datei: string, text: string): { namen: string[]; ohneListe: boolean } {
  const namen: string[] = [];
  let ohneListe = false;
  const quelle = ohneKommentare(text);
  for (const [, klausel, pfad] of quelle.matchAll(/\bimport\s+([^;]*?)\s*from\s*"([^"]+)"/g)) {
    const ziel = pfad.startsWith(".") ? aufloesen(datei, pfad) : undefined;
    if (!ziel || !ziel.startsWith(ANWENDUNG + sep)) continue;
    if (/^type\s/.test(klausel)) continue;
    const liste = /\{([^}]*)\}/.exec(klausel);
    if (!liste) {
      ohneListe = true;
      continue;
    }
    for (const [dort] of namensliste(liste[1].split(",").filter((t) => !/^\s*type\s/.test(t)).join(","))) {
      if (!istTyp(ziel, dort)) namen.push(dort);
    }
  }
  return { namen, ohneListe };
}

/** Was Oberfläche und Einstieg als WERT aus `application/` holen: je Name die Dateien. */
function wertimporte(): { namen: Map<string, string[]>; ohneListe: string[] } {
  const namen = new Map<string, string[]>();
  const ohneListe: string[] = [];
  for (const d of ANZEIGE) {
    const aus = wertimporteAus(d, readFileSync(d, "utf8"));
    if (aus.ohneListe) ohneListe.push(pfadname(d));
    for (const n of aus.namen) namen.set(n, [...(namen.get(n) ?? []), pfadname(d)]);
  }
  return { namen, ohneListe };
}

// `Budget.art` sagt, womit ein Budget BEGONNEN hat; was in einem Monat gilt, beantwortet
// `artIm`. Ein `b.art === "monatlich"` übersetzt der Compiler ohne Murren und stimmt für jedes
// Budget, das nie gewechselt hat: der Fehler fiele erst an dem ersten auf, das es tut.
describe("Die Art eines Budgets", () => {
  // Wo der Anfang wirklich gemeint ist: die Regel selbst und die Rechnung über die Phasen.
  const ERLAUBT = ["core/budgets/budget.ts", "core/budgets/uebertrag.ts"];
  const LIEST_ART = /\b(?:b|budget|vorhanden|neu)\.art\s*[!=]==/g;

  it("Kern und Anwendung fragen `artIm`, nie das Feld", () => {
    const stellen = DATEIEN.filter((d) => ["core", "application"].includes(schicht(d))).filter((d) => /Budget\b/.test(readFileSync(d, "utf8")) && !ERLAUBT.includes(pfadname(d)));
    expect(stellen.length).toBeGreaterThan(10);
    const treffer = stellen.flatMap((d) => [...ohneKommentare(readFileSync(d, "utf8")).matchAll(LIEST_ART)].map((t) => `${pfadname(d)}: ${t[0]}`));
    expect(treffer).toEqual([]);
  });
});

describe("Die Oberfläche zeigt nur an", () => {
  const { namen, ohneListe } = wertimporte();
  const erlaubt = new Set(Object.values(OBERFLAECHE_DARF).flat());
  const altlast = new Set(RECHNUNG_ALTLAST.flatMap((g) => g.namen));

  // Seit die Altlast leer ist (2026-12-07), gibt es im Bestand keinen Namen mehr, an dem
  // sich zeigen liesse, dass eine Rechnung über Bewegungsdaten auffällt — „keine neuen
  // Namen" könnte sonst auch „nichts gefunden" heissen. Der Beleg ist deshalb eine
  // erfundene Datei der Oberfläche: sie holt eine solche Rechnung über die Fassade, über
  // einen Bereichspfad und ohne Namensliste, dazu einen Typ, der nicht mitzählt.
  it("sieht überhaupt etwas — Helfer im Bestand, eine Rechnung in einer erfundenen Datei, Typen, die nicht mitzählen", () => {
    expect(namen.size).toBeGreaterThan(30);
    expect(namen.has("geldFormatieren")).toBe(true);

    const probe = join(SRC, "adapters", "ui", "training", "Probe.tsx");
    const aus = wertimporteAus(
      probe,
      [
        `import { geldFormatieren, kategorieprofile, type Zahlungskonto } from "../../../application";`,
        `import { merkmalsbestand, type Wortzeile } from "../../../application/klassifikator/merkmalsbestand";`,
        `import type { Bewertung } from "../../../application";`,
        `import * as alles from "../../../application";`,
      ].join("\n"),
    );
    expect(aus.namen.sort()).toEqual(["geldFormatieren", "kategorieprofile", "merkmalsbestand"]);
    expect(aus.ohneListe).toBe(true);
    // Und die Prüfung darunter hielte die beiden Rechnungen an: sie sind weder erlaubt noch Altlast.
    expect(aus.namen.filter((n) => !erlaubt.has(n) && !altlast.has(n)).sort()).toEqual(["kategorieprofile", "merkmalsbestand"]);
    // Ein Typ, ohne `type` importiert, ist kein Wert.
    expect(istTyp(join(ANWENDUNG, "index.ts"), "Zahlungskonto")).toBe(true);
    expect(istTyp(join(ANWENDUNG, "index.ts"), "geldFormatieren")).toBe(false);
  });

  it("holt jeden Namen aus application/ einzeln, nie über `import * as`", () => {
    expect(ohneListe).toEqual([]);
  });

  it("holt nur Helfer, die einen Wert oder einen Datensatz nehmen — oder die Altlast", () => {
    const neu = [...namen].filter(([n]) => !erlaubt.has(n) && !altlast.has(n)).map(([n, ds]) => `${n} ← ${ds.join(", ")}`);
    expect(neu, "Ein neuer Name aus application/: ein Helfer gehört nach OBERFLAECHE_DARF, eine Rechnung über Bewegungsdaten hinter einen Use-Case").toEqual([]);
  });

  // Heute leer (`architektur.altlast.ts`); die Prüfung bleibt für den Fall, dass dort wieder
  // ein Eintrag steht.
  it("die Altlast enthält nur, was die Oberfläche noch holt", () => {
    expect([...altlast].filter((n) => !namen.has(n))).toEqual([]);
  });

  it("die Erlaubnis enthält nur, was die Oberfläche holt, und nichts steht zweimal", () => {
    expect([...erlaubt].filter((n) => !namen.has(n))).toEqual([]);
    const alle = [...Object.values(OBERFLAECHE_DARF).flat(), ...RECHNUNG_ALTLAST.flatMap((g) => g.namen)];
    expect(alle.filter((n, i) => alle.indexOf(n) !== i)).toEqual([]);
  });
});
