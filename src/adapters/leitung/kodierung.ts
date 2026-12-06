// Die Kodierung der Leitung: wie Argumente, Ergebnisse und Fehler eines Use-Case-Aufrufs
// als JSON über das Netz gehen — und auf der anderen Seite wieder dieselben Werte sind.
//
// **Warum nicht einfach JSON.** Die Aufrufe der Oberfläche tragen `Map`, `Set` und `Date`,
// und `undefined` ist dort eine Aussage („kein Wert"), keine Abwesenheit. `JSON.stringify`
// macht aus einer `Map` still `{}`, lässt `undefined` aus Objekten fallen und macht daraus
// in Listen `null`. Ein Ergebnis, das nach der Reise anders aussieht als davor, ist der
// Fehler, den man am wenigsten findet: es kommt etwas an, nur nicht dasselbe.
//
// **Getaggtes JSON.** Was JSON nicht kennt, steht als Objekt mit dem Schlüssel `$mm`, der
// die Art nennt. Alles andere bleibt, wie es ist. Client (Desktop-App, Handy) und Server
// benutzen dieselbe Datei — eine zweite Fassung auf der anderen Seite wäre die Stelle, an
// der beide auseinanderlaufen.
//
// **Maskierung.** Trägt ein gewöhnliches Objekt selbst einen Schlüssel `$mm`, würde der
// Empfänger es für ein Tag halten (ein Empfängername, der so heisst, wäre ein Befehl an den
// Dekoder). Es geht deshalb eingepackt (`$mm: "objekt"`) und kommt unverändert wieder heraus.
//
// **Fehler.** Ein `FachlicherFehler` trägt einen Code und Werte, und die Oberfläche
// übersetzt ihn darüber (`fehlerNachricht`: `instanceof FachlicherFehler`). Er kommt deshalb
// als `FachlicherFehler` an, nicht als Text. Jeder andere Fehler ist ein Fehler im Programm
// und verlässt den Server nur als allgemeiner Fehler: sein Text kann einen Wert aus dem
// Bestand tragen (SQLite nennt gern die Zeile), sein Stacktrace Pfade.

import { FachlicherFehler } from "../../application";

/** Der Schlüssel, an dem ein Tag erkennbar ist. */
export const TAG = "$mm";

/** Wie tief eine Kodierung verschachtelt sein darf. Schützt den Empfänger vor einer Anfrage, die ihn überrollen will. */
const MAX_TIEFE = 64;

/** Der Text, mit dem ein unbekannter Fehler die Leitung verlässt. */
export const ALLGEMEINER_FEHLER = "Interner Fehler";

export class KodierungsFehler extends Error {
  constructor(meldung: string) {
    super(meldung);
    this.name = "KodierungsFehler";
  }
}

type Json = null | boolean | number | string | Json[] | { [schluessel: string]: Json };

function tag(art: string, rest: Record<string, Json> = {}): Json {
  return { [TAG]: art, ...rest };
}

function istGewoehnlichesObjekt(wert: object): boolean {
  const proto = Object.getPrototypeOf(wert);
  return proto === Object.prototype || proto === null;
}

function kodiereWert(wert: unknown, tiefe: number): Json {
  if (tiefe > MAX_TIEFE) throw new KodierungsFehler("Zu tief verschachtelt.");
  switch (typeof wert) {
    case "undefined":
      return tag("u");
    case "boolean":
    case "string":
      return wert;
    case "number":
      // JSON kennt weder NaN noch Unendlich, und -0 verliert sein Vorzeichen.
      if (Number.isNaN(wert)) return tag("zahl", { w: "NaN" });
      if (wert === Infinity) return tag("zahl", { w: "Infinity" });
      if (wert === -Infinity) return tag("zahl", { w: "-Infinity" });
      if (Object.is(wert, -0)) return tag("zahl", { w: "-0" });
      return wert;
    case "bigint":
      return tag("gross", { w: wert.toString() });
    case "object":
      break;
    default:
      // Funktion, Symbol: gehört nicht über eine Leitung, und still weglassen hiesse, dass
      // der Aufruf auf der anderen Seite etwas anderes bekommt, als der Aufrufer meinte.
      throw new KodierungsFehler(`Nicht kodierbar: ${typeof wert}.`);
  }
  if (wert === null) return null;
  if (Array.isArray(wert)) {
    const liste: Json[] = [];
    // Index für Index, damit eine Lücke (`[ , 1]`) als `undefined` ankommt statt `null` zu werden.
    for (let i = 0; i < wert.length; i++) liste.push(kodiereWert(wert[i], tiefe + 1));
    return liste;
  }
  if (wert instanceof Map) {
    return tag("map", { e: [...wert].map(([k, v]) => [kodiereWert(k, tiefe + 1), kodiereWert(v, tiefe + 1)]) });
  }
  if (wert instanceof Set) {
    return tag("set", { e: [...wert].map((v) => kodiereWert(v, tiefe + 1)) });
  }
  if (wert instanceof Date) {
    // Ein ungültiges Datum hat keinen ISO-Text (`toISOString` wirft); es bleibt ein ungültiges.
    return tag("datum", { w: Number.isNaN(wert.getTime()) ? null : wert.toISOString() });
  }
  if (wert instanceof FachlicherFehler) {
    return tag("fachlich", { code: wert.code, werte: wert.werte === undefined ? null : kodiereWert(wert.werte, tiefe + 1) });
  }
  if (wert instanceof Error) return tag("fehler");
  if (!istGewoehnlichesObjekt(wert)) {
    throw new KodierungsFehler("Nicht kodierbar: Objekt mit eigenem Typ.");
  }
  const eintraege = Object.entries(wert).map(([k, v]): [string, Json] => [k, kodiereWert(v, tiefe + 1)]);
  const koerper = Object.fromEntries(eintraege);
  return TAG in wert ? tag("objekt", { w: koerper }) : koerper;
}

