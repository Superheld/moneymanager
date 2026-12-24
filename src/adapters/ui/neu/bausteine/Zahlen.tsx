// Der Betrag, die grosse Zahl oben auf einer Seite und die kleinen Karten darunter.

import type { ReactNode } from "react";
import type { Cent } from "../../../../application";
import { useGeld } from "../../bausteine/einstellungenKontext";

/** Cent mit Währung, in der Schreibweise des Haushalts. Ein eigenes Format gibt es nirgends. */
export function Betrag({ cent, vorzeichen = false }: { cent: Cent; vorzeichen?: boolean }) {
  return <span className="n-zahl">{useGeld().formatMitSymbol(cent, { mitVorzeichen: vorzeichen })}</span>;
}

export function GrosseZahl({ ueber, wert, unter }: { ueber?: ReactNode; wert: ReactNode; unter?: ReactNode }) {
  return (
    <div className="n-gross">
      {ueber && <span className="n-leise">{ueber}</span>}
      <b className="n-zahl">{wert}</b>
      {unter && <span className="n-leise">{unter}</span>}
    </div>
  );
}

/** Zwei Karten nebeneinander; ein weiteres Paar steht darunter. */
export function Karten({ children }: { children: ReactNode }) {
  return <div className="n-karten">{children}</div>;
}

export function Karte({ name, wert }: { name: ReactNode; wert: ReactNode }) {
  return (
    <div className="n-karte">
      <span className="n-leise">{name}</span>
      <b className="n-zahl">{wert}</b>
    </div>
  );
}
