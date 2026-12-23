// Vor etwas, das sich nicht zurücknehmen lässt: was dann weg ist, und ein Knopf, der es tut.

import type { ReactNode } from "react";
import { Blatt } from "./Blatt";
import { Knopf } from "./Knopf";
import { Klage, useSchreiben } from "./Schreiben";

export function Rueckfrage({ titel, knopf, children, onTun, onFertig, onSchliessen }: { titel: string; knopf: string; children: ReactNode; onTun: () => Promise<unknown>; onFertig: () => void; onSchliessen: () => void }) {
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
