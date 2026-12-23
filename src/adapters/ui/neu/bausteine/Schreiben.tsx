// Eine Handlung, die schreibt: genau einmal je Tipp, und ein Fehler steht dort, wo getippt
// wurde. Neu laden muss danach niemand anstossen, das tut die Änderungsmeldung (`frisch.ts`).

import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fehlerNachricht } from "../../bausteine/einstellungenKontext";

export interface Schreiben {
  readonly laeuft: boolean;
  readonly fehler: string | null;
  /** Führt `tun` aus, wenn nichts läuft. `true`, wenn geschrieben wurde. */
  readonly schreiben: (tun: () => Promise<unknown>) => Promise<boolean>;
}

export function useSchreiben(): Schreiben {
  const { t } = useTranslation();
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  // Der Zustand allein reicht nicht: ein zweiter Tipp im selben Augenblick sieht ihn noch nicht.
  const gesperrt = useRef(false);
  return {
    laeuft,
    fehler,
    schreiben: async (tun) => {
      if (gesperrt.current) return false;
      gesperrt.current = true;
      setLaeuft(true);
      setFehler(null);
      try {
        await tun();
        return true;
      } catch (e) {
        setFehler(fehlerNachricht(t, e));
        return false;
      } finally {
        gesperrt.current = false;
        setLaeuft(false);
      }
    },
  };
}

export function Klage({ fehler }: { fehler: string | null }) {
  return fehler ? (
    <p className="n-falsch" role="alert">
      {fehler}
    </p>
  ) : null;
}
