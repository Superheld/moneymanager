// Säulen je Monat, als reine Anzeige oder antippbar (`onWahl`). Bis sechs steht der Betrag über
// jeder Säule, mehr Zahlen passen nicht nebeneinander. Mehr als sechs sind deshalb immer
// antippbar: den Betrag nennt der Name der Säule, die Seite zeigt ihn darunter.
//
// Mit `teile` besteht jede Säule aus zweien, die übereinander stehen; ihre Namen stehen als Text
// darunter. Der zweite ist heller und umrandet, nicht nur anders gefärbt.
//
// Über den Säulen stehen ganze Einheiten (`useGeld().ganz`). Die genaue Zahl steht in den
// Listen; hier geht es um den Vergleich, und mit Cent überdeckten sich die Beschriftungen.

import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import type { ReactNode } from "react";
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
  /** Woraus `cent` besteht, der untere zuerst; nur zusammen mit `teile` am Diagramm. */
  readonly davon?: readonly [Cent, Cent];
  /** Steht noch bevor: nur Umriss. */
  readonly kommt?: boolean;
  /** Mehr als vorgesehen: Warnfarbe. */
  readonly ueber?: boolean;
}

interface Stueck {
  readonly teil?: 1 | 2;
  readonly von: Cent;
  readonly bis: Cent;
  readonly minus: boolean;
}

/** Was im Plus ist, wächst von der Null nach oben, was im Minus ist, nach unten; ein leerer Teil fehlt. */
function gestapelt(s: Saeule): readonly Stueck[] {
  const stueck = (cent: Cent, ab: Cent, teil?: 1 | 2): Stueck => ({ teil, von: Math.min(ab, ab + cent), bis: Math.max(ab, ab + cent), minus: cent < 0 });
  if (!s.davon) return [stueck(s.cent, 0)];
  const [erster, zweiter] = s.davon;
  const beide = [stueck(erster, 0, 1), stueck(zweiter, erster > 0 === zweiter > 0 ? erster : 0, 2)].filter((x) => x.von !== x.bis);
  return beide.length > 0 ? beide : [stueck(0, 0, 1)];
}

export function Saeulen({
  name,
  saeulen,
  teile,
  gewaehlt,
  onWahl,
}: {
  /** Was die Säulen zeigen: der Name des Diagramms. */
  name: string;
  saeulen: readonly Saeule[];
  /** Wie die beiden Teile heissen, der untere zuerst. */
  teile?: readonly [string, string];
  gewaehlt?: string;
  onWahl?: (id: string) => void;
}) {
  const geld = useGeld();
  // Die Null ist immer im Bild; ein Monat im Minus wächst von ihr nach unten.
  const stuecke = saeulen.flatMap(gestapelt);
  const oben = Math.max(0, ...stuecke.map((x) => x.bis));
  const unten = Math.min(0, ...stuecke.map((x) => x.von));
  const spanne = oben - unten || 1;
  const prozent = (cent: number) => (cent / spanne) * 100;

  const bild = (s: Saeule, mitZahl: boolean) => {
    const eigene = gestapelt(s);
    const spitze = prozent(Math.max(...eigene.map((x) => x.bis)) - unten);
    return (
      <>
        <span className="n-saeule-flaeche">
          {eigene.map((x) => (
            <i
              key={x.teil ?? 0}
              style={{ bottom: `${prozent(x.von - unten)}%`, height: `max(2px, ${prozent(x.bis - x.von)}%)` }}
              data-teil={x.teil}
              data-gestapelt={eigene.length > 1 || undefined}
              data-kommt={s.kommt || undefined}
              data-ueber={s.ueber || x.minus || undefined}
            />
          ))}
          {mitZahl && (
            <span className="n-zahl n-saeule-zahl" style={{ bottom: `${spitze}%` }}>
              {geld.ganz(s.cent)}
            </span>
          )}
        </span>
        <span aria-hidden>{s.kurz}</span>
      </>
    );
  };

  const mitLegende = (diagramm: ReactNode) =>
    teile ? (
      <div className="n-saeulen-mit">
        {diagramm}
        <p className="n-legende">
          {teile.map((x, i) => (
            <span key={x}>
              <i data-teil={i + 1} />
              {x}
            </span>
          ))}
        </p>
      </div>
    ) : (
      diagramm
    );
  // „Juni: 300,00 €", und mit zwei Teilen dahinter, wie viel davon welcher ist.
  const gesagt = (s: Saeule) =>
    [`${s.name}: ${geld.formatMitSymbol(s.cent)}`, ...(teile && s.davon ? s.davon.map((cent, i) => `${teile[i]} ${geld.formatMitSymbol(cent)}`) : [])].join(", ");

  if (!onWahl) {
    return mitLegende(
      <ul className="n-saeulen" aria-label={name}>
        {saeulen.map((s) => (
          <li key={s.id}>
            <span className="n-nurvorlesen">{s.name}</span>
            {bild(s, true)}
          </li>
        ))}
      </ul>,
    );
  }
  return mitLegende(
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
        <Toggle key={s.id} value={s.id} aria-label={gesagt(s)}>
          {bild(s, saeulen.length <= MIT_ZAHL)}
        </Toggle>
      ))}
    </ToggleGroup>,
  );
}
