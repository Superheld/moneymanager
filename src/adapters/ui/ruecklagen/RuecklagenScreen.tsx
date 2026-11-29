// Rücklagen — was du für etwas zurücklegst, das noch kommt.
//
// Hiess bis 2026-08-31 „Inventar" und meinte einen Gegenstand. Die Rechnung ist
// geblieben, die Behauptung ist weg, dass am anderen Ende ein Ding steht.
//
// REIN KALKULATORISCH (2026-08-16): Was TATSÄCHLICH da ist, kommt nicht aus Buchungen,
// sondern aus dem realen Stand des Kontos, das die Rücklage benennt: liegen dort 60 %
// der rechnerischen Summe, ist jede Rücklage darauf zu 60 % gedeckt (anteilig, ohne
// Rangfolge). Auch „Ausgebucht" bucht nichts — der Kauf ist eine normale Ausgabe und
// senkt den Kontostand ohnehin.
//
// REITER UND ZWEI GRUPPEN (seit 2026-11-27). Der Bereich steht in Reitern — Rücklagen,
// Geld und Konten, Schon abgeschlossen, Vorschläge —, und der erste zeigt die Rücklagen in
// zwei Gruppen nebeneinander: **Wertverluste** (an Kaufpreis und Nutzungsdauer zu
// erkennen; ein Balken gegen den Kaufpreis mit dem Wertverlust als Strich) und
// **Sparraten** (alles andere; der Stand der letzten Monate als Linie). Welche Gruppe,
// sagt die Sicht (`Ruecklagenzeile.gruppe`). Schmal gilt derselbe Aufbau, die Gruppen
// stehen dann untereinander.
//
// EINE LISTE, EIN DIALOG (seit Paket 4, ADR-0006). Bis dahin standen hier zwei Karten:
// die Rücklagen von Hand und, als „Rücklage über die Kategorie", die aufbauenden Budgets
// mit Tabelle, Dialog und Verlauf der Budgets. Seit Migration 81 sind beide dieselbe
// Sache; was sie unterscheidet, ist die Sorte — „läuft weiter" oder „wird abgeschlossen"
// —, und die steht als Pille an der Zeile. Den Verlauf hat jetzt jede (`RuecklageVerlauf`).

import { useEffect, useMemo, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  hatZiel,
  type GeldJeKonto,
  type IstBuchung,
  type Ruecklage,
  type RuecklagenDeckung,
  type Ruecklagenfluss,
  type Ruecklagensicht,
  type Ruecklagenvorschlag,
  type Ruecklagenzeile,
  buchungswahlFuer,
  kaufbuchungswahl,
  ruecklagenVerlauf,
} from "../../../application";
import {
  geldJeKonto,
  ruecklageLoeschen,
  ruecklagen as ruecklagenLaden,
  ruecklagenvorschlaege,
  ruecklagenvorschlagVerwerfen,
} from "../../dienste";
import { BuchungDetail } from "../bausteine/BuchungDetail";
import { Button, Card, CoverageTrack, KPIStat, Pill } from "../bausteine";
import { Registerleiste } from "../bausteine/Registerleiste";
import { FaustformelTacho } from "./FaustformelTacho";
import { StandLinie } from "./StandLinie";
import { RuecklageDialog, type RuecklageVorbelegung } from "./RuecklageDialog";
import { VorschlaegeKarte } from "./VorschlaegeKarte";
import { RuecklageVerlauf } from "./RuecklageVerlauf";
import { AusbuchungDialog } from "./AusbuchungDialog";
import { AbschlussDialog } from "./AbschlussDialog";
import { WartetKarte } from "./WartetKarte";
import { AusbuchungenKarte } from "./AusbuchungenKarte";
import { GeldJeKontoKarte } from "./GeldJeKontoKarte";
import { PageHead } from "../bausteine/PageHead";
import { KontenAuswahl } from "../bausteine/KontenAuswahl";
import { IconButton, IconLeiste } from "../bausteine/IconButton";
import { Zeilenlink } from "../bausteine/Zeilenlink";
import { betont } from "../bausteine/betonung";
import { geldFarbe } from "../bausteine/geldFarbe";
import { useDatum, useGeld } from "../bausteine/einstellungenKontext";
import { useLoeschfrage } from "../bausteine/Loeschfrage";
import { Stapel } from "../bausteine/Anordnung";
import { LeererZustand } from "../bausteine/LeererZustand";
import { Klappblock } from "../bausteine/Klappblock";
import { useSchmal } from "../bausteine/useSchmal";
import { Collapsible } from "@base-ui/react/collapsible";

/** Stabil leer, damit die abgeleiteten Werte nicht bei jedem Render neu entstehen. */
const LEERE_NAMEN: ReadonlyMap<string, string> = new Map();
const LEERE_DECKUNG: RuecklagenDeckung = {
  posten: [], soll: 0, sollMitKonto: 0, tatsaechlich: 0, grad: 100, nurRechnung: false,
};
const LEERE_LISTE: readonly never[] = [];
const LEERER_FLUSS: Ruecklagenfluss = { bedarf: 0, plan: 0, planposten: [], ist: 0, posten: [] };

