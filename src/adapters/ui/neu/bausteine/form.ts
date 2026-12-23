// Welche Form die Oberfläche hat: die Schwellen stehen genau hier.
//
// Eine Medienabfrage kann keine CSS-Variable lesen, deshalb stünde jede Zahl sonst zweimal
// da (so bei `useSchmal` und `app.css`). Hier fragt sie nur JavaScript, schreibt das Ergebnis
// ans Wurzelelement, und `neu.css` hängt sich daran. Die Schwellen ändert man hier, die
// Anordnung im Abschnitt „Tablet und Rechner" von `neu.css`.
//
// Am Wurzelelement und nicht am Rahmen, weil Blätter und Auswahllisten per Portal am `body`
// hängen und dieselbe Form brauchen.

import { useLayoutEffect, useSyncExternalStore } from "react";

/**
 * | Form | Navigation | Seiten |
 * |---|---|---|
 * | `handy` | unten | eine |
 * | `hoch` (Tablet hochkant) | schmale Leiste links | eine |
 * | `quer` (Tablet quer) | schmale Leiste links | zwei nebeneinander |
 * | `breit` (Rechner) | links, die Namen neben den Zeichen | zwei nebeneinander |
 */
export type Form = "handy" | "hoch" | "quer" | "breit";

export const ABFRAGEN = {
  // Ein quer gehaltenes Handy ist breit genug, aber zu niedrig für die Leiste.
  tablet: "(min-width: 700px) and (min-height: 500px)",
  zweiSpalten: "(min-width: 1000px)",
  rechner: "(min-width: 1200px)",
  // Ein grosses Tablet ist quer so breit wie ein Rechner und bleibt trotzdem ein Tablet.
  finger: "(pointer: coarse)",
} as const;

const kannFragen = () => typeof window !== "undefined" && !!window.matchMedia;

function abonnieren(h: () => void): () => void {
  const alle = kannFragen() ? Object.values(ABFRAGEN).map((a) => window.matchMedia(a)) : [];
  for (const a of alle) a.addEventListener("change", h);
  return () => {
    for (const a of alle) a.removeEventListener("change", h);
  };
}

/** Ohne `matchMedia` (jsdom) gilt die Handy-Form: sie ist die Grundform dieser Oberfläche. */
export function formLesen(): Form {
  if (!kannFragen()) return "handy";
  const trifft = (a: keyof typeof ABFRAGEN) => window.matchMedia(ABFRAGEN[a]).matches;
  if (trifft("zweiSpalten")) return trifft("rechner") && !trifft("finger") ? "breit" : "quer";
  return trifft("tablet") ? "hoch" : "handy";
}

export function useForm(): Form {
  return useSyncExternalStore(abonnieren, formLesen, () => "handy");
}

/** Die Navigation steht links und trägt jeden Bereich; „Mehr" braucht es dann nicht. */
export const hatLeiste = (form: Form): boolean => form !== "handy";

/** Zwei Seiten nebeneinander, und das Angetippte steht rechts an der Stelle der Details. */
export const zweispaltig = (form: Form): boolean => form === "quer" || form === "breit";

/** Setzt die Form ans Wurzelelement, solange die neue Oberfläche da ist; die alte bleibt unberührt. */
export function useFormAmWurzelelement(form: Form): void {
  useLayoutEffect(() => {
    const d = document.documentElement.dataset;
    d.neu = form;
    if (hatLeiste(form)) d.neuLeiste = form === "breit" ? "breit" : "schmal";
    if (zweispaltig(form)) d.neuSpalten = "2";
    return () => {
      delete d.neu;
      delete d.neuLeiste;
      delete d.neuSpalten;
    };
  }, [form]);
}
