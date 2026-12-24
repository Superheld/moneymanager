// Was die drei Seiten der Einstellungen gleich brauchen: in welcher Betriebsart die App läuft,
// ob dieses Gerät den Server verwalten darf, und die Wahl aus wenigen Werten.

import { fensterBetrieb, serverBetrieb, verwaltungIch, vorschauBetrieb } from "../../../dienstzugang";
import { Blatt } from "../bausteine/Blatt";
import { Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";

/**
 * Die Desktop-App allein, die Desktop-App am Server, ein Browser am Server, die Vorschau. Jede
 * kann etwas anderes; was in einer nicht geht, steht dort nicht. Sie wechselt nur mit einem
 * Neuladen, deshalb genügt die Frage beim Zeichnen.
 */
export type Betriebsart = "allein" | "amServer" | "fenster" | "vorschau";

export function betriebsart(): Betriebsart {
  if (vorschauBetrieb()) return "vorschau";
  if (fensterBetrieb()) return "fenster";
  return serverBetrieb() ? "amServer" : "allein";
}

/** Ob der Server diesem Gerät die Verwaltung erlaubt. Nur fragen, wenn mit ihm gearbeitet wird. */
export const darfVerwalten = async (): Promise<boolean> => (await verwaltungIch()).rechte.includes("verwalten");

/** Eine von wenigen Möglichkeiten: antippen wählt, speichert und schliesst. */
export function Wahlblatt({
  titel,
  gewaehlt,
  optionen,
  onWahl,
  onSchliessen,
}: {
  titel: string;
  gewaehlt: string;
  optionen: readonly { readonly wert: string; readonly text: string }[];
  onWahl: (wert: string) => Promise<unknown>;
  onSchliessen: () => void;
}) {
  const { schreiben, fehler } = useSchreiben();
  return (
    <Blatt titel={titel} onSchliessen={onSchliessen}>
      <Klage fehler={fehler} />
      <Liste>
        {optionen.map((o) => (
          <Zeile
            key={o.wert}
            name={o.text}
            weiter={o.wert === gewaehlt ? "✓" : undefined}
            onKlick={async () => void ((o.wert === gewaehlt || (await schreiben(() => onWahl(o.wert)))) && onSchliessen())}
          />
        ))}
      </Liste>
    </Blatt>
  );
}
