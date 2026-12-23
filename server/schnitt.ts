// Aufrufe, die der Server um eine Regel herum schneidet, bevor die Leitung sie ausführt.
//
// **Wozu.** Die Leitung reicht Use-Cases aus `dienste` durch, und für fast alle ist das
// genug. Bei den Bankzugängen (Stufe 3b) ist es das nicht, aus drei Gründen, die alle am
// Server liegen und nicht am Use-Case der App:
//
// 1. **Ein Geheimnis darf weder hinaus noch herein.** `Bankzugang.token` ist der Ausweis
//    eines Abrufwegs der Anwendung (Hanseatic, `abrufPort.ts`) und steht in der Tabelle.
//    `bankzugaenge` gäbe ihn jedem freigegebenen Gerät heraus, und `bankzugangSpeichern`
//    nähme einen vom Gerät an — das Gerät soll den Ausweis weder lesen noch setzen können.
//    Gelesen wird ohne ihn; geschrieben wird mit dem, der schon da ist, und ein mitgebrachter
//    wird abgewiesen. (Die PIN und die Produktnummer sind gar nicht erst Teil von
//    `Bankzugang`; sie liegen in `server_geheimnis` und haben ihren eigenen Weg,
//    `verwaltung.ts`.)
// 2. **Wer einen Zugang löscht, löscht seine PIN mit.** Auf dem Desktop ist ein
//    gelöschter Zugang weg; hier bliebe seine PIN in `server_geheimnis` liegen, zu nichts
//    mehr zuzuordnen und von keiner Oberfläche mehr erreichbar — ein Geheimnis, das niemand
//    sieht und niemand löscht. Die PIN geht ZUERST: bricht das Löschen des Zugangs danach ab,
//    fehlt eine PIN, die man neu einträgt; umgekehrt bliebe eine, die man nicht mehr findet.
//
// 3. **Wer den täglichen Abruf eines Zugangs ausschaltet, nimmt „Freigabe nötig“ mit weg**, wie
//    `zeitplan-setzen` (`zeitplanzustand.ts`): sonst stünde die Bitte da, und niemand fragte die
//    Bank je wieder.
//
// **Die Aufrufe bleiben dieselben** (Name, Argumente, Ergebnisform): für die App ändert sich
// nichts, nur dass `token` am Zugang nie über die Leitung kommt. Was hier nicht steht, ruft
// die Leitung unverändert aus `dienste`.

import * as dienste from "../src/adapters/dienste";
import { FachlicherFehler } from "../src/application/index";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { pinLoeschen } from "./bankgeheimnisse";
import { freigabeLoeschen } from "./zeitplanzustand";

/** Der Zugang, wie `dienste` ihn führt — ohne dafür an `src/application/fints` vorbeizuimportieren (`architektur.test.ts`, „Der Server“). */
type Bankzugang = Awaited<ReturnType<typeof dienste.bankzugaenge>>[number];

type Aufruf = (...argumente: unknown[]) => Promise<unknown>;

/** Der Zugang ohne seinen Ausweis. */
function ohneAusweis({ token: _token, ...rest }: Bankzugang): Omit<Bankzugang, "token"> {
  return rest;
}

function zugangVon(wert: unknown): Bankzugang {
  if (typeof wert !== "object" || wert === null || typeof (wert as { id?: unknown }).id !== "string") throw new FachlicherFehler("server.bankzugangUngueltig");
  return wert as Bankzugang;
}

/** Der geschnittene Aufruf mit diesem Namen, oder `undefined`: dann gilt der aus `dienste`. */
export function geschnitten(db: Datenbankzugang, name: string): Aufruf | undefined {
  if (name === "bankzugaenge") {
    return async () => (await dienste.bankzugaenge()).map(ohneAusweis);
  }

  if (name === "bankzugangSpeichern") {
    return async (zugang) => {
      const z = zugangVon(zugang);
      // Ein Gerät setzt keinen Ausweis. `null` und `undefined` sind „keiner“ (JSON kennt kein undefined).
      if (z.token !== undefined && z.token !== null) throw new FachlicherFehler("server.bankzugangMitAusweis");
      // Den vorhandenen behalten: die Gegenstelle kennt ihn nicht (er kommt nie hinaus) und
      // würde ihn mit dem Zurückschreiben sonst löschen.
      const vorhanden = (await dienste.bankzugaenge()).find((b) => b.id === z.id);
      return dienste.bankzugangSpeichern({ ...z, token: vorhanden?.token });
    };
  }

  if (name === "bankzugangAendern") {
    return async (id, aenderung) => {
      if (typeof id !== "string" || id === "" || typeof aenderung !== "object" || aenderung === null) throw new FachlicherFehler("server.bankzugangUngueltig");
      const a = aenderung as Parameters<typeof dienste.bankzugangAendern>[1];
      await dienste.bankzugangAendern(id, a);
      if (a.taeglicherAbruf === false) await freigabeLoeschen(db, id);
    };
  }

  if (name === "bankzugangLoeschen") {
    return async (id) => {
      if (typeof id !== "string" || id === "") throw new FachlicherFehler("server.bankzugangUngueltig");
      await pinLoeschen(db, id);
      return dienste.bankzugangLoeschen(id);
    };
  }

  return undefined;
}
