// VerlaufChart — je Monat ein Balken für das, was abgeflossen ist, und dahinter
// eine Linie für das, was verfügbar war. Die Linie hat zwei Formen — für ein Budget und
// für eine Rücklage, die den Verlauf seit Migration 81 mit ihm teilt (vorher das
// aufbauende Budget):
//
//   MONATLICH  eine waagerechte Grenze je Monat, als Stufe: der Rahmen ist eine Grenze,
//              und ein Balken, der über sie ragt, ist überzogen.
//   RÜCKLAGE   eine Linie durch die Monate: der Stand am MONATSENDE (`rest`) — er wächst
//              mit jeder Rate und sinkt mit jeder Ausgabe; ein Stand ist ein Verlauf.
//              Bis 2026-11-11 war es `verfuegbar` (Übertrag plus Rate), der Stand VOR den
//              Ausgaben des Monats: was im November ausging, sank erst am Dezember-Punkt.
//
// **Bis 2026-11-08 stand dort ein heller Schattenbalken**, für beide Arten gleich. Er
// sagte bei der aufbauenden nicht, dass sie sammelt (man musste die Höhen der Schatten
// im Kopf verbinden), und bei der monatlichen verdeckte er die Grenze, um die es geht,
// unter einer Fläche.
//
// Ändert sich der Rahmen von einem Monat auf den nächsten, springt die Linie. Das
// sieht ohne Erklärung aus wie ein Rechenfehler — deshalb steht am Wechselmonat eine Marke
// auf der Grundlinie, und die Zeile unter dem Chart nennt den vorherigen Betrag.
//
// Monate VOR der ersten Betragsversion tragen keinen hellen Balken und färben sich nie
// als überzogen: dort gab es keinen Rahmen, und ein Verbrauch ohne Rahmen ist keine
// Überziehung, sondern die Zeit davor. Sie stehen trotzdem da — „wie war es, bevor ich das
// Budget hatte" ist die interessanteste Frage am Verlauf.
//
// Der Verbrauch kann NEGATIV werden (ein Monat, in dem eine Erstattung die Ausgaben
// überwiegt). Solche Monate wachsen nach unten statt auf null geklemmt zu werden: ein
// leerer Balken hiesse „nichts ausgegeben", und das wäre eine andere Aussage.
//
// **Die grüne Farbe steht in der Legende** („zurück", seit 2026-12-04), sobald ein Monat
// sie trägt — vorher erklärte sie nur der Tooltip, und den findet man am Handy nicht.
// Weist ein Monat aus, was zurückkam (`zurueck` am `Fortschreibungsmonat`), nennt der
// Tooltip es auch bei positivem Verbrauch, und über dem Balken steht ein grünes Stück in
// seiner Höhe (am selben Tag nachgezogen). Der Balken selbst bleibt der Nettowert, beide
// zusammen sind, was ausgegeben wurde — dieselbe Lesart wie im `CoverageTrack`, nur
// senkrecht. Ohne das Stück sah ein Monat mit Erstattung aus wie ein sparsamer. Wer die
// Reihe liefert, ohne das Feld zu füllen (der Verlauf einer Rücklage), bekommt genau das
// Bild von vorher. Ein negativer Monat trägt kein Stück: sein Balken IST der Rückfluss.
//
// **Eine zweite Linie** (`zweiteLinie`, seit 2026-11-22) zeichnet gestrichelt einen
// Vergleich dahinter — für eine Rücklage den Wertverlust des Gegenstands. Sie darf vor dem
// ersten Monat beginnen; dann stehen dort leere Monate, nur mit ihr.
//
// **Seine Texte stehen unter `verlaufChart.*`, nicht unter `budgets.*`** (seit
// 2026-11-16, Wortlaut unverändert; bis dahin hiess er `BudgetVerlaufChart`). Ein
// Baustein, den beide Bereiche benutzen, trägt keinen davon in den anderen — sonst zeigte
// der Bereich Rücklagen Texte, die im Bereich Budgets geändert werden
// (`src/architektur.test.ts`, „Modulgrenzen").
//
// **Am Handy gelesen und bedient (seit 2026-12-05), nach dem Muster der `LiquiditaetKurve`:**
//
//   • Der Chart misst seine BREITE und zeichnet in echten Pixeln. In einer festen `viewBox`
//     von 1000 Einheiten schrumpfte die Schrift bei 390 px auf ein Drittel.
//   • Die Werte eines Monats standen nur im `<title>` — mit der Maus, am Handy nirgends.
//     Jetzt wählt Antippen (oder Ziehen, oder Pfeiltaste) einen Monat, und seine Werte
//     stehen als Zeile UNTER dem Chart: keine Blase, die den Balken verdeckt, kein Finger,
//     der daraufbleiben muss, und `aria-live` für eine Vorlesehilfe. Der `<title>` bleibt
//     für die Maus.
//   • Die Auswahl ist EINE. Gibt der Aufrufer `aktivIndex` vor, gehört sie ihm (er zeigt
//     darunter die Buchungen dieses Monats) und jede Wahl geht über `onMonatClick`; sonst
//     hält der Chart sie selbst. So können beide sich nicht widersprechen.
//   • Gezogen wird nur mit gedrücktem Finger oder gedrückter Maustaste. Die Maus über
//     einem Monat ändert nichts: bei einem Aufrufer, der darunter Buchungen lädt, wäre
//     jedes Vorbeifahren eine Wahl.
//   • `touchAction: pan-y`: waagerechtes Ziehen gehört dem Chart, senkrechtes weiter der Seite.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Fortschreibungsmonat } from "../../../application";
import { useGeld } from "./einstellungenKontext";
import { flussFarbe, warnFlaeche } from "./geldFarbe";
import { useSchmal } from "./useSchmal";

