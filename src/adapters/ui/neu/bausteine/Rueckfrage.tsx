// Bevor etwas verloren geht: ein Blatt, das sagt, was, und der Knopf, der es tut.

import type { ReactNode } from "react";
import { Blatt } from "./Blatt";
import { Knopf } from "./Knopf";
import { Klage, useSchreiben } from "./Schreiben";

export function Rueckfrage({
  titel,
  knopf,
  children,
  onTun,
  onFertig,
  onSchliessen,
}: {
  titel: string;
  knopf: string;
  /** Was danach nicht mehr da ist, und was bleibt. */
  children: ReactNode;
  onTun: () => Promise<unknown>;
  onFertig: () => void;
  onSchliessen: () => void;
}) {
  const { laeuft, fehler, schreiben } = useSchreiben();
  return (
    <Blatt titel={titel} onSchliessen={onSchliessen}>
      {children}
      <Klage fehler={fehler} />
      <Knopf gesperrt={laeuft} onKlick={async () => void ((await schreiben(onTun)) && onFertig())}>
        {knopf}
      </Knopf>
    </Blatt>
  );
}
