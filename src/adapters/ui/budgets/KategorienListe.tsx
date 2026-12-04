// Die Liste des Bereichs Budgets: ALLE Ausgabenkategorien, und an jeder steht, welches
// Budget sie trägt — oder dass keines gilt.
//
// Bis 2026-11-29 waren die Budgets die Zeilen. Was ein Dach nicht trägt, stand als
// Halbsatz daran, und wofür gar nichts gilt, stand nirgends. Umgedreht ist beides
// abzulesen, ohne dass jemand rechnen muss.
//
// Es ist eine BUDGETübersicht, keine Kategorienübersicht (seit 2026-12-01): die Zahl an
// einer Zeile ist, was gegen ein Budget zählt oder zählen würde. Vertragszahlungen und
// was eine Rücklage trägt, kommen weder als Betrag noch als Angabe vor — vorher stand
// „davon Vertrag" unter der Summe und die Rücklage als Träger in der Zeile.
//
// Sie rechnet nichts: Budget, Beträge und Baumordnung kommen fertig aus
// `kategoriezeilen` (Anwendungsschicht). Hier entsteht nur die SCHIENE am linken Rand —
// der Strich, der zeigt, wie weit ein Budget reicht — und die ist reine Zeichnung: sie
// folgt aus der Reihenfolge der sichtbaren Zeilen.
//
// Die Schiene ist das EINE Zeichen dafür, was zusammengehört. Bis 2026-12-01 hob
// zusätzlich der Zeiger die Zeilen eines Budgets hervor und dämpfte die übrigen; beim
// langsamen Überfahren wechselte das von Zeile zu Zeile und las sich als Flackern.

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Budgetstand, Kategoriezeile, Uebertragstand } from "../../../application";
import { Button, Pill } from "../bausteine";
import { CoverageTrack } from "../bausteine";
import { IconButton, IconLeiste } from "../bausteine/IconButton";
import { Umschalter } from "../bausteine/Umschalter";
import { useGeld } from "../bausteine/einstellungenKontext";

type Filter = "alle" | "budget" | "uebertrag" | "niemand";

/**
 * Was an einer Zeile hängt und sich öffnen, ändern und löschen lässt: ein monatliches
 * Budget oder eines mit Übertrag. Beide sind für den Nutzer Budgets und teilen Zeile,
 * Balken und Knöpfe; verschieden ist, wie ihr Stand rechnet (`Uebertragstand`).
 */
export type Listenbudget =
  | { readonly art: "monatlich"; readonly stand: Budgetstand }
  | { readonly art: "uebertrag"; readonly stand: Uebertragstand };

/** Ein Schlüssel je Budget über beide Sorten — für „welcher Verlauf ist offen". */
export function listenbudgetId(b: Listenbudget): string {
  return b.art === "monatlich" ? `b:${b.stand.budget.id}` : `u:${b.stand.budget.id}`;
}

/** Ein Stück Schiene in einer Zeile: in welcher Spalte (Tiefe des Budgets) und welche Form. */
interface Schienenstueck {
  readonly spalte: number;
  /** `kopf`: von der Mitte abwärts · `mit`: durch · `ende`: bis zur Mitte · `fremd`: blass durch eine Zeile, die dieses Budget nicht trägt. */
  readonly form: "kopf" | "mit" | "ende" | "fremd";
}

/** Woran zwei Zeilen als „dasselbe Budget" erkannt werden — für die Schiene. */
function traegerSchluessel(z: Kategoriezeile): string | null {
  if (z.traeger.art === "budget") return `b:${z.traeger.budgetId}`;
  if (z.traeger.art === "uebertrag") return `u:${z.traeger.budgetId}`;
  return null;
}

/**
 * Die Schiene je Zeile. Ein Budget beginnt an seiner Kategorie und reicht bis zur
 * letzten Zeile darunter, die es trägt; eine Zeile dazwischen, die es nicht trägt,
 * bekommt den Strich blass — dort ist die Lücke, um die es geht.
 */
