// Eine Strichzeichnung der neuen Oberfläche, 24 × 24, Farbe vom Text. Die Pfade kommen
// herein: das Symbol eines Bereichs steht bei seinem Eintrag (`neu/bereiche.tsx`).

import type { ReactNode } from "react";

export function Zeichen({ children }: { children: ReactNode }) {
  return (
    <svg className="n-zeichen" viewBox="0 0 24 24" aria-hidden>
      {children}
    </svg>
  );
}
