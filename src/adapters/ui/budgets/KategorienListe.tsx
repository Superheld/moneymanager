// Die Liste des Bereichs Budgets: ALLE Ausgabenkategorien, und an jeder steht, wer sie
// trägt — ein Budget, eine Rücklage oder niemand.
//
// Bis 2026-11-29 waren die Budgets die Zeilen. Was ein Dach nicht trägt, stand als
// Halbsatz daran („ohne Rücklage Urlaub"), und wofür gar nichts gilt, stand nirgends.
// Umgedreht ist beides abzulesen, ohne dass jemand rechnen muss.
//
// Sie rechnet nichts: Träger, Beträge und Baumordnung kommen fertig aus
// `kategoriezeilen` (Anwendungsschicht). Hier entsteht nur die SCHIENE am linken Rand —
// der Strich, der zeigt, wie weit ein Budget reicht — und die ist reine Zeichnung: sie
// folgt aus der Reihenfolge der sichtbaren Zeilen.

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Budgetstand, Kategoriezeile } from "../../../application";
import { CoverageTrack } from "../bausteine";
import { IconButton, IconLeiste } from "../bausteine/IconButton";
import { Umschalter } from "../bausteine/Umschalter";
import { useGeld } from "../bausteine/einstellungenKontext";

type Filter = "alle" | "budget" | "ruecklage" | "niemand";

/** Ein Stück Schiene in einer Zeile: in welcher Spalte (Tiefe des Budgets) und welche Form. */
interface Schienenstueck {
  readonly spalte: number;
  /** `kopf`: von der Mitte abwärts · `mit`: durch · `ende`: bis zur Mitte · `fremd`: blass durch eine Zeile, die jemand anders trägt. */
  readonly form: "kopf" | "mit" | "ende" | "fremd";
}

/** Woran zwei Zeilen als „derselbe Träger" erkannt werden — für das Hervorheben. */
function traegerSchluessel(z: Kategoriezeile): string | null {
  if (z.traeger.art === "budget") return `b:${z.traeger.budgetId}`;
  if (z.traeger.art === "ruecklage") return `r:${z.traeger.ruecklageIds.join(",")}`;
  return null;
}

/**
 * Die Schiene je Zeile. Ein Budget beginnt an seiner Kategorie und reicht bis zur
 * letzten Zeile darunter, die es trägt; eine Zeile dazwischen, die jemand anders trägt,
 * bekommt den Strich blass — dort ist die Lücke, um die es geht.
 */