/** Ohne Messung (jsdom, erster Render): eine Breite, mit der alles gezeichnet werden kann. */
export const VORGABE_BREITE = 640;

/**
 * Die Breite des Behälters, laufend nachgeführt. Dieselbe Hilfe steht in
 * `analyse/LiquiditaetKurve.tsx`; erst ein dritter Chart, der misst, lohnt einen
 * gemeinsamen Ort.
 */
function useBreite() {
  const ref = useRef<HTMLDivElement>(null);
  const [breite, setBreite] = useState(VORGABE_BREITE);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.clientWidth > 0) setBreite(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const beobachter = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (w > 0) setBreite(w);
    });
    beobachter.observe(el);
    return () => beobachter.disconnect();
  }, []);
  return { ref, breite };
}

/**
 * Eine zweite Linie, gestrichelt, Monat für Monat (seit 2026-11-22, zuerst für den
 * Wertverlust neben einer Rücklage). Sie darf FRÜHER beginnen als die Monate: dann stehen
 * davor leere Monate ohne Balken und ohne Stand, nur mit ihr — der Gegenstand hat seit dem
 * Kauf verloren, auch bevor die Rücklage begann. Den Namen für die Legende gibt der
 * Aufrufer mit; der Baustein trägt so keinen Bereich in einen anderen.
 */
export interface ZweiteLinie {
  readonly name: string;
  readonly punkte: readonly { readonly monat: string; readonly betrag: number }[];
}

interface Props {
  monate: readonly Fortschreibungsmonat[];
  /** Entscheidet die Form der Linie hinter den Balken — Grenze oder Stand. */
  art: "monatlich" | "ruecklage";
  /** Höhe in Pixeln; ohne Angabe 220, schmal 190. */
  height?: number;
  /** Ein Monat wurde gewählt (Index in `monate`) — durch Antippen, Ziehen oder Pfeiltaste. */
  onMonatClick?: (index: number) => void;
  /**
   * Der gewählte Monat (Index in `monate`, nicht in den leeren Monaten davor). Wer ihn
   * vorgibt, besitzt die Auswahl; ohne die Angabe hält der Chart sie selbst.
   */
  aktivIndex?: number | null;
  zweiteLinie?: ZweiteLinie;
}

