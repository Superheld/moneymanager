// Knöpfe der neuen Oberfläche: der breite Knopf, die Reihe daraus und der kleine
// quadratische mit einem Zeichen (Pfeil, Stift). Mechanik von Base UI wie in
// `ui/bausteine/Button`; ein eigener, weil hier jeder Knopf fingergross ist, auf jeder Breite.

import { Button } from "@base-ui/react/button";
import type { ReactNode } from "react";
import { useOeffner } from "./blattwechsel";

export function Knopf({
  children,
  onKlick,
  zweit = false,
  gesperrt = false,
  absenden = false,
  amOrt = false,
}: {
  children: ReactNode;
  onKlick?: () => void;
  /** Die Nebenaktion: nur Rahmen, keine Fläche. */
  zweit?: boolean;
  gesperrt?: boolean;
  /** Schickt das Formular ab, in dem er steht. */
  absenden?: boolean;
  /**
   * Tut etwas an Ort und Stelle (abhaken, mehr laden). Ohne die Angabe führt der Knopf woanders
   * hin, und ein offenes Blatt neben ihm macht dafür Platz.
   */
  amOrt?: boolean;
}) {
  const { oeffnen } = useOeffner();
  return (
    <Button
      type={absenden ? "submit" : "button"}
      className={zweit ? "n-knopf n-knopf--zweit" : "n-knopf"}
      disabled={gesperrt}
      focusableWhenDisabled
      onClick={onKlick && ((e) => (amOrt ? onKlick() : oeffnen(onKlick, e.currentTarget)))}
    >
      {children}
    </Button>
  );
}

/** Zwei oder mehr Knöpfe nebeneinander; was nicht passt, bricht um. */
export function Knopfreihe({ children }: { children: ReactNode }) {
  return <div className="n-reihe">{children}</div>;
}

export function Rundknopf({
  name,
  children,
  onKlick,
  gesperrt = false,
}: {
  /** Der Name für die Vorlesehilfe; zu sehen ist nur das Zeichen. */
  name: string;
  children: ReactNode;
  onKlick?: () => void;
  gesperrt?: boolean;
}) {
  return (
    <Button type="button" className="n-rund" aria-label={name} disabled={gesperrt} focusableWhenDisabled onClick={onKlick}>
      {children}
    </Button>
  );
}
