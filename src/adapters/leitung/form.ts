// In welcher Form läuft die Oberfläche? Es gibt genau drei, und sie werden GEWÄHLT.
//
// - **Tauri**: das Fenster der Desktop-App, mit der Tauri-Naht und dem lokalen Bestand.
// - **Vorschau** (`npm run vorschau`): der Entwicklungsserver im Browser, mit einer Attrappe
//   der Tauri-Naht und einem erfundenen Spielstand (`testwerkzeug/browservorschau.ts`).
// - **Fenster**: ein Browser, der die Oberfläche vom Server der App bekommt (Handy) und alle
//   Fachaufrufe über die Leitung an den eigenen Ursprung schickt.
//
// **„Kein Tauri“ heisst nicht „Fenster“.** Die Vorschau läuft auch ohne Tauri, und mit dem
// Bestand eines Servers hat sie nichts zu tun: würde die Abwesenheit der Naht als Fenster
// gelesen, riefe die Vorschau stattdessen einen Server an, den es nicht gibt, und bliebe
// leer. Das Fenster kommt deshalb aus einem eigenen Build (`vite.fenster.config.ts`,
// Modus `fenster`) und aus nichts sonst.

export type Oberflaechenform = "tauri" | "vorschau" | "fenster";

/** Der Modus, den `npm run fenster:bauen` setzt. */
export const MODUS_FENSTER = "fenster";

export function oberflaechenform(umgebung: { readonly mode: string; readonly dev: boolean }, hatTauri: boolean): Oberflaechenform {
  if (umgebung.mode === MODUS_FENSTER) return "fenster";
  if (umgebung.dev && !hatTauri) return "vorschau";
  return "tauri";
}