function schienen(zeilen: readonly Kategoriezeile[]): Schienenstueck[][] {
  const raus: Schienenstueck[][] = zeilen.map(() => []);
  zeilen.forEach((kopf, i) => {
    if ((kopf.traeger.art !== "budget" && kopf.traeger.art !== "uebertrag") || !kopf.traeger.eigen) return;
    const id = traegerSchluessel(kopf);
    let letzte = -1;
    let ende = i + 1;
    for (; ende < zeilen.length && zeilen[ende]!.tiefe > kopf.tiefe; ende++) {
      if (traegerSchluessel(zeilen[ende]!) === id) letzte = ende;
    }
    if (letzte < 0) return;
    raus[i]!.push({ spalte: kopf.tiefe, form: "kopf" });
    for (let k = i + 1; k <= letzte; k++) {
      const traegt = traegerSchluessel(zeilen[k]!) === id;
      raus[k]!.push({ spalte: kopf.tiefe, form: !traegt ? "fremd" : k === letzte ? "ende" : "mit" });
    }
  });
  return raus;
}

/** Zeilen, die zum Filter passen — und was über ihnen liegt, damit keine in der Luft hängt. */
function gefiltert(zeilen: readonly Kategoriezeile[], filter: Filter): Kategoriezeile[] {
  if (filter === "alle") return [...zeilen];
  const bleibt = zeilen.map((z) => z.traeger.art === filter);
  // Von unten nach oben: eine passende Zeile hält alle über ihr.
  for (let i = zeilen.length - 1; i >= 0; i--) {
    if (!bleibt[i]) continue;
    let tiefe = zeilen[i]!.tiefe;
    for (let j = i - 1; j >= 0 && tiefe > 0; j--) {
      if (zeilen[j]!.tiefe < tiefe) {
        bleibt[j] = true;
        tiefe = zeilen[j]!.tiefe;
      }
    }
  }
  return zeilen.filter((_, i) => bleibt[i]);
}

