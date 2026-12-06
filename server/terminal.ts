// Ein Passwort einlesen, ohne dass es irgendwo steht.
//
// Mit Terminal: ohne Echo, zweimal (ein Tippfehler an einem Passwort, das man nicht sieht,
// sperrte sonst den Betreiber aus seiner eigenen Verwaltung). Ohne Terminal (eine Pipe, ein
// Skript): alles von stdin, ein abschliessender Zeilenumbruch gehört nicht dazu. Nie aus der
// Umgebung und nie aus einem Argument — beides stünde in `docker inspect` bzw. in der
// Prozessliste.

import type { Readable, Writable } from "node:stream";
import { PasswortFehler } from "./passwort";

interface Eingabe extends Readable {
  isTTY?: boolean;
  setRawMode?: (an: boolean) => unknown;
}

async function alles(eingabe: Readable): Promise<string> {
  const stuecke: Buffer[] = [];
  for await (const stueck of eingabe) stuecke.push(Buffer.from(stueck as Buffer | string));
  return Buffer.concat(stuecke).toString("utf8").replace(/\r?\n$/, "");
}

/** Eine Zeile ohne Echo. Strg+C bricht ab, Rücktaste löscht ein Zeichen. */
function zeileOhneEcho(eingabe: Eingabe, ausgabe: Writable, frage: string): Promise<string> {
  return new Promise((erfuellt, abgelehnt) => {
    let text = "";
    ausgabe.write(frage);
    eingabe.setRawMode?.(true);
    eingabe.resume();
    const fertig = () => {
      eingabe.off("data", beiDaten);
      eingabe.setRawMode?.(false);
      eingabe.pause();
      ausgabe.write("\n");
    };
    const beiDaten = (stueck: Buffer | string) => {
      for (const zeichen of String(stueck)) {
        if (zeichen === "\r" || zeichen === "\n") {
          fertig();
          return erfuellt(text);
        }
        if (zeichen === "\u0003") {
          fertig();
          return abgelehnt(new Error("Abgebrochen."));
        }
        if (zeichen === "\u007f" || zeichen === "\b") text = [...text].slice(0, -1).join("");
        else if (zeichen >= " ") text += zeichen;
      }
    };
    eingabe.on("data", beiDaten);
  });
}

export async function passwortEinlesen(eingabe: Eingabe, ausgabe: Writable): Promise<string> {
  if (!eingabe.isTTY) return alles(eingabe);
  const erst = await zeileOhneEcho(eingabe, ausgabe, "Neues Server-Passwort: ");
  const zweit = await zeileOhneEcho(eingabe, ausgabe, "Noch einmal: ");
  if (erst !== zweit) throw new PasswortFehler("Die beiden Eingaben stimmen nicht überein.");
  return erst;
}
