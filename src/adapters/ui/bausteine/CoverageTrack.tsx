// CoverageTrack — der waagerechte Balken für Budgets und Rücklagen: bis zum Ziel in der
// Akzentfarbe, darüber in der Warnfarbe. Optional eine Zeile darüber mit Beschriftung und
// „ist / soll".
//
// **Mechanik von Base UI `Meter` (seit 2026-11-10).** Vorher waren es zwei `div`s: wer
// nicht hinsah, erfuhr von dem Balken nichts — für eine Vorlesehilfe gab es ihn nicht.
// Ein `meter` meldet Wert und Grenzen. `Meter` und nicht `Progress`: der Balken zeigt
// einen STAND gegen ein Ziel, keinen Fortschritt einer Aufgabe, die fertig wird.
//
// **Über dem Ziel** meldet `Meter` den Wert gekappt (ein `meter` kennt kein „mehr als
// voll"), und genau dort zählt die Überschreitung. Steht rechts ein Text („620 / 600 €"),
// wird er deshalb der Wert für die Vorlesehilfe — er sagt, um wie viel.
//
// **Was zurückkam, steht als grünes Stück HINTER der Füllung** (`zurueck`, seit
// 2026-12-04). Die Füllung bleibt der Stand netto; das grüne Stück zeigt, wie viel davon
// schon wieder da ist — beide zusammen sind, was ausgegeben wurde. Ohne es wird ein
// Balken durch eine Erstattung nur kürzer, und kürzer heisst auch „wenig ausgegeben".
// Das Stück ist Zeichnung und für eine Vorlesehilfe nicht da: ein `meter` meldet EINEN
// Wert. Der Betrag gehört deshalb als Text neben den Balken, und den schreibt der
// Aufrufer — der Baustein kennt kein Wort dafür und trägt so keinen Bereich in einen
// anderen.
//
// **Passen beide Stücke nicht in die Länge, wechselt die Skala** (seit 2026-12-04, am
// selben Tag nachgezogen). Zuerst wurde das grüne Stück am Ziel abgeschnitten — ein
// voller oder überzogener Balken zeigte es gar nicht, und gerade dort fragt man, ob
// etwas zurückkam. Jetzt ist die ganze Länge dann das AUSGEGEBENE (Stand netto plus
// Rückfluss), und beide Stücke teilen sie sich im Verhältnis. Der Balken ist in diesem
// Fall voll, und das stimmt: ausgegeben wurde mindestens der ganze Rahmen. Ob der Stand
// netto darüber liegt, sagt weiter die Farbe der Füllung. Erwogen und verworfen: das
// Stück ÜBER das Ende der Füllung legen (dann zeigte die Füllung nicht mehr netto) und
// den Balken über seine Spur hinaus verlängern (er stünde in einer Liste nicht mehr
// bündig). Die Vorlesehilfe erfährt von dem Wechsel nichts — Wert und Ziel bleiben, was
// sie waren.

import { Meter } from "@base-ui/react/meter";
import type { CSSProperties, ReactNode } from "react";
import { flussFarbe } from "./geldFarbe";

export interface CoverageTrackProps {
  /** Der aktuelle Stand (verbraucht, angespart). */
  value: number;
  /** Das Ziel, gegen das der Balken füllt (Vorgabe 100). */
  max?: number;
  /** Beschriftung links über dem Balken. */
  label?: ReactNode;
  /** Text rechts über dem Balken, etwa „520 / 600 €". */
  right?: ReactNode;
  /** Überschreitung erzwingen; sonst gilt `value > max`. */
  over?: boolean;
  /**
   * Der Name des Balkens, wenn keine sichtbare Beschriftung dasteht (`label` leer) — in
   * einer Liste, deren Zeile den Namen schon trägt. Ohne ihn hiesse der Balken nichts.
   */
  name?: string;
  /**
   * Eine Marke auf derselben Skala wie `value` — ein senkrechter Strich über dem Balken
   * (seit 2026-11-11, für das Soll einer Rücklage). Ein Balken plus Strich vergleicht Ist
   * und Soll in EINER Zeile; zwei Balken untereinander liessen den Vergleich im Kopf.
   */
  marke?: number;
  /**
   * Was zurückkam, auf derselben Skala wie `value` und positiv — ein grünes Stück direkt
   * hinter der Füllung. `value` ist dabei der Stand NETTO (die Erstattung schon
   * abgezogen): ist er null oder negativ, steht nur das grüne Stück da. Fehlt die Angabe
   * oder ist sie null, zeichnet der Balken exakt wie ohne sie.
   *
   * Reicht der Platz bis zum Ziel nicht, ist die ganze Länge das Ausgegebene (`value` +
   * `zurueck`) statt des Ziels, und beide Stücke teilen sie sich — das Stück ist so immer
   * zu sehen. Der Betrag steht trotzdem als Text beim Aufrufer: eine Vorlesehilfe sieht
   * die Zeichnung nicht.
   */
  zurueck?: number;
  style?: CSSProperties;
}

