// Abschnitt, Liste, Zeile, Balken: woraus fast jede Seite besteht.
//
// Eine Zeile ist entweder als GANZE ein Knopf (`onKlick`) oder reine Anzeige, und sie trägt
// Knöpfe darin nur, wenn sie selbst keiner ist: ein Knopf in einem Knopf ist mit dem Finger
// nicht zu treffen und für eine Vorlesehilfe keiner. Der Typ lässt beides zugleich nicht zu.

import { Button } from "@base-ui/react/button";
import { Meter } from "@base-ui/react/meter";
import { Children, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Ein Abschnitt mit Überschrift. */
export function Block({ titel, children }: { titel?: ReactNode; children: ReactNode }) {
  return (
    <section className="n-block">
      {titel && <h2>{titel}</h2>}
      {children}
    </section>
  );
}

/** Ohne Zeilen steht ein Satz da statt einer leeren Fläche; `leer` ersetzt ihn. */
export function Liste({ children, leer }: { children?: ReactNode; leer?: ReactNode }) {
  const { t } = useTranslation();
  // `toArray` lässt null und false weg — eine Liste aus lauter `bedingung && <Zeile/>` ist leer.
  if (Children.toArray(children).length === 0) {
    return (
      <ul className="n-liste">
        <li>
          <div className="n-zeile">{leer ?? t("neu.nichtsDabei")}</div>
        </li>
      </ul>
    );
  }
  return <ul className="n-liste">{children}</ul>;
}

type Bedienung =
  | {
      readonly onKlick?: undefined;
      /** Knöpfe unter der Zeile, z. B. eine `Knopfreihe`. */
      readonly aktionen?: ReactNode;
    }
  | { readonly onKlick: () => void; readonly aktionen?: undefined };

export function Zeile({
  name,
  klein,
  wert,
  wertKlein,
  weiter,
  stark = false,
  onKlick,
  aktionen,
}: {
  name: ReactNode;
  /** Klein unter dem Namen. */
  klein?: ReactNode;
  wert?: ReactNode;
  /** Klein unter dem Wert. */
  wertKlein?: ReactNode;
  /** Statt eines Werts das Wort, das sagt, was der Klick tut („Öffnen"). */
  weiter?: ReactNode;
  /** Die Ergebniszeile einer Rechnung. */
  stark?: boolean;
} & Bedienung) {
  const innen = (
    <>
      <span className="n-zeile-name">
        {stark ? <b>{name}</b> : name}
        {klein && <small>{klein}</small>}
      </span>
      {(wert != null || wertKlein) && (
        <span className="n-zahl n-zeile-wert">
          {wert}
          {wertKlein && <small>{wertKlein}</small>}
        </span>
      )}
      {weiter && <span className="n-weiter">{weiter}</span>}
    </>
  );
  return (
    <li className={stark ? "n-stark" : undefined}>
      {onKlick ? (
        <Button type="button" className="n-zeile" onClick={onKlick}>
          {innen}
        </Button>
      ) : (
        <div className="n-zeile">{innen}</div>
      )}
      {aktionen && <div className="n-zeile-aktionen">{aktionen}</div>}
    </li>
  );
}

/**
 * Ein Balken. Steht der Wert schon als Text daneben, ist er Zeichnung und für eine
 * Vorlesehilfe nicht da; steht er allein, trägt er mit `name` seinen Namen und den Anteil.
 */
export function Balken({ anteil, ueber = false, name }: { /** 0 bis 1. */ anteil: number; ueber?: boolean; name?: string }) {
  const prozent = Math.min(100, Math.max(0, anteil * 100));
  if (!name) {
    return (
      <span className="n-balken" data-ueber={ueber || undefined} aria-hidden>
        <i style={{ width: `${prozent}%` }} />
      </span>
    );
  }
  return (
    <Meter.Root value={prozent} aria-label={name}>
      <Meter.Track className="n-balken" data-ueber={ueber || undefined}>
        <Meter.Indicator render={<i />} />
      </Meter.Track>
    </Meter.Root>
  );
}

export function BalkenZeile({
  name,
  wert,
  wertZusatz,
  anteil,
  ueber = false,
  klein,
  onKlick,
}: {
  name: ReactNode;
  wert: ReactNode;
  /** Das Wort hinter dem Wert: „offen", „drüber". */
  wertZusatz?: ReactNode;
  /** 0 bis 1; ohne Angabe steht kein Balken da (es gibt kein Ziel). */
  anteil?: number;
  /** Mehr als vorgesehen: Balken und Wert in der Warnfarbe. */
  ueber?: boolean;
  klein?: ReactNode;
  onKlick?: () => void;
}) {
  const innen = (
    <>
      <span className="n-balkenzeile-kopf">
        <b>{name}</b>
        <span className="n-zahl">
          <b>{wert}</b> {wertZusatz}
        </span>
      </span>
      {anteil !== undefined && <Balken anteil={anteil} ueber={ueber} />}
      {klein && <small>{klein}</small>}
    </>
  );
  return (
    <li data-ueber={ueber || undefined}>
      {onKlick ? (
        <Button type="button" className="n-balkenzeile" onClick={onKlick}>
          {innen}
        </Button>
      ) : (
        <div className="n-balkenzeile">{innen}</div>
      )}
    </li>
  );
}
