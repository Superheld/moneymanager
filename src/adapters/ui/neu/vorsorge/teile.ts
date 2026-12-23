// Was beide Seiten der Vorsorge gleich brauchen.

import type { Abhaengigkeit } from "../../../../application";
import { HAENGT_AM_GELD } from "../bausteine/frisch";

/** Dazu das Vermögen: das Ziel, seine Annahmen und die Werte, die dafür zählen. */
export const HAENGT_AN: Abhaengigkeit = { ...HAENGT_AM_GELD, bereiche: [...(HAENGT_AM_GELD.bereiche ?? []), "vermoegen"] };

/** „Kein Ziel" ist eine Antwort und kein Fehler; `null` allein hiesse „hat nicht geklappt". */
export interface Antwort<T> {
  readonly da: T | null;
}
export const alsAntwort = async <T>(frage: Promise<T | null>): Promise<Antwort<T>> => ({ da: await frage });