function schienen(zeilen: readonly Kategoriezeile[]): Schienenstueck[][] {
  const raus: Schienenstueck[][] = zeilen.map(() => []);
  zeilen.forEach((kopf, i) => {
    if (kopf.traeger.art !== "budget" || !kopf.traeger.eigen) return;
    const id = kopf.traeger.budgetId;
    let letzte = -1;
    let ende = i + 1;
    for (; ende < zeilen.length && zeilen[ende]!.tiefe > kopf.tiefe; ende++) {
      const t = zeilen[ende]!.traeger;
      if (t.art === "budget" && t.budgetId === id) letzte = ende;
    }
    if (letzte < 0) return;
    raus[i]!.push({ spalte: kopf.tiefe, form: "kopf" });
    for (let k = i + 1; k <= letzte; k++) {
      const t = zeilen[k]!.traeger;
      const traegt = t.art === "budget" && t.budgetId === id;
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
}: {
  zeilen: readonly Kategoriezeile[];
  /** Das Budget, dessen Verlauf gerade offen ist. */
  offen: string | null;
  onZeile: (z: Budgetstand) => void;
  onBearbeiten: (z: Budgetstand) => void;
  onLoeschen: (z: Budgetstand) => void;
  /** Ein Budget an dieser Kategorie anlegen. */
  onAnlegen: (kategorieId: string) => void;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const betrag = (c: number) => `${geld.format(c)} ${geld.symbol}`;
  const [filter, setFilter] = useState<Filter>("alle");
  /** Der Träger unter dem Zeiger: was er trägt, bleibt stehen, der Rest tritt zurück. */
  const [hervor, setHervor] = useState<string | null>(null);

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
          { wert: "ruecklage", text: t("budgets.liste.filterRuecklage") },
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
          const schluessel = traegerSchluessel(z);
          const stand = z.stand;
          const drueber = stand ? stand.rest < 0 : false;
          const klassen = [
            "kliste-zeile",
            z.tiefe === 0 ? "kliste-haupt" : "",
            stand ? "kliste-klickbar" : "",
            hervor && schluessel === hervor ? "kliste-an" : "",
            hervor && schluessel !== hervor ? "kliste-aus" : "",
            stand && stand.budget.id === offen ? "kliste-offen" : "",
          ].filter(Boolean).join(" ");
          const marke = tr.art === "budget" ? (tr.eigen ? "budget" : null) : tr.art;
          return (
            <div
              key={z.kategorieId}
              role="row"
              className={klassen}
              tabIndex={stand ? 0 : undefined}
              onClick={stand ? () => onZeile(stand) : undefined}
              onKeyDown={stand ? (e) => { if (e.key === "Enter" && e.target === e.currentTarget) onZeile(stand); } : undefined}
              onMouseEnter={() => setHervor(schluessel)}
              onMouseLeave={() => setHervor(null)}
              onFocus={() => setHervor(schluessel)}
              onBlur={() => setHervor(null)}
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
                {tr.art === "budget" && !tr.eigen && t("budgets.liste.gehoertZu", { name: tr.name })}
                {tr.art === "ruecklage" && tr.eigen && <b>{t("budgets.liste.ruecklage", { count: tr.namen.length, namen: tr.namen.join(", ") })}</b>}
                {tr.art === "ruecklage" && !tr.eigen && t("budgets.liste.gehoertZuRuecklage", { count: tr.namen.length, namen: tr.namen.join(", ") })}
                {tr.art === "niemand" && t("budgets.liste.niemand")}
              </span>
              <span role="cell" className="kliste-mess">
                {stand && (
                  <>
                    <CoverageTrack
                      name={z.name}
                      value={Math.max(0, stand.monat.verbraucht)}
                      max={Math.max(1, stand.monat.verfuegbar)}
                      over={drueber}
                      label=""
                      right=""
                    />
                    <span className={drueber ? "kliste-messtext kliste-drueber num" : "kliste-messtext num"}>
                      {drueber
                        ? t("budgets.liste.drueber", { betrag: betrag(-stand.rest), rahmen: betrag(stand.monat.verfuegbar) })
                        : t("budgets.liste.noch", { betrag: betrag(stand.rest), rahmen: betrag(stand.monat.verfuegbar) })}
                    </span>
                  </>
                )}
                {tr.art === "budget" && !tr.eigen && (z.budgetRahmen ?? 0) > 0 && (
                  // Der Anteil dieser Zeile am Rahmen ihres Budgets — heller, weil er ein
                  // Teil des Balkens darüber ist und kein eigener Rahmen. Nur Zeichnung:
                  // die Zahl steht rechts.
                  <span className="kliste-teil" aria-hidden="true">
                    <i style={{ width: `${Math.max(0, Math.min(100, (z.getragen / z.budgetRahmen!) * 100))}%` }} />
                  </span>
                )}
              </span>
              <span role="cell" className={z.ausgegeben === 0 ? "kliste-betrag kliste-null num" : "kliste-betrag num"}>
                {betrag(z.ausgegeben)}
                {stand && z.getragen !== z.ausgegeben && (
                  <small>{t("budgets.liste.davonBudget", { betrag: betrag(z.getragen) })}</small>
                )}
                {z.vertraglich !== 0 && <small>{t("budgets.liste.davonVertrag", { betrag: betrag(z.vertraglich) })}</small>}
              </span>
              {/* Ein Klick auf ein Zeilen-Icon darf nicht zusätzlich den Verlauf umschalten. */}
              <span role="cell" className="kliste-tun" onClick={(e) => e.stopPropagation()}>
                <IconLeiste>
                  {stand ? (
                    <>
                      <IconButton icon="bearbeiten" label={t("budgets.bearbeiten")} onClick={() => onBearbeiten(stand)} />
                      <IconButton icon="loeschen" ton="gefahr" label={t("budgets.loeschen")} onClick={() => onLoeschen(stand)} />
                    </>
                  ) : !(tr.art === "ruecklage" && tr.eigen) ? (
                    // An der Kategorie einer Rücklage selbst gibt es kein Budget
                    // (`budget.kategorieHatRuecklage`); darunter schon.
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
        <span><i className="kliste-strich kliste-strich-legende" />{t("budgets.liste.legendeMit")}</span>
        <span><i className="kliste-marke kliste-marke-ruecklage" />{t("budgets.liste.legendeRuecklage")}</span>
        <span><i className="kliste-marke kliste-marke-niemand" />{t("budgets.liste.legendeNiemand")}</span>
      </div>
    </div>
  );
}
