// Säulen je Monat, als reine Anzeige oder antippbar (`onWahl`). Bis sechs steht der Betrag über
// jeder Säule, mehr Zahlen passen nicht nebeneinander. Mehr als sechs sind deshalb immer
// antippbar: den Betrag nennt der Name der Säule, die Seite zeigt ihn darunter.
//
// Über den Säulen stehen ganze Einheiten (`useGeld().ganz`). Die genaue Zahl steht in den
// Listen; hier geht es um den Vergleich, und mit Cent überdeckten sich die Beschriftungen.

import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import type { Cent } from "../../../../application";
import { useGeld } from "../../bausteine/einstellungenKontext";

/** So viele Säulen haben am Handy Platz für ihren Betrag. */
const MIT_ZAHL = 6;

export interface Saeule {
  readonly id: string;
  /** Unter der Säule: „Dez" oder „D". */
  readonly kurz: string;
  /** Der ganze Name für die Vorlesehilfe: „Dezember". */
  readonly name: string;
  readonly cent: Cent;
  /** Steht noch bevor: nur Umriss. */
  readonly kommt?: boolean;
  /** Mehr als vorgesehen: Warnfarbe. */
  readonly ueber?: boolean;
}

export function Saeulen({
  name,
  saeulen,
  gewaehlt,
  onWahl,
}: {
  /** Was die Säulen zeigen: der Name des Diagramms. */
  name: string;
  saeulen: readonly Saeule[];
  gewaehlt?: string;
  onWahl?: (id: string) => void;
}) {
  const geld = useGeld();
  // Die Null ist immer im Bild; ein Monat im Minus wächst von ihr nach unten.
  const oben = Math.max(0, ...saeulen.map((s) => s.cent));
  const unten = Math.min(0, ...saeulen.map((s) => s.cent));
  const spanne = oben - unten || 1;
  const prozent = (cent: number) => (cent / spanne) * 100;

  const bild = (s: Saeule, mitZahl: boolean) => {
    const hoehe = prozent(Math.abs(s.cent));
    const fuss = prozent(Math.min(s.cent, 0) - unten);
    return (
      <>
        <span className="n-saeule-flaeche">
          <i
            style={{ bottom: `${fuss}%`, height: `max(2px, ${hoehe}%)` }}
            data-kommt={s.kommt || undefined}
            data-ueber={s.ueber || s.cent < 0 || undefined}
          />
          {mitZahl && (
            <span className="n-zahl n-saeule-zahl" style={{ bottom: `${fuss + hoehe}%` }}>
              {geld.ganz(s.cent)}
            </span>
          )}
        </span>
        <span aria-hidden>{s.kurz}</span>
      </>
    );
  };

  if (!onWahl) {
    return (
      <ul className="n-saeulen" aria-label={name}>
        {saeulen.map((s) => (
          <li key={s.id}>
            <span className="n-nurvorlesen">{s.name}</span>
            {bild(s, true)}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ToggleGroup
      className="n-saeulen n-saeulen--wahl"
      aria-label={name}
      value={gewaehlt ? [gewaehlt] : []}
      onValueChange={(neu) => {
        // Ein Klick auf die gewählte Säule löste sie bei Base UI; eine bleibt immer gewählt.
        if (neu[0] !== undefined) onWahl(String(neu[0]));
      }}
    >
      {saeulen.map((s) => (
        <Toggle key={s.id} value={s.id} aria-label={`${s.name}: ${geld.formatMitSymbol(s.cent)}`}>
          {bild(s, saeulen.length <= MIT_ZAHL)}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