function dekodiereWert(json: unknown, tiefe: number): unknown {
  if (tiefe > MAX_TIEFE) throw new KodierungsFehler("Zu tief verschachtelt.");
  if (json === null || typeof json !== "object") return json;
  if (Array.isArray(json)) return json.map((v) => dekodiereWert(v, tiefe + 1));
  const objekt = json as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(objekt, TAG)) return dekodiereEintraege(objekt, tiefe);

  const art = objekt[TAG];
  switch (art) {
    case "u":
      return undefined;
    case "zahl": {
      const w = objekt.w;
      if (w === "NaN") return NaN;
      if (w === "Infinity") return Infinity;
      if (w === "-Infinity") return -Infinity;
      if (w === "-0") return -0;
      break;
    }
    case "gross":
      if (typeof objekt.w === "string" && /^-?\d+$/.test(objekt.w)) return BigInt(objekt.w);
      break;
    case "map": {
      const e = objekt.e;
      if (!Array.isArray(e)) break;
      const karte = new Map<unknown, unknown>();
      for (const paar of e) {
        if (!Array.isArray(paar) || paar.length !== 2) throw new KodierungsFehler("Ungültige Map.");
        karte.set(dekodiereWert(paar[0], tiefe + 1), dekodiereWert(paar[1], tiefe + 1));
      }
      return karte;
    }
    case "set": {
      const e = objekt.e;
      if (!Array.isArray(e)) break;
      return new Set(e.map((v) => dekodiereWert(v, tiefe + 1)));
    }
    case "datum": {
      if (objekt.w === null) return new Date(NaN);
      if (typeof objekt.w === "string") return new Date(objekt.w);
      break;
    }
    case "objekt": {
      const w = objekt.w;
      // Der Inhalt wird als gewöhnliches Objekt gelesen, auch wenn er selbst `$mm` trägt.
      if (w !== null && typeof w === "object" && !Array.isArray(w)) return dekodiereEintraege(w as Record<string, unknown>, tiefe);
      break;
    }
    case "fachlich": {
      if (typeof objekt.code !== "string") break;
      const werte = objekt.werte === null || objekt.werte === undefined ? undefined : dekodiereWert(objekt.werte, tiefe + 1);
      return new FachlicherFehler(objekt.code, werte as Record<string, string | number> | undefined);
    }
    case "fehler":
      return new Error(ALLGEMEINER_FEHLER);
  }
  // Ein Tag, das wir nicht kennen oder das nicht stimmt, ist ein Versionsunterschied oder
  // ein Angriff — beides soll laut sein, nicht still zu einem Objekt werden.
  throw new KodierungsFehler("Unbekannte oder ungültige Kodierung.");
}

function dekodiereEintraege(objekt: Record<string, unknown>, tiefe: number): Record<string, unknown> {
  // `fromEntries` legt Eigenschaften an, statt zu schreiben: ein Schlüssel `__proto__`
  // aus dem Netz wird so ein gewöhnlicher Schlüssel und setzt keinen Prototyp.
  return Object.fromEntries(Object.entries(objekt).map(([k, v]) => [k, dekodiereWert(v, tiefe + 1)]));
}

/** Ein Wert als JSON-Text. */
export function kodieren(wert: unknown): string {
  return JSON.stringify(kodiereWert(wert, 0));
}

/** Der Wert zu einem JSON-Text aus `kodieren`. Wirft `KodierungsFehler`, wenn der Text nicht von dort stammt. */
export function dekodieren(text: string): unknown {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new KodierungsFehler("Kein gültiges JSON.");
  }
  return dekodiereWert(json, 0);
}

/**
 * Ein Fehler, wie er die Leitung verlässt: ein `FachlicherFehler` mit Code und Werten,
 * alles andere als allgemeiner Fehler — ohne Text, ohne Stacktrace.
 */
export function fehlerKodieren(fehler: unknown): string {
  return kodieren(fehler instanceof FachlicherFehler ? fehler : new Error(ALLGEMEINER_FEHLER));
}
