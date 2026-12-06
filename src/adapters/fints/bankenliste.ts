// Nachschlagen in der DK-Bankenliste: BLZ oder Name → FinTS-Endpunkt.
//
// Die Liste liegt NICHT im Quelltext, sondern wird lokal aus der DK-CSV erzeugt
// (`npm run bankenliste`) und landet als `public/bankenliste.json` im Bundle.
//
// WAS DRAUSSEN BLEIBT UND WAS NICHT: die CSV der Deutschen Kreditwirtschaft ist
// gitignoriert — sie wird an registrierte Hersteller verteilt, nicht öffentlich. Die
// daraus ERZEUGTE Datei liegt dagegen im Repo, und das ist eine Entscheidung und kein
// Versehen: darin stehen Bankleitzahl, Institut, Ort und der öffentliche FinTS-Endpunkt,
// nichts Nutzerbezogenes und nichts aus der CSV, was darüber hinausginge. Die Begründung
// steht bei den Regeln dazu in `.gitignore`.
//
// Sie wird trotzdem zur LAUFZEIT geholt und nicht importiert: fehlt die Datei — im
// Klon eines Forks etwa, der sie herausnimmt —, gibt es keine Auswahl und die
// FinTS-Adresse wird von Hand eingetragen. Die App läuft weiter. Ein statischer Import
// würde stattdessen den Build abbrechen.

export interface Bankeintrag {
  readonly blz: string;
  readonly name: string;
  readonly ort: string;
  readonly url: string;
  /** FinTS-Version laut Liste, z. B. „FinTS V3.0". */
  readonly version: string;
}

let geladen: Promise<Bankeintrag[]> | null = null;

/** Lädt die Liste einmal. Fehlt sie, ist das Ergebnis leer — kein Fehler. */
export function bankenliste(): Promise<Bankeintrag[]> {
  if (!geladen) {
    geladen = fetch("/bankenliste.json")
      .then((r) => (r.ok ? r.json() : { banken: [] }))
      .then((j: { banken?: Bankeintrag[] }) => j.banken ?? [])
      .catch(() => []);
  }
  return geladen;
}

function normalisiere(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Sucht nach BLZ oder Name/Ort. Ziffern-Eingaben werden als BLZ-Präfix gelesen, alles
 * andere als Textsuche über Institut und Ort.
 *
 * Eine IBAN darf ebenfalls hinein: die BLZ steht darin an Stelle 5–12. Wer die IBAN zur
 * Hand hat, muss sie nicht erst zerlegen.
 */
export function bankenSuchen(alle: readonly Bankeintrag[], eingabe: string, max = 12): Bankeintrag[] {
  const roh = eingabe.trim();
  if (!roh) return [];

  const alsIban = roh.replace(/\s+/g, "").toUpperCase();
  if (/^DE\d{20}$/.test(alsIban)) {
    const blz = alsIban.slice(4, 12);
    return alle.filter((b) => b.blz === blz).slice(0, max);
  }

  const ziffern = roh.replace(/\s+/g, "");
  if (/^\d+$/.test(ziffern)) {
    return alle.filter((b) => b.blz.startsWith(ziffern)).slice(0, max);
  }

  const q = normalisiere(roh);
  const treffer = alle.filter((b) => normalisiere(`${b.name} ${b.ort}`).includes(q));
  // Wer vorn beginnt, ist der wahrscheinlichere Treffer — „Sparkasse" soll nicht mit
  // „Kreissparkasse …" anfangen.
  treffer.sort((a, b) => {
    const av = normalisiere(a.name).startsWith(q) ? 0 : 1;
    const bv = normalisiere(b.name).startsWith(q) ? 0 : 1;
    return av - bv || a.name.localeCompare(b.name);
  });
  return treffer.slice(0, max);
}

/**
 * Steht der Endpunkt in der Liste? Verglichen wird der Ursprung (Schema, Host, Port) — wie
 * der Transport der App (`transport.ts`) und die Capabilities (`https://<host>/*`): was die
 * DK für ein Institut nennt, ist ein Host, und unter ihm dürfen die Pfade wechseln.
 *
 * Nur `https`: ein Bankendpunkt im Klartext ist nie richtig. Eine unlesbare Adresse gilt
 * als „nicht in der Liste".
 */
export function endpunktInListe(liste: readonly Pick<Bankeintrag, "url">[], url: string): boolean {
  let ziel: URL;
  try {
    ziel = new URL(url);
  } catch {
    return false;
  }
  if (ziel.protocol !== "https:") return false;
  return liste.some((b) => {
    try {
      return new URL(b.url).origin === ziel.origin;
    } catch {
      return false;
    }
  });
}