export function CoverageTrack({ value, max = 100, label, right, over, name, marke, zurueck, style }: CoverageTrackProps) {
  const sicheresMax = max > 0 ? max : 1;
  const istUeber = over ?? value > max;
  const rueckfluss = zurueck != null && zurueck > 0 ? zurueck : 0;
  // Was ausgegeben wurde: der Stand netto und was davon zurückkam.
  const ausgegeben = Math.max(0, value) + rueckfluss;
  // Passt das nicht in die Länge, misst der Balken am Ausgegebenen statt am Ziel — nur
  // mit einem Rückfluss; ohne ihn bleibt jede Rechnung, wie sie war.
  const eng = rueckfluss > 0 && ausgegeben > sicheresMax;
  const skala = eng ? ausgegeben : sicheresMax;
  // Nicht gerundet wie die Füllung: ein kleiner Rückfluss gegen einen grossen Rahmen fiele
  // sonst auf null und wäre weg, obwohl der Text daneben ihn nennt.
  const zurueckPct = (rueckfluss / skala) * 100;
  // Auf der gewechselten Skala bekommt die Füllung genau den Rest: gerundet liesse sie
  // zusammen mit dem Stück eine Lücke oder liefe darüber.
  const pct = eng ? 100 - zurueckPct : Math.max(0, Math.min(100, Math.round((value / sicheresMax) * 100)));
  const mitZurueck = rueckfluss > 0;
  const rechtsText = typeof right === "string" || typeof right === "number" ? String(right) : "";

  return (
    <Meter.Root
      value={Math.max(0, Math.min(value, sicheresMax))}
      max={sicheresMax}
      getAriaValueText={rechtsText ? () => rechtsText : undefined}
      aria-label={label ? undefined : name}
      style={style}
    >
      {(label || right) && (
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "var(--fs-sm)", fontWeight: "var(--fw-semi)", marginBottom: 6 }}>
          <Meter.Label render={<span />}>{label}</Meter.Label>
          <span className="num" style={{ color: istUeber ? "var(--warn-deep)" : "var(--ink-2)", whiteSpace: "nowrap" }}>{right}</span>
        </div>
      )}
      <div style={{ position: "relative" }}>
      <Meter.Track style={{ height: 7, borderRadius: "var(--r-pill)", background: "var(--line)", overflow: "hidden", ...(mitZurueck ? { display: "flex" } : {}) }}>
        {/* Die Breite setzen wir selbst: Base UI füllt nach dem gekappten Wert, wir nach
            dem gerundeten Anteil — und die Farbe hängt an der Überschreitung. */}
        <Meter.Indicator
          data-ueber={istUeber || undefined}
          style={{
            height: "100%",
            width: pct + "%",
            // Mit dem grünen Stück dahinter ist die Füllung rechts gerade: zwei runde
            // Enden nebeneinander läsen sich als zwei Balken statt als einer in zwei Teilen.
            borderRadius: mitZurueck ? "var(--r-pill) 0 0 var(--r-pill)" : "var(--r-pill)",
            background: istUeber ? "var(--warn)" : "var(--accent)",
            // Die Füllung gibt nach, das grüne Stück nicht: seine Mindestbreite soll auch
            // dann Platz finden, wenn beide zusammen die Spur schon füllen.
            ...(mitZurueck ? { flex: "0 1 auto" } : {}),
          }}
        />
        {mitZurueck && (
          <span
            aria-hidden="true"
            data-zurueck=""
            style={{
              flex: "0 0 auto",
              height: "100%",
              width: zurueckPct + "%",
              // Auch der kleinste Rückfluss bleibt ein sichtbares Stück.
              minWidth: 3,
              borderRadius: pct > 0 ? "0 var(--r-pill) var(--r-pill) 0" : "var(--r-pill)",
              // Dieselbe Farbe wie der Rückfluss im Verlauf (`VerlaufChart`): gerichtetes
              // Geld auf einer Fläche.
              background: flussFarbe(1),
            }}
          />
        )}
      </Meter.Track>
      {/* Ausserhalb der Spur, weil die ihre Füllung abschneidet (`overflow: hidden`);
          der Strich ragt oben und unten etwas über. */}
      {marke != null && (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            top: -3,
            bottom: -3,
            // Auf der Skala des Balkens, auch wenn sie gewechselt hat — sonst stünde der
            // Strich neben der Füllung, die er teilt.
            left: `calc(${Math.max(0, Math.min(100, (marke / skala) * 100))}% - 1px)`,
            width: 2,
            borderRadius: 1,
            background: "var(--ink)",
          }}
        />
      )}
      </div>
    </Meter.Root>
  );
}