export function VerlaufChart({ monate, art, height: hoeheVorgabe, onMonatClick, aktivIndex, zweiteLinie }: Props) {
  const { t } = useTranslation();
  const geld = useGeld();
  const schmal = useSchmal();
  const { ref, breite: width } = useBreite();
  const [eigene, setEigene] = useState<number | null>(null);
  const height = hoeheVorgabe ?? (schmal ? 190 : 220);
  const padR = 12;
  const padT = 14;
  const padB = 26;
  // Die leeren Monate vor dem ersten der Reihe, in denen nur die zweite Linie steht.
  const erster = monate[0]?.monat;
  const vorlauf = (zweiteLinie?.punkte ?? []).map((p) => p.monat).filter((m) => !erster || m < erster);
  const versatz = vorlauf.length;
  const n = versatz + monate.length;
  const zweite = new Map((zweiteLinie?.punkte ?? []).map((p) => [p.monat, p.betrag]));

  const innerH = height - padT - padB;

  // Skala über beide Reihen. Ein überzogener Monat ragt über seinen hellen Balken hinaus —
  // das soll er, sonst sähe „Rahmen genau ausgeschöpft" aus wie „Rahmen gerissen".
  /** Was über dem Nettobalken eines Monats steht: der Rückfluss, nur bei Verbrauch ab null. */
  const gestapelt = (m: Fortschreibungsmonat) => (m.verbraucht >= 0 ? Math.max(0, m.zurueck ?? 0) : 0);
  // Das grüne Stück gehört mit in die Höhe, sonst ragte es oben aus dem Bild.
  const oben = Math.max(1, ...monate.map((m) => Math.max(m.verfuegbar, m.verbraucht + gestapelt(m))), ...zweite.values());
  /** Wo die Linie im Monat steht: beim Monatlichen die Grenze, beim Aufbauenden der Stand nach dem Monat. */
  const linienwert = (m: Fortschreibungsmonat) => Math.max(0, art === "ruecklage" ? m.rest : m.verfuegbar);
  const unten = Math.min(0, ...monate.map((m) => m.verbraucht));
  const spanne = oben - unten;
  const y = (v: number) => padT + ((oben - v) / spanne) * innerH;
  const nulllinie = y(0);

  const gitter = [oben, oben / 2, 0, unten].filter((v, i, a) => a.indexOf(v) === i);
  const fmtAchse = (v: number) => geld.format(Math.round(v));
  // So breit wie die längste Beschriftung: eine feste Breite schnitte grosse Beträge ab
  // und liesse kleinen zu viel Platz — bei 390 px zählt jeder Streifen.
  const padL = Math.ceil(Math.max(...gitter.map((v) => fmtAchse(v).length)) * 7) + 12;
  const innerW = Math.max(1, width - padL - padR);

  const slot = n > 0 ? innerW / n : innerW;
  const verbrauchBreite = Math.min(18, slot * 0.36);
  /** Die Mitte des Slots eines Monats der Reihe (`i` in `monate`), hinter den leeren davor. */
  const links = (i: number) => padL + slot * (i + versatz);
  const mitte = (i: number) => links(i) + slot / 2;

  /**
   * Die Linie hinter den Balken. Monate ohne Rahmen (vor der ersten Betragsversion)
   * unterbrechen sie: dort gab es nichts, und eine durchgezogene Linie behauptete eine
   * Grenze oder einen Stand, den es nicht gab.
   */
  const linie = (() => {
    let d = "";
    let offen = false;
    monate.forEach((m, i) => {
      if (m.ohnePlan) {
        offen = false;
        return;
      }
      const yv = y(linienwert(m));
      if (art === "monatlich") {
        // Stufe: über die volle Breite des Monats, senkrecht verbunden zum nächsten.
        const x0 = links(i);
        d += offen ? ` L${x0},${yv} L${x0 + slot},${yv}` : ` M${x0},${yv} L${x0 + slot},${yv}`;
      } else {
        d += offen ? ` L${mitte(i)},${yv}` : ` M${mitte(i)},${yv}`;
      }
      offen = true;
    });
    return d.trim();
  })();

  /** Nur jedes k-te Monatslabel: „2026-01" braucht rund 56 Pixel, sonst überlappen sie. */
  const jedes = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 56))));

  const auswahl = aktivIndex !== undefined ? aktivIndex : eigene;
  const gewaehlt = auswahl != null ? monate[auswahl] : undefined;
  const waehle = (i: number) => {
    setEigene(i);
    onMonatClick?.(i);
  };

  /** Der Monat unter dem Finger, oder nichts (die leeren Monate davor sind keine Wahl). */
  const monatAus = (e: PointerEvent<SVGSVGElement>): number | null => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width === 0) return null;
    const px = ((e.clientX - r.left) / r.width) * width;
    const i = Math.floor((px - padL) / slot) - versatz;
    return i < 0 || i >= monate.length ? null : i;
  };
  const taste = (e: KeyboardEvent<SVGSVGElement>) => {
    if (monate.length === 0) return;
    const jetzt = auswahl ?? -1;
    const neu =
      e.key === "ArrowRight" ? Math.min(monate.length - 1, jetzt + 1)
      : e.key === "ArrowLeft" ? Math.max(0, jetzt < 0 ? 0 : jetzt - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? monate.length - 1
      : null;
    if (neu == null) return;
    e.preventDefault();
    waehle(neu);
  };

  /** Die Angaben eines Monats — im `<title>` für die Maus und in der Zeile darunter. */
  const monatstext = (m: Fortschreibungsmonat) =>
    m.ohnePlan
      ? t(m.verbraucht < 0 ? "verlaufChart.ohnePlanKurzZurueck" : "verlaufChart.ohnePlanKurz", { verbraucht: geld.formatMitSymbol(Math.abs(m.verbraucht)) })
      : t(m.verbraucht < 0 ? "verlaufChart.tooltipZurueck" : (m.zurueck ?? 0) > 0 ? "verlaufChart.tooltipDavonZurueck" : "verlaufChart.tooltip", {
          verfuegbar: geld.formatMitSymbol(m.verfuegbar),
          verbraucht: geld.formatMitSymbol(Math.abs(m.verbraucht)),
          // Bei negativem Verbrauch sagt „zurück" schon alles: der Betrag dort
          // IST der Überschuss der Erstattungen. „davon zurück" gibt es nur
          // neben einem positiven Verbrauch.
          zurueck: geld.formatMitSymbol(m.zurueck ?? 0),
          rest: geld.formatMitSymbol(m.rest),
        });

  /** Die zweite Linie durch die Mitten ihrer Monate — vor der Reihe in den leeren Slots. */
  const zweiterPfad = (() => {
    if (zweite.size === 0) return "";
    const slotVon = new Map<string, number>();
    vorlauf.forEach((m, k) => slotVon.set(m, k));
    monate.forEach((m, i) => slotVon.set(m.monat, i + versatz));
    let d = "";
    for (const [monat, betrag] of zweite) {
      const k = slotVon.get(monat);
      if (k == null) continue;
      d += `${d ? " L" : "M"}${padL + slot * k + slot / 2},${y(Math.max(0, betrag))}`;
    }
    return d;
  })();

  return (
    <div ref={ref}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        // Die Schrift im Bild ist die der Oberfläche: in Pixeln gezeichnet, nicht skaliert.
        style={{ display: "block", maxWidth: "100%", fontSize: "var(--fs-xs)", touchAction: "pan-y", cursor: "pointer", outlineOffset: 2 }}
        tabIndex={0}
        role="group"
        aria-label={t("verlaufChart.name")}
        // Antippen wählt einen Monat, es holt nicht den Fokus: sonst stünde nach jedem
        // Tippen der Fokusrahmen um den Chart. Mit der Tastatur kommt man per Tab hinein.
        onPointerDown={(e) => {
          e.preventDefault();
          const i = monatAus(e);
          if (i != null) waehle(i);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 0) return;
          const i = monatAus(e);
          if (i != null && i !== auswahl) waehle(i);
        }}
        onKeyDown={taste}
      >
        {gewaehlt && auswahl != null && (
          <rect x={links(auswahl)} y={padT} width={slot} height={innerH} fill="var(--accent)" opacity="0.1" pointerEvents="none" />
        )}
        {gitter.map((v, i) => (
          <g key={i}>
            <line x1={padL} y1={y(v)} x2={width - padR} y2={y(v)} stroke={v === 0 ? "var(--ink-3)" : "var(--line)"} strokeWidth={v === 0 ? 1.2 : 1} />
            <text x={padL - 8} y={y(v) + 4} textAnchor="end" fill="var(--ink-3)" fontFamily="var(--font-ui)">{fmtAchse(v)}</text>
          </g>
        ))}
        {/* Die zweite Linie ganz hinten, gestrichelt und gedämpft: sie ist ein Vergleich,
            nicht die Aussage. Der Stand davor bleibt, wonach man zuerst sieht. */}
        {zweiterPfad && (
          <path d={zweiterPfad} fill="none" stroke="var(--ink-3)" strokeWidth="1.6" strokeDasharray="5 4"
            strokeLinejoin="round" strokeLinecap="round" data-zweite-linie="" />
        )}
        {vorlauf.map((monat, k) =>
          k % jedes === 0 ? (
            <text key={`v${monat}`} x={padL + slot * k + slot / 2} y={height - 8} textAnchor="middle" fill="var(--ink-3)" fontFamily="var(--font-ui)">{monat}</text>
          ) : null,
        )}
        {/* Die Linie liegt HINTER den Balken: sie ist der Massstab, die Balken die
            Aussage. Die Farbe ist der Akzent, nicht die Tinte der Balken — sonst läse man
            beide als eine Grösse. */}
        {linie && (
          <path d={linie} fill="none" stroke="var(--accent-deep)" strokeWidth="2"
            strokeLinejoin="round" strokeLinecap="round" opacity={art === "monatlich" ? 0.7 : 0.9} />
        )}
        {art === "ruecklage" &&
          monate.map((m, i) =>
            m.ohnePlan ? null : (
              <circle key={`p${m.monat}`} cx={mitte(i)} cy={y(linienwert(m))} r="4"
                fill="var(--accent-deep)" stroke="var(--surface)" strokeWidth="2" />
            ),
          )}
        {monate.map((m, i) => {
          const cx = mitte(i);
          const ueberzogen = !m.ohnePlan && m.verbraucht > m.verfuegbar;
          const oberkante = y(Math.max(0, m.verbraucht));
          const verbrauchH = Math.abs(nulllinie - oberkante);
          const stueck = gestapelt(m);
          const stueckOben = y(Math.max(0, m.verbraucht) + stueck);
          // Ein Pixel Fuge wie im Kostenstapel der Analyse: ohne sie läse sich der Stapel
          // als ein Block. Bei Verbrauch null steht das Stück allein auf der Grundlinie
          // und braucht keine.
          const fuge = m.verbraucht > 0 ? 1 : 0;
          return (
            <g key={m.monat}>
              {/* Ein negativer Verbrauch ist ein RÜCKFLUSS. „verbraucht" vor einem
                  Minusbetrag liest sich trotzdem als ausgegeben — das Wort gewinnt gegen
                  das Vorzeichen. Also das Wort wechseln und den Betrag ohne zeigen. */}
              <title>{`${m.monat} · ${monatstext(m)}`}</title>
              <rect
                x={cx - verbrauchBreite / 2}
                y={m.verbraucht >= 0 ? oberkante : nulllinie}
                width={verbrauchBreite}
                height={verbrauchH}
                rx="2"
                /* Eine Fläche nimmt den Flächenton, nicht den Textton (Regel 3 in
                   `bausteine/geldFarbe`). Der Verbrauch selbst ist eine HÖHE ohne
                   Richtung und bleibt neutral; amber kommt von der Schwelle, grün vom
                   Rückfluss — der ist gerichtet. */
                fill={ueberzogen ? warnFlaeche(true) : m.verbraucht < 0 ? flussFarbe(1) : "var(--ink)"}
                opacity={ueberzogen ? 0.9 : m.ohnePlan ? 0.3 : 0.78}
              />
              {/* Was zurückkam, über dem Nettobalken. Die Überziehung färbt nur den
                  Balken darunter: sie misst netto gegen den Rahmen, und das Stück ist
                  gerade das, was NICHT gegen ihn zählt. */}
              {stueck > 0 && (
                <rect
                  data-zurueck=""
                  x={cx - verbrauchBreite / 2}
                  y={stueckOben}
                  width={verbrauchBreite}
                  height={Math.max(0, oberkante - stueckOben - fuge)}
                  rx="2"
                  fill={flussFarbe(1)}
                  opacity={m.ohnePlan ? 0.3 : 0.78}
                />
              )}
              {/* Die Marke sitzt an der LINKEN Kante des Slots: die Änderung gilt AB
                  diesem Monat, sie gehört also zwischen ihn und seinen Vorgänger. */}
              {m.zufuehrungVorher != null && (
                <g>
                  <line x1={links(i)} y1={padT} x2={links(i)} y2={nulllinie + 5}
                    stroke="var(--accent-deep)" strokeWidth="1.2" strokeDasharray="3 3" />
                  <circle cx={links(i)} cy={nulllinie} r="3" fill="var(--accent-deep)" />
                </g>
              )}
              {(i + versatz) % jedes === 0 && (
                <text x={cx} y={height - 8} textAnchor="middle" fill="var(--ink-3)" fontFamily="var(--font-ui)">{m.monat}</text>
              )}
            </g>
          );
        })}
      </svg>
      <div style={{ display: "flex", gap: "var(--sp-5)", marginTop: "var(--sp-2)", fontSize: "var(--fs-sm)", color: "var(--ink-2)", flexWrap: "wrap" }}>
        <span><span style={{ display: "inline-block", width: 14, height: 2, borderRadius: 1, background: "var(--accent-deep)", verticalAlign: "middle", marginRight: 6 }} />{t(art === "monatlich" ? "verlaufChart.legendeRahmen" : "verlaufChart.legendeStand")}</span>
        <span><span style={{ display: "inline-block", width: 11, height: 11, borderRadius: 3, background: "var(--ink)", opacity: 0.78, verticalAlign: "middle", marginRight: 6 }} />{t("verlaufChart.legendeVerbraucht")}</span>
        <span><span style={{ display: "inline-block", width: 11, height: 11, borderRadius: 3, background: warnFlaeche(true), verticalAlign: "middle", marginRight: 6 }} />{t("verlaufChart.legendeUeberzogen")}</span>
        {/* Nur wenn ein Balken grün IST oder ein grünes Stück trägt: ein Legendeneintrag
            für eine Farbe, die im Bild nicht vorkommt, schickte jemanden auf die Suche. */}
        {monate.some((m) => m.verbraucht < 0 || gestapelt(m) > 0) && (
          <span data-legende-zurueck=""><span style={{ display: "inline-block", width: 11, height: 11, borderRadius: 3, background: flussFarbe(1), opacity: 0.78, verticalAlign: "middle", marginRight: 6 }} />{t("verlaufChart.legendeZurueck")}</span>
        )}
        {monate.some((m) => m.ohnePlan) && (
          <span><span style={{ display: "inline-block", width: 11, height: 11, borderRadius: 3, background: "var(--ink)", opacity: 0.3, verticalAlign: "middle", marginRight: 6 }} />{t("verlaufChart.legendeOhnePlan")}</span>
        )}
        {monate.some((m) => m.zufuehrungVorher != null) && (
          <span><span style={{ display: "inline-block", width: 2, height: 11, background: "var(--accent-deep)", verticalAlign: "middle", marginRight: 8, marginLeft: 4 }} />{t("verlaufChart.legendeAenderung")}</span>
        )}
        {zweiterPfad && zweiteLinie && (
          <span><span style={{ display: "inline-block", width: 14, borderTop: "2px dashed var(--ink-3)", verticalAlign: "middle", marginRight: 6 }} />{zweiteLinie.name}</span>
        )}
      </div>
      {/* Was zum gewählten Monat gehört. `aria-live`, damit die Pfeiltasten auch ohne Blick
          etwas sagen; die Fläche steht immer da, damit nichts springt. */}
      <div aria-live="polite" style={{ marginTop: "var(--sp-3)", minHeight: 44 }}>
        {!gewaehlt ? (
          <p className="hinweis" style={{ margin: 0 }}>{t("verlaufChart.waehlen")}</p>
        ) : (
          <div data-testid="verlauf-monat" style={{ display: "flex", flexWrap: "wrap", gap: "var(--sp-1) var(--sp-4)", fontSize: "var(--fs-ui)" }}>
            <strong>{gewaehlt.monat}</strong>
            <span>{monatstext(gewaehlt)}</span>
            {zweiteLinie && zweite.has(gewaehlt.monat) && (
              <span>{zweiteLinie.name} <span className="num">{geld.formatMitSymbol(zweite.get(gewaehlt.monat)!)}</span></span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