function heuteIso(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

export function RuecklagenScreen() {
  const loeschfrage = useLoeschfrage();
  const { t } = useTranslation();
  const geld = useGeld();
  // Die Liste unter „Diesen Monat" geht über höchstens einen Monat — dort sagt das Jahr nichts.
  const datum = useDatum();
  const heute = useMemo(heuteIso, []);
  const [sicht, setSicht] = useState<Ruecklagensicht | null>(null);
  /** Je Konto, welche Rücklagen dort Geld haben — für die Karte „Wo das Geld liegt". */
  const [jeKonto, setJeKonto] = useState<GeldJeKonto | null>(null);
  /** Wofür sich nach den bisherigen Ausgaben eine Rücklage lohnt (`VorschlaegeKarte`). */
  const [vorschlaege, setVorschlaege] = useState<readonly Ruecklagenvorschlag[]>(LEERE_LISTE);

  // Welcher Dialog offen ist — sein Zustand gehört ihm (`RuecklageDialog`,
  // `AusbuchungDialog`), der Screen merkt sich nur, für welche Rücklage.
  const [bearbeitet, setBearbeitet] = useState<Ruecklage | "neu" | null>(null);
  /** Was ein übernommener Vorschlag beim Anlegen vorbelegt — nur zusammen mit `"neu"`. */
  const [vorbelegung, setVorbelegung] = useState<RuecklageVorbelegung | undefined>(undefined);
  const [ausbuchen, setAusbuchen] = useState<Ruecklage | null>(null);
  /** Eine Rücklage mit Kategorie, deren Abschluss gerade im Dialog steht. */
  const [abschliessen, setAbschliessen] = useState<Ruecklage | null>(null);
  /** Welche Rücklage ihren Verlauf zeigt — höchstens eine. */
  const [offeneRuecklage, setOffeneRuecklage] = useState<string | null>(null);
  /** Eine Buchung aus dem Verlauf, die gerade im Dialog steht. */
  const [detail, setDetail] = useState<IstBuchung | null>(null);
  /** Welcher Reiter offen ist; der Zustand liegt hier, damit ein Neuladen ihn nicht verwirft. */
  const [reiter, setReiter] = useState("ruecklagen");
  const [erklaerungOffen, setErklaerungOffen] = useState(false);

  // Verwandte Repos in EINEM Zug laden und zusammen setzen: gestaffelte setState lassen
  // die Deckung kurz gegen eine leere Kontenliste rechnen (jeder Stand wäre dann 0).
  async function laden() {
    const [r, k, v] = await Promise.all([ruecklagenLaden(heute), geldJeKonto(heute), ruecklagenvorschlaege(heute)]);
    setSicht(r);
    setJeKonto(k);
    setVorschlaege(v);
  }
  useEffect(() => {
    laden();
  }, []);

  const items = sicht?.ruecklagen ?? LEERE_LISTE;
  const zeilen = sicht?.zeilen ?? LEERE_LISTE;
  const konten = sicht?.konten ?? LEERE_LISTE;
  const kontoName = sicht?.kontoNamen ?? LEERE_NAMEN;
  const deckung = sicht?.deckung ?? LEERE_DECKUNG;
  const mindest = sicht?.mindest ?? 0;
  const fluss = sicht?.fluss ?? LEERER_FLUSS;
  const nichtsDa = items.length === 0;
  const wartend = sicht?.wartend ?? LEERE_LISTE;
  /** Die Zeile, deren Verlauf offen ist — sie kann nach einem Löschen weg sein. */
  const offeneZeile = zeilen.find((z) => z.ruecklage.id === offeneRuecklage);
  /**
   * Je Sparrate ihr Stand am Ende der letzten zwölf Monate, für die kleine Linie in der
   * Zeile — dieselbe Fortschreibung wie im aufgeklappten Verlauf (`ruecklagenVerlauf`).
   */
  const standLinien = useMemo(
    () => new Map(
      sicht
        ? zeilen.filter((z) => z.gruppe === "sparrate").map((z) => [z.ruecklage.id, ruecklagenVerlauf(sicht, z.ruecklage, heute, 12).map((m) => m.rest)] as const)
        : [],
    ),
    [sicht, zeilen, heute],
  );

  const neu = () => { setVorbelegung(undefined); setBearbeitet("neu"); };
  const bearbeiten = (r: Ruecklage) => { setVorbelegung(undefined); setBearbeitet(r); };
  /**
   * Ein Vorschlag öffnet den Dialog vorbelegt mit Kategorie, Name und Rate — als
   * Rücklage, die weiterläuft: sie trägt Ausgaben, die immer wieder kommen, und beginnt
   * nie neu. Bestätigt wird im Dialog.
   */
  const vorschlagUebernehmen = (v: Ruecklagenvorschlag) => {
    setVorbelegung({ kategorieId: v.kategorieId, bezeichnung: v.name, rate: v.vorschlag, art: "fortlaufend" });
    setBearbeitet("neu");
  };
  const vorschlagVerwerfen = async (v: Ruecklagenvorschlag) => {
    await ruecklagenvorschlagVerwerfen(v.kategorieId);
    await laden();
  };
  const ausbuchenOeffnen = (r: Ruecklage) => setAusbuchen(r);
  /**
   * Schmal ändert sich nur die Zeile je Rücklage (eine kurze Zeile, die aufklappt) — der
   * Aufbau in Reitern ist auf jeder Breite derselbe. `useSchmal` statt CSS, weil sich das
   * Markup der Zeile ändert. Geprüft in `schmal.test.tsx`.
   */
  const schmal = useSchmal();

  const anlegenKnopf = (hauptknopf: boolean) => (
    <Button variant={hauptknopf ? "primary" : undefined} plus onClick={neu}>{t("ruecklagen.ruecklage")}</Button>
  );

  const flussDa = fluss.bedarf > 0 || fluss.plan > 0 || fluss.ist !== 0;

  // Die Faustformel misst seit 2026-11-08 etwas: den Stand der Rücklagenkonten. Sie
  // entscheidet trotzdem nichts — keine Warnung, keine Rechnung hängt an ihr. Das Tacho
  // steht IMMER da, auch ohne Vertragseinnahmen: dann leer und mit dem Grund. Erst mit
  // geladener Sicht: vorher ist `mindest` 0, und es meldete einen Augenblick lang „kein
  // Vertrag mit Einnahmen", der vielleicht da ist.
  const faustformelKarte = sicht && (
    <Card
      title={t("ruecklagen.mindestTitel")}
      subtitle={mindest > 0 ? t("ruecklagen.mindestHerleitung", { einnahmen: geld.formatMitSymbol(sicht.vertragseinnahmen) }) : undefined}
    >
      <FaustformelTacho stand={sicht.ruecklagenStand} mindest={mindest} />
    </Card>
  );

  // Drei Zahlen, nicht eine — und das ist der ganze Nutzen dieser Karte: BEDARF verlangt
  // die Rechnung, PLAN hast du eingerichtet, EINGEGANGEN ist, was auf den Rücklagenkonten
  // angekommen ist. Bedarf über Plan heisst „du legst zu wenig zurück"; Plan über Eingang
  // heisst „die Überweisung ist ausgefallen". Die Buchungen stehen darunter: bis
  // 2026-11-08 hiess die dritte Zahl „geflossen", und man musste raten, woraus sie bestand.
  const flussKarte = flussDa && (
    <Card title={t("ruecklagen.flussTitel")} subtitle={t("ruecklagen.flussUntertitel")}>
      <div className="kpis">
        <KPIStat size="chip" label={t("ruecklagen.flussBedarf")} value={geld.format(fluss.bedarf)} unit={geld.symbol} />
        <KPIStat
          size="chip"
          label={t("ruecklagen.flussPlan")}
          value={geld.format(fluss.plan)}
          unit={geld.symbol}
          tone={fluss.plan < fluss.bedarf ? "warn" : "default"}
        />
        <KPIStat
          size="chip"
          label={t("ruecklagen.flussIst")}
          value={geld.format(fluss.ist)}
          unit={geld.symbol}
          tone={fluss.ist >= fluss.plan && fluss.plan > 0 ? "ok" : "default"}
        />
      </div>
      {fluss.plan === 0 && fluss.bedarf > 0 && (
        <div className="muted" style={{ fontSize: "var(--fs-sm)", marginTop: "var(--sp-2)" }}>
          {t("ruecklagen.flussOhnePlan")}
        </div>
      )}
      {/* Die Verträge hinter „eingerichtet": die Summe sagt nicht, WELCHER Vertrag die
          Rücklagen füllt, und bei „eingerichtet unter Bedarf" ist das die nächste Frage. */}
      {fluss.planposten.length > 0 && (
        <div style={{ marginTop: "var(--sp-3)" }}>
          <div className="muted" style={{ fontSize: "var(--fs-sm)", marginBottom: 2 }}>
            {t("ruecklagen.flussPlanListe")}
          </div>
          {fluss.planposten.map((p, i) => (
            <div
              key={p.vertragId}
              style={{
                display: "flex", alignItems: "baseline", gap: 8, padding: "5px 0", fontSize: "var(--fs-ui)",
                borderTop: i === 0 ? "1px solid var(--line)" : "1px solid var(--line-soft)",
              }}
            >
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--ink-2)" }}>
                {p.bezeichnung}
                <span className="muted">
                  {" · "}
                  {t("ruecklagen.flussPlanWeg", {
                    von: kontoName.get(p.vonKontoId) ?? p.vonKontoId,
                    nach: kontoName.get(p.nachKontoId) ?? p.nachKontoId,
                  })}
                  {!p.monatlich && ` · ${t("ruecklagen.flussPlanAnteilig")}`}
                </span>
              </span>
              <span className="num" style={{ marginLeft: "auto", flex: "0 0 auto", fontWeight: "var(--fw-semi)" }}>
                {geld.format(p.monatsrate)}
              </span>
            </div>
          ))}
        </div>
      )}
      {fluss.planposten.length > 0 && fluss.posten.length > 0 && (
        <div className="muted" style={{ fontSize: "var(--fs-sm)", marginTop: "var(--sp-3)", marginBottom: -8 }}>
          {t("ruecklagen.flussIstListe")}
        </div>
      )}
      {fluss.posten.length === 0 ? (
        <div className="muted" style={{ fontSize: "var(--fs-sm)", marginTop: "var(--sp-3)" }}>
          {t("ruecklagen.flussKeineBuchung")}
        </div>
      ) : (
        <div style={{ marginTop: "var(--sp-3)" }}>
          {fluss.posten.map((p, i) => (
            <div
              key={p.buchungId}
              style={{
                display: "flex", alignItems: "baseline", gap: 8, padding: "5px 0", fontSize: "var(--fs-ui)",
                borderTop: i === 0 ? "1px solid var(--line)" : "1px solid var(--line-soft)",
              }}
            >
              <span className="num" style={{ color: "var(--ink-3)", fontWeight: "var(--fw-bold)", flex: "0 0 auto" }}>
                {datum.ohneJahr(p.datum)}
              </span>
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--ink-2)" }}>
                {kontoName.get(p.nachKontoId) ?? p.nachKontoId}
                <span className="muted">
                  {" · "}
                  {p.vonKontoId
                    ? t("ruecklagen.flussVon", { konto: kontoName.get(p.vonKontoId) ?? p.vonKontoId })
                    : t("ruecklagen.flussOhneKonto")}
                </span>
              </span>
              <span className="num" style={{ marginLeft: "auto", flex: "0 0 auto", fontWeight: "var(--fw-semi)" }}>
                {geld.format(p.betrag)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
  const vorschlaegeKarte = (
    <VorschlaegeKarte
      vorschlaege={vorschlaege}
      onUebernehmen={vorschlagUebernehmen}
      onVerwerfen={(v) => void vorschlagVerwerfen(v)}
    />
  );

  /**
   * Eine Rücklage als Zeile ihrer Gruppe. Gerechnet ist alles schon (`Ruecklagenzeile`);
   * hier wird nur gezeigt — je Gruppe mit der Zeichnung, die zu ihrer Frage passt.
   */
  const zeile = (z: Ruecklagenzeile, idx: number) => {
    const r = z.ruecklage;
    const mitZiel = hatZiel(r);
    const offen = offeneRuecklage === r.id;
    const titelVerlauf = t(offen ? "ruecklagen.verlaufZu" : "ruecklagen.verlaufAuf", { name: r.bezeichnung });
    /** „Wertverlust bis heute … · fehlt …" — nur mit Kauf und Nutzungsdauer (Migration 82). */
    const wertverlustText = z.wertverlust
      ? [
          t("ruecklagen.wertverlust.bisHeute", { betrag: geld.formatMitSymbol(z.wertverlust.bisHeute) }),
          ...(z.wertverlust.fehlt > 0 ? [t("ruecklagen.wertverlust.fehlt", { betrag: geld.formatMitSymbol(z.wertverlust.fehlt) })] : []),
        // Die Frage hinter dem Wertverlust: zu welchem Preis müsste die Sache weg, damit
        // Erlös und Zurückgelegtes zusammen wieder den Kaufpreis ergeben?
        ...(z.wertverlust.verkaufNoetig > 0
          ? [t("ruecklagen.wertverlust.verkaufNoetig", { betrag: geld.formatMitSymbol(z.wertverlust.verkaufNoetig) })]
          : []),
        ].join(" · ")
      : null;
    const umschalten = () => setOffeneRuecklage(offen ? null : r.id);
    const linie = standLinien.get(r.id);

    /** Sorte und „ohne Konto" — breit neben dem Namen, schmal hinter der Zeile. */
    const pillen = (
      <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--sp-2)", flexWrap: "wrap" }}>
        {z.gruppe === "sparrate" && <Pill variant={z.art === "fortlaufend" ? "um" : "neutral"}>{t(`ruecklagen.sorte.${z.art}`)}</Pill>}
        {!z.kontoName && <Pill variant="neutral">{t("ruecklagen.pillNurRechnung")}</Pill>}
      </span>
    );
    const knoepfe = (
      <IconLeiste>
        {/* Nur an einer, die abgeschlossen wird — eine, die weiterläuft,
            beginnt nie neu. Mit Kategorie wird sie abgeschlossen (ohne
            Buchungswahl), der Altbestand ohne Kategorie ausgebucht wie vorher. */}
        {z.abschlussweg === "abschliessen" && <IconButton icon="uebernehmen" label={t("ruecklagen.abschliessen")} onClick={() => setAbschliessen(r)} />}
        {z.abschlussweg === "ausbuchen" && <IconButton icon="uebernehmen" label={t("ruecklagen.ausbuchen")} onClick={() => ausbuchenOeffnen(r)} />}
        <IconButton icon="bearbeiten" label={t("ruecklagen.bearbeiten")} onClick={() => bearbeiten(r)} />
        <IconButton icon="loeschen" ton="gefahr" label={t("ruecklagen.loeschen")} onClick={() => loeschfrage.stellen({
            name: r.bezeichnung,
            folgen: t("ruecklagen.loeschenFolgen"),
            ausfuehren: async () => { await ruecklageLoeschen(r.id); await laden(); },
          })} />
      </IconLeiste>
    );
    const rateUndKnoepfe = (
      <span className="muted" style={{ display: "inline-flex", alignItems: "center", gap: "var(--sp-2)" }}>
        {t("ruecklagen.rate")} {geld.format(z.rate)} {geld.symbol}{t("ruecklagen.proMonatSuffix")}
        {knoepfe}
      </span>
    );
    /* Zweite Zeile: woran sie hängt und wo ihr Geld liegt. Fehlt die
       Kategorie (ein Altfall), steht es da — beim Bearbeiten wird sie Pflicht. */
    const herkunft = (
      <div className="hinweis" style={{ marginBottom: 6 }}>
        {z.kategorieName ?? t("ruecklagen.ohneKategorie")}
        {" · "}
        {z.kontoName ?? t("ruecklagen.kontoKeins")}
      </div>
    );

    if (schmal) {
      // Schmal EINE Zeile je Rücklage: Name, Stand (mit Ziel: Stand / Ziel) und
      // der Balken. Die ganze Zeile ist der Knopf und öffnet, was breit der Name
      // öffnet — den Verlauf unter der Liste —, und hier darunter Sorte, Rate,
      // die Knöpfe und woran sie hängt. Es fällt nichts weg, es liegt dahinter.
      return (
        // Base UI `Collapsible`: `aria-expanded` und `aria-controls` kommen von dort
        // (`bedienteile.test.ts`), der Zustand bleibt der des Screens — er öffnet
        // auch den Verlauf unter der Liste.
        <Collapsible.Root
          key={r.id}
          open={offen}
          onOpenChange={umschalten}
          style={idx > 0 ? { borderTop: "1px solid var(--line)", paddingTop: "var(--sp-3)" } : undefined}
        >
          <Collapsible.Trigger className="aufklappzeile" title={titelVerlauf}>
            <span className="ruecklage-kurz-kopf">
              <b>{r.bezeichnung} <span className="muted" aria-hidden="true">{offen ? "▾" : "▸"}</span></b>
              {/* Im Minus steht der Stand selbst, auch mit Ziel: „0 / Ziel" sagte
                  nicht, dass sie mehr getragen hat, als zurückgelegt war. */}
              <span className="num" style={{ whiteSpace: "nowrap", fontWeight: "var(--fw-semi)", color: mitZiel && z.stand >= 0 ? "var(--ink-2)" : geldFarbe(z.stand) }}>
                {/* Ein Wertverlust misst am Kaufpreis — dieselbe Skala wie sein Balken. */}
                {z.wertverlust && z.stand >= 0
                  ? `${geld.format(z.stand)} / ${geld.formatMitSymbol(z.wertverlust.kaufpreis)}`
                  : mitZiel && z.stand >= 0
                    ? `${geld.format(z.stand)} / ${geld.formatMitSymbol(r.ziel as number)}`
                    : geld.formatMitSymbol(z.stand)}
              </span>
            </span>
            {z.wertverlust ? (
              <CoverageTrack
                value={Math.max(0, z.stand)}
                max={z.wertverlust.kaufpreis}
                marke={z.wertverlust.bisHeute}
                name={t("ruecklagen.wertverlust.balken")}
                style={{ marginTop: 6 }}
              />
            ) : mitZiel ? (
              <CoverageTrack
                value={Math.max(0, z.stand)}
                max={r.ziel as number}
                name={t("ruecklagen.fortschritt")}
                style={{ marginTop: 6 }}
              />
            ) : null}
            {/* Schmal nur als kleine Zeile unter dem Balken — der Stand bleibt die Zahl der Zeile. */}
            {wertverlustText && <span className="hinweis ruecklage-kurz-wertverlust">{wertverlustText}</span>}
          </Collapsible.Trigger>
          <Collapsible.Panel>
            <div style={{ marginTop: "var(--sp-2)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "var(--sp-2)", flexWrap: "wrap", marginBottom: 6 }}>
                {pillen}
                {rateUndKnoepfe}
              </div>
              {herkunft}
              {z.tatsaechlich != null && (
                <div className="muted" style={{ fontSize: "var(--fs-sm)" }}>
                  {t("ruecklagen.davonDa", { konto: z.kontoName ?? "?", betrag: geld.formatMitSymbol(z.tatsaechlich) })}
                </div>
              )}
            </div>
          </Collapsible.Panel>
        </Collapsible.Root>
      );
    }

    // Breit EINE kurze Zeile je Rücklage (seit 2026-11-27): Name mit dem, woran sie hängt —
    // die Zeichnung ihrer Gruppe — der Stand — die Knöpfe. Bis dahin trug jede Rücklage
    // fünf Zeilen, und ein Dutzend davon füllte vier Bildschirmhöhen.
    const istWertverlust = !!z.wertverlust;
    const herkunftText = [
      `${t("ruecklagen.rate")} ${geld.format(z.rate)} ${geld.symbol}${t("ruecklagen.proMonatSuffix")}`,
      z.kategorieName ?? t("ruecklagen.ohneKategorie"),
      z.kontoName ?? t("ruecklagen.kontoKeins"),
      ...(z.gruppe === "sparrate" ? [t(`ruecklagen.sorte.${z.art}`)] : []),
    ].join(" · ");
    // „davon da" nur, wenn es weniger ist als der Stand — sonst wiederholte es ihn.
    const zuWenigDa = z.tatsaechlich != null && z.tatsaechlich < Math.max(0, z.stand);
    return (
      <div key={r.id} className="ruecklage-zeile" style={idx > 0 ? { borderTop: "1px solid var(--line-soft)", paddingTop: "var(--sp-3)" } : undefined}>
        <div style={{ minWidth: 0 }}>
          {/* Der Name öffnet den Verlauf darunter — derselbe Weg wie bei den Budgets. */}
          <Zeilenlink titel={titelVerlauf} onKlick={umschalten}>
            <b>{r.bezeichnung}</b>
          </Zeilenlink>
          {/* Was sie im Monat zurücklegt, woran sie hängt, wo ihr Geld liegt — in EINER
              Zeile, die bei Platzmangel kürzt; ganz steht sie im `title`. Fehlt die
              Kategorie (ein Altfall), steht es da. Die Sorte nur bei einer Sparrate: ein
              Wertverlust wird immer abgeschlossen. */}
          <div className="hinweis ruecklage-zeile-herkunft" title={herkunftText}>
            <span className="num">{geld.format(z.rate)} {geld.symbol}{t("ruecklagen.proMonatSuffix")}</span>
            {" · "}
            {z.kategorieName ?? t("ruecklagen.ohneKategorie")}
            {" · "}
            {z.kontoName ?? t("ruecklagen.kontoKeins")}
            {z.gruppe === "sparrate" && <>{" · "}<span>{t(`ruecklagen.sorte.${z.art}`)}</span></>}
          </div>
        </div>

        <div style={{ minWidth: 0 }}>
          {/* Ein Wertverlust misst sich am Kaufpreis: die ganze Länge ist der Kaufpreis, der
              Strich, was die Sache bis heute verloren hat, die Füllung der Stand. Liegt die
              Füllung links vom Strich, fehlt etwas. */}
          {z.wertverlust && (
            <CoverageTrack
              value={Math.max(0, z.stand)}
              max={z.wertverlust.kaufpreis}
              marke={z.wertverlust.bisHeute}
              name={t("ruecklagen.wertverlust.balken")}
            />
          )}
          {/* Eine Sparrate fragt nicht „wie weit", sondern „trägt die Rate": ihr Stand über
              die letzten Monate, mit der Nulllinie (`StandLinie`). */}
          {linie && <StandLinie werte={linie} name={t("ruecklagen.standLinie", { monate: linie.length })} />}
        </div>

        {/* Der Stand — auch im Minus: dann hat sie mehr getragen, als zurückgelegt war. */}
        <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
          <b className="num" title={t("ruecklagen.standHeute")} style={{ color: geldFarbe(z.stand) }}>{geld.formatMitSymbol(z.stand)}</b>
          {istWertverlust ? (
            <div className="hinweis num">{t("ruecklagen.wertverlust.vonKaufpreis", { betrag: geld.formatMitSymbol(z.wertverlust!.kaufpreis) })}</div>
          ) : mitZiel ? (
            <div className="hinweis num">{t("ruecklagen.vonZiel", { betrag: geld.formatMitSymbol(r.ziel as number) })}</div>
          ) : null}
          {zuWenigDa && (
            <div className="hinweis num" style={{ color: "var(--warn-deep)" }}>
              {t("ruecklagen.davonDaKurz", { betrag: geld.formatMitSymbol(z.tatsaechlich as number) })}
            </div>
          )}
        </div>

        <div style={{ justifySelf: "end" }}>{knoepfe}</div>

        {/* Unter der Zeile, über ihre ganze Breite: was die Sache bis heute verloren hat,
            was davon fehlt und was ein Verkauf bringen müsste. Neben dem Balken bräche
            der Satz in sechs Zeilen um. */}
        {wertverlustText && <div className="hinweis" style={{ gridColumn: "1 / -1" }}>{wertverlustText}</div>}
      </div>
    );
  };

  // Wie die Rücklagen dastehen, in EINER Zeile statt in zwei Karten: die
  // Rechnung (Soll) gegen das, was auf den Konten liegt, und was dieser Monat
  // verlangt gegen das, was eingerichtet ist. „Ziele gesamt" ist dabei
  // weggefallen — es zählte nur die mit Ziel, und seit Wertverluste am
  // Kaufpreis messen, sagte die Summe nichts mehr.
  const kennzahlen = items.length > 0 && (
      <Card title={t("ruecklagen.standTitel")}>
        <div className="kpis">
          <KPIStat size="chip" label={t("ruecklagen.kpiSoll")} value={geld.format(deckung.soll)} unit={geld.symbol} />
          <KPIStat size="chip" label={t("ruecklagen.kpiTatsaechlich")} value={geld.format(deckung.tatsaechlich)} unit={geld.symbol} tone="ok" />
          <KPIStat size="chip" label={t("ruecklagen.kpiDeckung")} value={String(deckung.grad)} unit="%" tone={deckung.grad < 50 ? "warn" : "default"} />
          {flussDa && <KPIStat size="chip" label={t("ruecklagen.flussBedarf")} value={geld.format(fluss.bedarf)} unit={geld.symbol} />}
          {flussDa && (
            <KPIStat
              size="chip"
              label={t("ruecklagen.flussPlan")}
              value={geld.format(fluss.plan)}
              unit={geld.symbol}
              tone={fluss.plan < fluss.bedarf ? "warn" : "default"}
            />
          )}
        </div>
        {deckung.nurRechnung && (
          // Ohne Kontozuordnung gibt es nur die Rechnung. Das einmal sagen, statt
          // überall ein „—" zu zeigen, hinter dem man einen Fehler vermutet.
          <div className="hinweis" style={{ marginTop: "var(--sp-2)" }}>{t("ruecklagen.hinweisOhneKonto")}</div>
        )}
      </Card>
  );

  /** Die beiden Gruppen der Liste — aus der Sicht, nicht hier entschieden (`gruppe`). */
  const gruppen = (["wertverlust", "sparrate"] as const).map((g) => ({ gruppe: g, zeilen: zeilen.filter((z) => z.gruppe === g) }));

  /**
   * Der Bereich in Reitern (seit 2026-11-27). Bis dahin standen acht Karten untereinander,
   * und wer eine Rücklage ansehen wollte, rollte an Kennzahlen, Faustformel und „Diesen
   * Monat" vorbei. Im ersten Reiter steht, womit man arbeitet; was man nachsieht, liegt
   * dahinter — unter einem Namen, der sagt, was dort ist. Ein Reiter ohne Inhalt fehlt.
   *
   * Die Vorschläge sind ohne eine einzige Rücklage der Weg hinein und stehen dann im
   * ersten Reiter; sonst haben sie ihren eigenen, mit der Anzahl im Namen.
   */
  const geldDa = !!faustformelKarte || !!flussKarte || (!!jeKonto && (jeKonto.konten.length > 0 || jeKonto.ohneKonto.length > 0));
  const geschichteDa = (sicht?.geschichte.length ?? 0) > 0;
  const vorschlaegeEigen = !nichtsDa && vorschlaege.length > 0;
  const register = [
    { id: "ruecklagen", label: t("ruecklagen.register.ruecklagen") },
    ...(wartend.length > 0 ? [{ id: "wartend", label: t("ruecklagen.register.wartend", { count: wartend.length }) }] : []),
    ...(geldDa ? [{ id: "geld", label: t("ruecklagen.register.geld") }] : []),
    ...(geschichteDa ? [{ id: "abgeschlossen", label: t("ruecklagen.register.abgeschlossen") }] : []),
    ...(vorschlaegeEigen ? [{ id: "vorschlaege", label: t("ruecklagen.register.vorschlaege", { count: vorschlaege.length }) }] : []),
  ];
  // Ein Reiter kann unter einem weg sein (der letzte Vorschlag verworfen) — dann der erste.
  const aktiv = register.some((x) => x.id === reiter) ? reiter : "ruecklagen";

  return (
    <div className="screen">
      <PageHead
        title={t("ruecklagen.titel")}
        subtitle={t("ruecklagen.untertitel")}
        action={
          <span style={{ display: "inline-flex", gap: "var(--sp-2)", flexWrap: "wrap", justifyContent: "flex-end" }}>
            {/* Welche Konten Rücklagenkonten sind, fragt man sich hier — nicht in der Kontenverwaltung. */}
            <KontenAuswahl bereich="ruecklage" onGeaendert={laden} />
            {anlegenKnopf(true)}
          </span>
        }
      />

      {/* Der Erklärtext ist Erklärung („Drei Ränge", `ui/CLAUDE.md`) und steht seit
          2026-11-27 auf jeder Breite hinter seiner Frage: offen nahm er die Höhe von zwei
          Rücklagen. */}
      <Klappblock titel={t("ruecklagen.erklaerungFrage")} offen={erklaerungOffen} onUmschalten={() => setErklaerungOffen((x) => !x)}>
        <p style={{ color: "var(--ink-2)", fontSize: "var(--fs-body)", lineHeight: 1.55, maxWidth: 660, margin: "0 0 var(--sp-2)" }}>
          <Trans i18nKey="ruecklagen.erklaerung" components={betont} />
        </p>
      </Klappblock>

      <Registerleiste register={register} aktiv={aktiv} onWahl={setReiter} stapeln>
        {aktiv === "ruecklagen" && (
          <>
            {/* Ganz oben, weil hier etwas zu tun ist — aber als EINE Zeile: die Tabelle
                dazu hat ihren eigenen Reiter. Als Karte schob sie mit einem Dutzend
                Buchungen die Rücklagen aus dem ersten Bild. */}
            {wartend.length > 0 && (
              <div className="ruecklagen-wartet">
                <span>{t("ruecklagen.wartend.kurz", { count: wartend.length })}</span>
                <Button onClick={() => setReiter("wartend")}>{t("ruecklagen.wartend.zuordnen")}</Button>
              </div>
            )}

            {!schmal && kennzahlen}

            {nichtsDa ? (
              <Card>
                {!sicht ? (
                  // Vor dem Laden nur der alte Satz — sonst stünde die Erklärung kurz auch
                  // bei dem da, der längst Rücklagen führt.
                  <div className="muted">{t("ruecklagen.leer")}</div>
                ) : (
                  // Rücklagen brauchen keine Buchungen — wer eine anlegen will, kann es sofort.
                  <LeererZustand kopf={t("ruecklagen.leer")} aktionen={anlegenKnopf(true)}>
                    {t("ruecklagen.leerErklaerung")}
                    {/* Gibt es Vorschläge, zeigt der Satz auf sie — wie bei den Budgets. */}
                    {vorschlaege.length > 0 && ` ${t("ruecklagen.leerMitVorschlaegen")}`}
                  </LeererZustand>
                )}
              </Card>
            ) : (
              // ZWEI GRUPPEN nebeneinander (seit 2026-11-27), schmal untereinander. Bis
              // dahin stand alles in einer Liste, und die Sparraten standen mitten
              // zwischen den Wertverlusten: dieselbe Zeile für zwei Fragen. Jede Gruppe
              // ist eine eigene Karte neben der anderen, keine Karte in einer Karte.
              <div className="karten-paar" style={{ marginTop: 0 }}>
                {gruppen.map((g) => (
                  <Card key={g.gruppe} title={t(`ruecklagen.gruppe.${g.gruppe}.titel`)} subtitle={t(`ruecklagen.gruppe.${g.gruppe}.hinweis`)}>
                    {g.zeilen.length === 0 ? (
                      <div className="hinweis">{t(`ruecklagen.gruppe.${g.gruppe}.leer`)}</div>
                    ) : (
                      <div className="ruecklagen-liste">
                        <Stapel abstand={schmal ? 3 : 4}>{g.zeilen.map(zeile)}</Stapel>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            )}

            {/* Der Verlauf NEBEN der Liste, nicht darin. Der `key` lässt beim Wechsel die
                Monatsauswahl neu anfangen. */}
            {sicht && offeneZeile && (
              <RuecklageVerlauf
                key={offeneZeile.ruecklage.id}
                sicht={sicht}
                ruecklage={offeneZeile.ruecklage}
                heute={heute}
                onSchliessen={() => setOffeneRuecklage(null)}
                onBuchung={setDetail}
              />
            )}

            {/* Schmal nach den Rücklagen: am Telefon nahmen die fünf Kacheln den ersten
                Bildschirm, bevor eine einzige Rücklage kam. */}
            {schmal && kennzahlen}

            {nichtsDa && vorschlaegeKarte}
          </>
        )}

        {aktiv === "wartend" && <WartetKarte zeilen={wartend} onGewaehlt={laden} />}

        {aktiv === "geld" && (
          <>
            {flussKarte}
            {jeKonto && (
              <GeldJeKontoKarte
                sicht={jeKonto}
                onBearbeiten={(r) => {
                  const ruecklage = items.find((x) => x.id === r.id);
                  if (ruecklage) setBearbeitet(ruecklage);
                }}
              />
            )}
            {faustformelKarte}
          </>
        )}

        {/* Was schon gebraucht wurde — samt der beendeten Rücklagen (`AusbuchungenKarte`). */}
        {aktiv === "abgeschlossen" && <AusbuchungenKarte zeilen={sicht?.geschichte ?? LEERE_LISTE} onGeaendert={laden} />}

        {aktiv === "vorschlaege" && vorschlaegeKarte}
      </Registerleiste>

      {bearbeitet && (
        <RuecklageDialog
          ruecklage={bearbeitet === "neu" ? null : bearbeitet}
          vorbelegung={bearbeitet === "neu" ? vorbelegung : undefined}
          heute={heute}
          konten={konten}
          kategorien={sicht?.kategorien ?? []}
          kategoriebelegung={sicht?.kategoriebelegung}
          kaufsuche={sicht ? (suche, gewaehlt) => kaufbuchungswahl(sicht, suche, bearbeitet === "neu" ? undefined : bearbeitet.id, gewaehlt) : undefined}
          onClose={() => setBearbeitet(null)}
          onGespeichert={async () => { setBearbeitet(null); await laden(); }}
          onGeaendert={laden}
        />
      )}
      {ausbuchen && (
        <AusbuchungDialog
          ruecklage={ausbuchen}
          heute={heute}
          buchungswahl={sicht ? buchungswahlFuer(sicht, ausbuchen) : []}
          onClose={() => setAusbuchen(null)}
          onGespeichert={async () => { setAusbuchen(null); await laden(); }}
        />
      )}
      {abschliessen && sicht && (
        <AbschlussDialog
          ruecklage={abschliessen}
          sicht={sicht}
          heute={heute}
          onClose={() => setAbschliessen(null)}
          onGespeichert={async () => { setAbschliessen(null); await laden(); }}
        />
      )}
      {detail && <BuchungDetail buchung={detail} onClose={() => setDetail(null)} onGeaendert={laden} />}
      {loeschfrage.dialog}

    </div>
  );
}
