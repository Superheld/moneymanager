// Kategorien beim Namen nennen, wo jemand einen tippt oder aus einer flachen Liste wählt.

import type { Kategorie } from "../../core";

/** Zwei Namen meinen dieselbe Kategorie, gleich wie sie gross geschrieben sind. */
export const namensschluessel = (name: string) => name.trim().toLocaleLowerCase("de");

/** Id → Name, eindeutig: bei Gleichnamigen mit der Kategorie darüber. */
export function eindeutigeNamen(kategorien: readonly Kategorie[]): ReadonlyMap<string, string> {
  const namen = new Map(kategorien.map((k) => [k.id, k.name]));
  const wieOft = new Map<string, number>();
  for (const k of kategorien) wieOft.set(namensschluessel(k.name), (wieOft.get(namensschluessel(k.name)) ?? 0) + 1);
  return new Map(
    kategorien.map((k) => {
      const oben = k.elternId && namen.get(k.elternId);
      return [k.id, oben && wieOft.get(namensschluessel(k.name))! > 1 ? `${k.name} (${oben})` : k.name];
    }),
  );
}
