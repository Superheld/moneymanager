// Abschnitt, Liste, Zeile, Balken: woraus fast jede Seite besteht.
//
// Eine Zeile ist entweder als GANZE ein Knopf (`onKlick`) oder reine Anzeige, und sie trägt
// Knöpfe darin nur, wenn sie selbst keiner ist: ein Knopf in einem Knopf ist mit dem Finger
// nicht zu treffen und für eine Vorlesehilfe keiner. Der Typ lässt beides zugleich nicht zu.

import { Button } from "@base-ui/react/button";
import { Meter } from "@base-ui/react/meter";
import { Switch } from "@base-ui/react/switch";
import { Children, useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { InZeile, useOeffner } from "./blattwechsel";

/** Ein Abschnitt mit Überschrift; ohne Inhalt die Überschrift allein. */
export function Block({ titel, children }: { titel?: ReactNode; children?: ReactNode }) {
  return (
    <section className="n-block">
      {titel && <h2>{titel}</h2>}
      {children}
    </section>
  );
}

/** Ohne Zeilen steht ein Satz da statt einer leeren Fläche; `leer` ersetzt ihn. */
export function Liste({
  children,
  leer,
  dicht = false,
  geplant = false,
}: {
  children?: ReactNode;
  leer?: ReactNode;
  /** Weniger Luft in der Zeile, wo am Handy mehrere Listen in den ersten Blick sollen. */
  dicht?: boolean;
  /** Es ist noch nicht passiert: gestrichelter Rand, keine Fläche. */
  geplant?: boolean;
}) {
  const { t } = useTranslation();
  const aussehen = { className: "n-liste", "data-dicht": dicht || undefined, "data-geplant": geplant || undefined };
  // `toArray` lässt null und false weg — eine Liste aus lauter `bedingung && <Zeile/>` ist leer.
  if (Children.toArray(children).length === 0) {
    return (
      <ul {...aussehen}>
        <li>
          <div className="n-zeile">{leer ?? t("neu.nichtsDabei")}</div>
        </li>
      </ul>
    );
  }
  return <ul {...aussehen}>{children}</ul>;
}

type Bedienung =
  | {
      readonly onKlick?: undefined;
      /** Knöpfe unter der Zeile, z. B. eine `Knopfreihe`. */
      readonly aktionen?: ReactNode;
    }
  | { readonly onKlick: () => void; readonly aktionen?: undefined };

/** Ein Einzelposten unter einer Summe: Name, was dazu zu sagen ist, Betrag. */
export interface Posten {
  readonly id: string;
  readonly name: ReactNode;
  readonly zusatz?: ReactNode;
  readonly wert: ReactNode;
}

/** So weit steht eine Zeile eingerückt; tiefer als zwei Stufen bliebe am Handy kein Platz. */
const einzug = (tiefe: number) => (tiefe > 0 ? Math.min(2, tiefe) : undefined);

export function Zeile({
  name,
  klein,
  wert,
  wertKlein,
  weiter,
  stark = false,
  tiefe = 0,
  posten,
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
  /** Steht unter einer anderen: 1 und mehr rückt ein. */
  tiefe?: number;
  /** Woraus der Wert besteht, klein darunter, jeder mit seinem Betrag. */
  posten?: readonly Posten[];
} & Bedienung) {
  const { kennung, offen, oeffnen } = useOeffner();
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
    <li className={stark ? "n-stark" : undefined} data-tiefe={einzug(tiefe)} data-offen={offen || undefined}>
      {onKlick ? (
        <Button type="button" className="n-zeile" aria-current={offen || undefined} onClick={(e) => oeffnen(onKlick, e.currentTarget)}>
          {innen}
        </Button>
      ) : (
        <div className="n-zeile">{innen}</div>
      )}
      {posten && (
        <ul className="n-posten">
          {posten.map((p) => (
            <li key={p.id}>
              <span>
                {p.name}
                {p.zusatz && <> {p.zusatz}</>}
              </span>
              <span className="n-zahl">{p.wert}</span>
            </li>
          ))}
        </ul>
      )}
      {aktionen && (
        <InZeile value={kennung}>
          <div className="n-zeile-aktionen">{aktionen}</div>
        </InZeile>
      )}
    </li>
  );
}

/** Eine Zeile, die an oder aus ist: die ganze schaltet, sofort. Der Name ist der Name allein. */
export function Schalterzeile({ name, klein, an, onSchalten, gesperrt = false }: { name: string; klein?: ReactNode; an: boolean; onSchalten: (an: boolean) => void; gesperrt?: boolean }) {
  const text = useId();
  return (
    <li className="n-schalter">
      <Switch.Root
        className="n-zeile"
        checked={an}
        disabled={gesperrt}
        onCheckedChange={(neu) => onSchalten(neu)}
        aria-label={name}
        aria-describedby={klein ? text : undefined}
      >
        <span className="n-zeile-name">
          {name}
          {klein && <small id={text}>{klein}</small>}
        </span>
        <span className="n-schieber" aria-hidden>
          <Switch.Thumb />
        </span>
      </Switch.Root>
    </li>
  );
}

/**
 * Ein Balken. Steht der Wert schon als Text daneben, ist er Zeichnung und für eine
 * Vorlesehilfe nicht da; steht er allein, trägt er mit `name` seinen Namen und den Anteil.
 */
export function Balken({
  anteil,
  ueber = false,
  name,
  marke,
}: {
  /** 0 bis 1. */
  anteil: number;
  ueber?: boolean;
  name?: string;
  /** 0 bis 1: ein Strich im Balken, gegen den man ihn liest (der Schnitt). Was er heisst, steht als Text dabei. */
  marke?: number;
}) {
  const prozent = Math.min(100, Math.max(0, anteil * 100));
  if (!name) {
    return (
      <span className="n-balken" data-ueber={ueber || undefined} aria-hidden>
        <i style={{ width: `${prozent}%` }} />
        {marke !== undefined && marke > 0 && <b style={{ left: `calc(${Math.min(1, marke)} * (100% - 3px))` }} />}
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
  marke,
  ueber = false,
  klein,
  tiefe = 0,
  onKlick,
}: {
  name: ReactNode;
  wert: ReactNode;
  /** Das Wort hinter dem Wert: „offen", „drüber". */
  wertZusatz?: ReactNode;
  /** 0 bis 1; ohne Angabe steht kein Balken da (es gibt kein Ziel). */
  anteil?: number;
  /** Der Strich im Balken, siehe `Balken`. */
  marke?: number;
  /** Mehr als vorgesehen: Balken und Wert in der Warnfarbe. */
  ueber?: boolean;
  klein?: ReactNode;
  tiefe?: number;
  onKlick?: () => void;
}) {
  const { offen, oeffnen } = useOeffner();
  const innen = (
    <>
      <span className="n-balkenzeile-kopf">
        <b>{name}</b>
        <span className="n-zahl">
          <b>{wert}</b> {wertZusatz}
        </span>
      </span>
      {anteil !== undefined && <Balken anteil={anteil} ueber={ueber} marke={marke} />}
      {klein && <small>{klein}</small>}
    </>
  );
  return (
    <li data-ueber={ueber || undefined} data-tiefe={einzug(tiefe)} data-offen={offen || undefined}>
      {onKlick ? (
        <Button type="button" className="n-balkenzeile" aria-current={offen || undefined} onClick={(e) => oeffnen(onKlick, e.currentTarget)}>
          {innen}
        </Button>
      ) : (
        <div className="n-balkenzeile">{innen}</div>
      )}
    </li>
  );
}