export function KategorienListe({
  zeilen,
  offen,
  onZeile,
  onBearbeiten,
  onLoeschen,
  onAnlegen,
  onRuecklage,
}: {
  zeilen: readonly Kategoriezeile[];
  /** Das Budget, dessen Verlauf gerade offen ist (`listenbudgetId`). */
  offen: string | null;
  onZeile: (b: Listenbudget) => void;
  onBearbeiten: (b: Listenbudget) => void;
  onLoeschen: (b: Listenbudget) => void;
  /** Ein Budget an dieser Kategorie anlegen. */
  onAnlegen: (kategorieId: string) => void;
  /** Zum Bereich Rücklagen — freiwillig: ohne Shell steht der Name da, ohne Knopf. */
  onRuecklage?: () => void;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  // Geschütztes Leerzeichen: in der schmalen Spalte bräche sonst das Währungszeichen allein um.
  const betrag = (c: number) => `${geld.format(c)}\u00a0${geld.symbol}`;
  const [filter, setFilter] = useState<Filter>("alle");

  const sichtbar = useMemo(() => gefiltert(zeilen, filter), [zeilen, filter]);
  const schiene = useMemo(() => schienen(sichtbar), [sichtbar]);
  const maxTiefe = sichtbar.reduce((m, z) => Math.max(m, z.tiefe), 0);
  const schienenbreite = 18 + maxTiefe * 12;

  return (
    <div>
      <Umschalter<Filter>
        label={t("budgets.liste.filter")}
        wert={filter}
        aufAendern={setFilter}
        optionen={[
          { wert: "alle", text: t("budgets.liste.filterAlle") },
          { wert: "budget", text: t("budgets.liste.filterBudget") },
          { wert: "uebertrag", text: t("budgets.liste.filterUebertrag") },
          { wert: "niemand", text: t("budgets.liste.filterNiemand") },
        ]}
        style={{ marginBottom: "var(--sp-3)" }}
      />
      <div className="kliste" role="table" style={{ ["--kliste-schiene" as string]: `${schienenbreite}px` }}>
        <div className="kliste-kopf" role="row">
          <span role="columnheader" aria-hidden="true" />
          <span role="columnheader">{t("budgets.spalteKategorie")}</span>
          <span role="columnheader">{t("budgets.liste.spalteTraeger")}</span>
          <span role="columnheader">{t("budgets.liste.spalteMonat")}</span>
          <span role="columnheader" className="kliste-rechts">{t("budgets.liste.spalteAusgegeben")}</span>
          <span role="columnheader" aria-hidden="true" />
        </div>
        {sichtbar.length === 0 && <div className="muted" style={{ padding: "var(--sp-3) 0" }}>{t("budgets.liste.filterLeer")}</div>}
        {sichtbar.map((z, i) => {
          const tr = z.traeger;
          // Das Budget an dieser Zeile, gleich welcher Sorte — Balken und Knöpfe lesen nur `monat` und `rest`.
          const budget: Listenbudget | undefined = z.stand
            ? { art: "monatlich", stand: z.stand }
            : z.uebertrag ? { art: "uebertrag", stand: z.uebertrag } : undefined;
          const stand = budget?.stand;
          const drueber = stand ? stand.rest < 0 : false;
          const klassen = [
            "kliste-zeile",
            z.tiefe === 0 ? "kliste-haupt" : "",
            stand ? "kliste-klickbar" : "",
            budget && listenbudgetId(budget) === offen ? "kliste-offen" : "",
          ].filter(Boolean).join(" ");
          const marke = tr.art === "niemand" ? tr.art : tr.eigen ? tr.art : null;
          return (
            <div
              key={z.kategorieId}
              role="row"
              className={klassen}
              tabIndex={budget ? 0 : undefined}
              onClick={budget ? () => onZeile(budget) : undefined}
              onKeyDown={budget ? (e) => { if (e.key === "Enter" && e.target === e.currentTarget) onZeile(budget); } : undefined}
            >
              <span className="kliste-schiene" aria-hidden="true">
                {schiene[i]!.map((s) => (
                  <i key={s.spalte} className={`kliste-strich kliste-strich-${s.form}`} style={{ left: 8 + s.spalte * 12 }} />
                ))}
                {marke && <i className={`kliste-marke kliste-marke-${marke}`} style={{ left: 3 + z.tiefe * 12 }} />}
              </span>
              <span role="cell" className="kliste-name" style={{ paddingLeft: z.tiefe * 16 }}>{z.name}</span>
              <span role="cell" className={tr.art === "niemand" ? "kliste-wer kliste-wer-niemand" : "kliste-wer"}>
                {tr.art === "budget" && tr.eigen && (
                  <>
                    <b>{t("budgets.liste.budget")}</b>
                    {z.ohne && ` · ${t("budgets.liste.ohne", { namen: z.ohne.join(", ") })}`}
                  </>
                )}
                {tr.art === "uebertrag" && tr.eigen && (
                  <>
                    {/* Der Name nur, wenn er nicht der der Kategorie ist — sonst stünde er zweimal in der Zeile. */}
                    <b>{tr.name === z.name ? t("budgets.liste.budget") : t("budgets.liste.budgetNamens", { name: tr.name })}</b>
                    {" "}<Pill variant="um">{t("budgets.liste.uebertragMarke")}</Pill>
                  </>
                )}
                {(tr.art === "budget" || tr.art === "uebertrag") && !tr.eigen && t("budgets.liste.gehoertZu", { name: tr.name })}
                {/* Hängt eine Rücklage an der Kategorie, ist DAS der Grund, warum hier kein
                    Budget gilt — der Name steht statt „kein Budget" da, wie ein Träger. */}
                {tr.art === "niemand" && z.ruecklage && (
                  onRuecklage ? (
                    <Button variant="link" type="button" title={t("budgets.liste.ruecklageOeffnen")} onClick={onRuecklage}>
                      {t("budgets.liste.ruecklage", { name: z.ruecklage.name })}
                    </Button>
                  ) : (
                    t("budgets.liste.ruecklage", { name: z.ruecklage.name })
                  )
                )}
                {tr.art === "niemand" && !z.ruecklage && t("budgets.liste.niemand")}
              </span>
              <span role="cell" className="kliste-mess">
                {budget && stand && (
                  <>
                    <CoverageTrack
                      name={z.name}
                      value={Math.max(0, stand.monat.verbraucht)}
                      max={Math.max(1, stand.monat.verfuegbar)}
                      over={drueber}
                      // Mit Übertrag trennt der Strich, was aus dem Vormonat mitkam (links),
                      // von dem, was diesen Monat dazukommt (rechts). Ohne Übertrag — oder
                      // mit einem im Minus — gäbe es nichts zu trennen.
                      marke={budget.art === "uebertrag" && stand.monat.uebertrag > 0 && stand.monat.zufuehrung > 0 ? stand.monat.uebertrag : undefined}
                      // Was im Monat zurückkam, als grünes Stück hinter dem Verbrauch —
                      // sonst macht eine Erstattung den Balken nur kürzer.
                      zurueck={stand.monat.zurueck}
                      label=""
                      right=""
                    />
                    <span className={drueber ? "kliste-messtext kliste-drueber num" : "kliste-messtext num"}>
                      {budget.art === "uebertrag"
                        ? t(drueber ? "budgets.liste.drueberUebertrag" : "budgets.liste.nochUebertrag", {
                            betrag: betrag(Math.abs(stand.rest)), uebertrag: betrag(stand.monat.uebertrag), rate: betrag(stand.monat.zufuehrung),
                          })
                        : drueber
                          ? t("budgets.liste.drueber", { betrag: betrag(-stand.rest), rahmen: betrag(stand.monat.verfuegbar) })
                          : t("budgets.liste.noch", { betrag: betrag(stand.rest), rahmen: betrag(stand.monat.verfuegbar) })}
                    </span>
                    {/* Der Betrag als Text, nicht nur als Farbe im Balken — und als eigene
                        Zeile, damit der Satz darüber schmal nicht noch länger wird. */}
                    {(stand.monat.zurueck ?? 0) > 0 && (
                      <span className="kliste-messtext num" data-zurueck-text="">
                        {t("budgets.davonZurueck", { betrag: betrag(stand.monat.zurueck ?? 0) })}
                      </span>
                    )}
                  </>
                )}
                {(tr.art === "budget" || tr.art === "uebertrag") && !tr.eigen && (z.budgetRahmen ?? 0) > 0 && (
                  // Der Anteil dieser Zeile am Rahmen ihres Budgets — heller, weil er ein
                  // Teil des Balkens darüber ist und kein eigener Rahmen. Nur Zeichnung:
                  // die Zahl steht rechts.
                  <span className="kliste-teil" aria-hidden="true">
                    <i style={{ width: `${Math.max(0, Math.min(100, (z.getragen / z.budgetRahmen!) * 100))}%` }} />
                  </span>
                )}
              </span>
              <span role="cell" className={z.budgetwirksam === 0 ? "kliste-betrag kliste-null num" : "kliste-betrag num"}>
                {betrag(z.budgetwirksam)}
                {/* Nur wo darunter ein eigenes Budget hängt: die Summe der Zeile zählt
                    dann mehr, als ihr Balken zeigt. */}
                {stand && z.getragen !== z.budgetwirksam && (
                  <small>{t("budgets.liste.davonBudget", { betrag: betrag(z.getragen) })}</small>
                )}
              </span>
              {/* Ein Klick auf ein Zeilen-Icon darf nicht zusätzlich den Verlauf umschalten. */}
              <span role="cell" className="kliste-tun" onClick={(e) => e.stopPropagation()}>
                <IconLeiste>
                  {budget ? (
                    <>
                      <IconButton icon="bearbeiten" label={t("budgets.bearbeiten")} onClick={() => onBearbeiten(budget)} />
                      <IconButton icon="loeschen" ton="gefahr" label={t("budgets.loeschen")} onClick={() => onLoeschen(budget)} />
                    </>
                  ) : z.anlegbar ? (
                    <IconButton icon="neu" label={t("budgets.liste.anlegenHier", { name: z.name })} onClick={() => onAnlegen(z.kategorieId)} />
                  ) : null}
                </IconLeiste>
              </span>
            </div>
          );
        })}
      </div>
      <div className="kliste-legende">
        <span><i className="kliste-marke kliste-marke-budget" />{t("budgets.liste.legendeBudget")}</span>
        <span><i className="kliste-marke kliste-marke-uebertrag" />{t("budgets.liste.legendeUebertrag")}</span>
        <span><i className="kliste-strich kliste-strich-legende" />{t("budgets.liste.legendeMit")}</span>
        <span><i className="kliste-marke kliste-marke-niemand" />{t("budgets.liste.legendeNiemand")}</span>
      </div>
    </div>
  );
}
