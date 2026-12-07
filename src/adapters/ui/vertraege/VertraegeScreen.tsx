// Verträge (P2.1) — Übersicht mit Kündigungsterminen; Anlegen im Modal. Eine Maske
// schreibt den Vertrag samt seiner Zahlung; die Planung liest sie als Zahlungsregel.

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  hauptkategorie,
  RHYTHMUS_MONATE,
  type Charakter,
  type IstBuchung,
  type Rhythmus,
  type Vertrag,
  type Vertragskandidat,
  type Vertragssicht,
  type Vertragszahlungen,
  type Zahlungsregel,
  type Zuordnungsvorschlaege,
  type Zuordnungsvorschlag,
} from "../../../application";
import {
  vertraege as vertraegeLaden,
  vertragLoeschen,
  vertragszahlungen,
  vertragZuordnenVonHand,
  vertragsvorschlagIgnorieren,
  zuordnungsvorschlaege,
} from "../../dienstzugang";
import { useSeitenweise } from "../bausteine/useSeitenweise";
import { WeitereLaden } from "../bausteine/WeitereLaden";
import { Button, Card, DataTable, KPIStat, Pill } from "../bausteine";
import { Auswahl } from "../bausteine/Auswahl";
import type { DataColumn } from "../bausteine/DataTable";
import { PageHead } from "../bausteine/PageHead";
import { geldFarbe, geldTon, warnTon } from "../bausteine/geldFarbe";
import { IconButton } from "../bausteine/IconButton";
import { VertragModal } from "./VertragModal";
import {
  formularAusKandidat,
  formularAusVertrag,
  leeresFormular,
  type VertragFormular,
} from "./vertragFormular";
import { useDatum, useGeld } from "../bausteine/einstellungenKontext";
import { useLoeschfrage } from "../bausteine/Loeschfrage";
import { Umschalter } from "../bausteine/Umschalter";
import { ErkennungsDialog } from "./ErkennungsDialog";
import { LeererZustand } from "../bausteine/LeererZustand";
import type { ScreenId } from "../bausteine/AppShell";

/** Stabil leer, damit die abgeleiteten Werte nicht bei jedem Render neu entstehen. */
const LEERE_NAMEN: ReadonlyMap<string, string> = new Map();
const LEERE_KENNZAHLEN = { laufend: 0, fixkostenJeMonat: 0, einnahmenJeMonat: 0, nachPflichten: 0, baldKuendbar: 0, ruecklage: 0 } as const;

/**
 * Wie viele Zahlungen bzw. Kandidaten unter einer Vertragszeile auf einmal kommen. Die
 * Tabellen blätterten bis 2026-12-07 selbst in Seiten von 15 und 10 über die ganze Liste,
 * die die Sicht mitbrachte; jetzt holt „Weitere laden" den nächsten Ausschnitt.
 */
const ZAHLUNGEN_SEITE = 25;
const KANDIDATEN_SEITE = 10;

/** Die Turnus-Ansicht zeigt je Rhythmus eine Gruppe — in dieser Reihenfolge. */
const RHYTHMEN: Rhythmus[] = ["monatlich", "quartalsweise", "halbjaehrlich", "jaehrlich"];
/**
 * Vier Blicke auf dieselben Verträge. „liste" zeigt alle nach Betrag, „faelligkeit"
 * stellt vor, was als Nächstes abgeht, „turnus" gruppiert nach Takt — dort steht auch,
 * was die nicht-monatlichen Verträge im Monat kosten, obwohl sie nicht abgehen —, und
 * „kategorie" beantwortet, WOFÜR die festen Kosten draufgehen.
 *
 * Die Tabellen sind bewusst NICHT sortierbar: eine angeklickte Spalte überschreibt genau
 * die Ordnung, die die gewählte Ansicht ausmacht — wer in „faelligkeit" nach Anbieter
 * sortiert, sieht dieselbe Tabelle wie in „liste" und hat den Umschalter entwertet.
 * Innerhalb einer Ansicht steht die Reihenfolge fest: nach Betrag, groß nach klein
 * (in „faelligkeit" nach Termin — das IST dort die Aussage).
 */
type Ansicht = "liste" | "faelligkeit" | "turnus" | "kategorie";
const ANSICHTEN: Ansicht[] = ["liste", "faelligkeit", "turnus", "kategorie"];

/** Die Arten in Anzeigereihenfolge — dieselbe wie in der Anlege-Maske. */
const ARTEN: readonly NonNullable<Vertrag["art"]>[] = ["abo", "dauervertrag", "umbuchung"];
type ArtFilter = NonNullable<Vertrag["art"]> | "alle";
/** Ein Vertrag ohne Art ist ein Abo — dieselbe Lesart wie in Maske und Persistenz. */
const artVon = (v: Vertrag) => v.art ?? "abo";
const CHARAKTER_PILL: Record<Charakter, "aufwand" | "ertrag" | "um"> = {
  Aufwand: "aufwand",
  Ertrag: "ertrag",
  Umschichtung: "um",
};

function heuteIso(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

/**
 * `onNavigate` ist freiwillig: der leere Bereich führt damit in den Import. Ohne Shell
 * (Tests) steht dort nur der Knopf zum Anlegen.
 */
export function VertraegeScreen({ onNavigate }: { onNavigate?: (id: ScreenId) => void } = {}) {
  const loeschfrage = useLoeschfrage();
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const heute = useMemo(heuteIso, []);
  const [sicht, setSicht] = useState<Vertragssicht | null>(null);
  const [ansicht, setAnsicht] = useState<Ansicht>("liste");
  /** Welcher Vertrag seine zugeordneten Zahlungen zeigt — aufgeklappt unter der Tabelle. */
  const [zahlungenVon, setZahlungenVon] = useState<string | null>(null);
  // Die Zahlungen stehen UNTER der Tabelle — bei einer langen Liste ausserhalb des Bildes.
  // Ohne das Scrollen sah der Klick aus, als täte er nichts.
  const zahlungenRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (zahlungenVon) zahlungenRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [zahlungenVon]);

  /**
   * Die offene Maske: `start` ist ihr Anfangszustand, `editId` unterscheidet Ändern von
   * Anlegen. Der Formularzustand selbst liegt in `VertragModal` — der Screen gibt nur
   * die Vorbelegung hinein und erfährt, wenn gespeichert wurde.
   */
  const [maske, setMaske] = useState<{ editId: string | null; start: VertragFormular } | null>(null);
  /** Der Vorschlag, dessen Erkennung gerade aufgeschlagen ist. */
  const [befund, setBefund] = useState<Vertragskandidat | null>(null);
  /** Der Vertrag, dessen Erkennungsregel gerade bearbeitet wird. */

  // EIN Ladevorgang, EIN setState. Die Sicht liest nur: Erkennungen und Zuordnungen hat
  // schon der letzte Schreibweg auf Stand gebracht (`vertraegePflegen`, seit 2026-12-07).
  async function laden() {
    setSicht(await vertraegeLaden(heute));
  }
  useEffect(() => {
    laden();
  }, []);

  /**
   * Die Zahlungen und die Kandidaten des aufgeklappten Vertrags, je seitenweise. Bis
   * 2026-12-07 trug jede Vertragszeile beide Listen ganz mit, für jeden Vertrag, auch wenn
   * keiner aufging.
   */
  const zahlungen = useSeitenweise<IstBuchung, Vertragszahlungen>(
    zahlungenVon ? (seite) => vertragszahlungen(zahlungenVon, seite) : null,
    { schluessel: zahlungenVon ?? "", filter: [], anzahl: ZAHLUNGEN_SEITE, zeilenId: (b) => b.id },
  );
  const kandidaten = useSeitenweise<Zuordnungsvorschlag, Zuordnungsvorschlaege>(
    zahlungenVon ? (seite) => zuordnungsvorschlaege(zahlungenVon, seite) : null,
    { schluessel: zahlungenVon ?? "", filter: [], anzahl: KANDIDATEN_SEITE, zeilenId: (k) => k.buchung.id },
  );

  /** Nach einer Änderung: die Sicht und, was aufgeklappt ist, so weit wie geladen. */
  async function allesNeu() {
    await Promise.all([laden(), zahlungen.neuLaden(), kandidaten.neuLaden()]);
  }

  const zeilen = sicht?.zeilen ?? [];
  const alleVertraege = useMemo(() => zeilen.map((z) => z.vertrag), [zeilen]);
  /**
   * Der Filter nach Art wirkt NUR auf die Liste, nicht auf die Kennzahlen darüber. Die
   * kommen fertig aus `vertraegeLaden` und gelten dem ganzen Bestand; sie hier für eine
   * Teilmenge nachzurechnen hiesse, in der Oberfläche zu rechnen. Wer „was kosten mich
   * meine Abos" wissen will, liest es am Kopf der Turnus- oder Kategoriegruppen, und die
   * rechnen über das, was der Filter übrig lässt.
   */
  const [artFilter, setArtFilter] = useState<ArtFilter>("alle");
  const summe = sicht?.kennzahlen ?? LEERE_KENNZAHLEN;
  const zeileZu = useMemo(() => new Map(zeilen.map((z) => [z.vertrag.id, z])), [zeilen]);
  /** Nur die Arten, die im Bestand vorkommen — ein Filter auf Leeres ist eine Sackgasse. */
  const vorhandeneArten = useMemo(() => ARTEN.filter((a) => alleVertraege.some((v) => artVon(v) === a)), [alleVertraege]);
  /**
   * Was tatsächlich gilt. Verschwindet die gewählte Art aus dem Bestand (der letzte
   * Vertrag gelöscht oder umgestellt), fällt der Filter auf „alle" zurück — sonst stünde
   * eine leere Liste da, und bliebe nur EINE Art übrig, wäre auch die Auswahl weg, über
   * die man herauskäme.
   */
  const wirksamerFilter: ArtFilter = artFilter !== "alle" && vorhandeneArten.includes(artFilter) ? artFilter : "alle";
  const gefiltert = useMemo(
    () => (wirksamerFilter === "alle" ? alleVertraege : alleVertraege.filter((v) => artVon(v) === wirksamerFilter)),
    [alleVertraege, wirksamerFilter],
  );
  /**
   * Laufende und beendete stehen getrennt (seit 2026-12-01). Bis dahin stand ein beendeter
   * Vertrag mit einer Pille zwischen den laufenden: er zählte in keiner Summe mehr, nahm
   * aber in jeder Ansicht seinen Platz nach Betrag ein — wer wissen wollte, was er gerade
   * zahlt, las über erledigte Zeilen hinweg. Entschieden wird am `status` der Sicht
   * (`vertragsstatus` im Kern): ein gekündigter Vertrag, dessen Ende noch aussteht, läuft
   * bis dahin und bleibt oben. Der Filter nach Art gilt für beide Teile.
   */
  const vertraege = useMemo(() => gefiltert.filter((v) => zeileZu.get(v.id)?.status !== "beendet"), [gefiltert, zeileZu]);
  /** Zuletzt beendet zuerst: was gerade erst ausgelaufen ist, sucht man am ehesten. */
  const beendete = useMemo(
    () =>
      gefiltert
        .filter((v) => zeileZu.get(v.id)?.status === "beendet")
        .sort((a, b) => (b.ende ?? "").localeCompare(a.ende ?? "")),
    [gefiltert, zeileZu],
  );
  const kategorien = sicht?.kategorien ?? [];
  const vorschlaege = sicht?.vorschlaege ?? [];
  const personName = sicht?.personNamen ?? LEERE_NAMEN;
  const zahlungsdetail = zahlungenVon ? zeileZu.get(zahlungenVon) : undefined;

  /** Übernimmt einen Vorschlag in die Anlege-Maske — bestätigt wird dort. */
  function vorschlagUebernehmen(k: Vertragskandidat) {
    setMaske({ editId: null, start: formularAusKandidat(k, heute, geld) });
  }

  /**
   * Einen Kandidaten entscheiden: `vertragId` ordnet zu, `null` sagt „gehört zu keinem
   * Vertrag". Beides ist eine Handentscheidung (Herkunft `manuell`) und überlebt jeden
   * Abgleich — und beides nimmt die Zeile aus der Liste, weil über sie entschieden ist.
   * Danach neu laden: die Zahl in der Tabelle, die Zahlungsliste und die Kandidaten der
   * ANDEREN Verträge hängen alle an derselben Buchung.
   */
  async function kandidatEntscheiden(k: Zuordnungsvorschlag, vertragId: string | null) {
    await vertragZuordnenVonHand(k.buchung.id, vertragId);
    await allesNeu();
  }

  async function vorschlagVerwerfen(k: Vertragskandidat) {
    await vertragsvorschlagIgnorieren(k.schluessel);
    await laden();
  }

  const regelZuVertrag = useMemo(() => {
    const m = new Map<string, Zahlungsregel>();
    for (const z of zeilen) if (z.regel) m.set(z.vertrag.id, z.regel);
    return m;
  }, [zeilen]);

  /**
   * Die Spalten der Vertragstabelle. Als Funktion, weil die Turnus-Ansicht je Gruppe
   * eine eigene Tabelle zeigt und nur dort die Rücklagen-Spalte trägt — innerhalb einer
   * Gruppe steht der Rhythmus fest, also ist die Spalte dort auch vergleichbar.
   */
  /**
   * Ein Klick auf eine Zeile zeigt die Zahlungen, die der Abgleich diesem Vertrag
   * zugeordnet hat. Die Spalte daneben nennt nur ihre ANZAHL — die sagt „die Regel greift",
   * aber nicht WAS sie greift. Erst an der Liste sieht man den Fehlgriff: eine fremde
   * Zahlung an denselben Empfänger zählt genauso mit und macht aus einer falschen
   * Zuordnung eine gute Kennzahl. Der zweite Klick klappt wieder zu.
   */
  const zeileWaehlen = {
    onRowClick: (v: Vertrag) => setZahlungenVon(zahlungenVon === v.id ? null : v.id),
    istAktiv: (v: Vertrag) => v.id === zahlungenVon,
  };

  function spalten(mitRuecklage: boolean): DataColumn<Vertrag>[] {
    const s: DataColumn<Vertrag>[] = [
      {
        key: "anbieter",
        label: t("vertraege.spalteAnbieter"),
        // Schmal ist eine Zeile: wer (samt Pillen), wie viel, wann als Nächstes — dazu
        // die beiden Zeilenaktionen. Alles Übrige (Inhaber, Charakter, Rhythmus, Kündigung,
        // je Monat, Zahlungen, Rücklage) fällt schmal weg und ist in der Zeile und im
        // Dialog zum Bearbeiten erreichbar. Löschen bleibt in der Zeile: der Vertragsdialog
        // kennt es nicht, und ein Weg, den es schmal nicht gäbe, wäre eine Funktion weniger.
        schmal: "titel",
        // Nur der Dauervertrag bekommt eine Pille — er ist der Sonderfall. Eine Pille an
        // jeder Zeile („Abo") sagte nichts und kostete eine Spaltenbreite.
        render: (v) => (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            {/* Die ganze Zeile öffnet die Zahlungen, der Name zeigt es an (`DataTable`,
                Bezeichner) — dasselbe Muster wie in jeder Tabelle. */}
            <span className="zeilenname">{v.anbieter}</span>
            {v.art === "dauervertrag" && <Pill variant="neutral">{t("vertraege.artKurz.dauervertrag")}</Pill>}
            {v.art === "umbuchung" && <Pill variant="um">{t("vertraege.artKurz.umbuchung")}</Pill>}
            {/* Ein gekündigter Vertrag bleibt in der Liste, und das muss man ihm ansehen —
                sonst steht er da wie ein laufender, nur ohne Kündigungstermin. Neutral und
                nicht amber: es ist erledigt, nicht zu tun. */}
            {v.ende && zeileZu.get(v.id)?.status === "gekuendigt" && (
              <Pill variant="neutral">{t("vertraege.gekuendigtZum", { datum: datum.mitJahr(v.ende) })}</Pill>
            )}
            {/* Unter „Beendet" sagt die Karte schon, DASS er beendet ist — die Pille nennt,
                seit wann. */}
            {v.ende && zeileZu.get(v.id)?.status === "beendet" && (
              <Pill variant="neutral">{t("vertraege.beendetZum", { datum: datum.mitJahr(v.ende) })}</Pill>
            )}
          </span>
        ),
      },
      { key: "inhaber", label: t("vertraege.spalteInhaber"), render: (v) => (v.inhaberId ? personName.get(v.inhaberId) ?? "?" : "—") },
      {
        key: "charakter",
        label: t("vertraege.spalteCharakter"),
        render: (v) => {
          const r = regelZuVertrag.get(v.id);
          return r ? <Pill variant={CHARAKTER_PILL[r.charakter]}>{t(`charakter.${r.charakter}`)}</Pill> : "—";
        },
      },
      {
        key: "rhythmus",
        label: t("vertraege.spalteRhythmus"),
        render: (v) => {
          const r = regelZuVertrag.get(v.id);
          return r ? t(`vertraege.rhythmus.${r.rhythmus}`) : "—";
        },
      },
      {
        key: "naechste",
        label: t("vertraege.spalteNaechste"),
        schmal: "zweitzeile",
        // Ein Datum allein sagt nicht, WELCHES — links trägt eine Spalte sonst keinen Namen.
        zweitzeileName: true,
        render: (v) => zeileZu.get(v.id)?.naechsteZahlung ?? <span className="muted">—</span>,
      },
      {
        key: "kuendigung",
        label: t("vertraege.spalteKuendigenBis"),
        render: (v) => {
          const termin = zeileZu.get(v.id)?.kuendigungstermin ?? null;
          if (!termin) return <span className="muted">—</span>;
          const naht = zeileZu.get(v.id)?.kuendigungNaht ?? false;
          return (
            <span>
              {termin.kuendigenBis} {naht && <Pill variant="warn">{t("vertraege.bald")}</Pill>}
            </span>
          );
        },
      },
      {
        key: "betrag",
        label: `${t("vertraege.spalteBetrag")} ${geld.symbol}`,
        align: "right",
        schmal: "wert",
        render: (v) => {
          const r = regelZuVertrag.get(v.id);
          return r ? geld.format(r.betrag) : "—";
        },
      },
      {
        // Was der Vertrag den Monat KOSTET, neben dem, was bei Fälligkeit abgeht. Bei
        // monatlichem Takt dieselbe Zahl — sie steht trotzdem da, weil die Spalte sonst
        // Lücken hätte und sich nicht mehr von oben nach unten lesen liesse.
        key: "jeMonat",
        label: `${t("vertraege.spalteJeMonat")} ${geld.symbol}`,
        align: "right",
        render: (v) => {
          const wert = zeileZu.get(v.id)?.jeMonat ?? 0;
          return wert !== 0 ? geld.format(wert) : <span className="muted">—</span>;
        },
      },
      {
        // Greift die Erkennung? Eine Null heißt: die Regel findet nichts.
        key: "zahlungen",
        label: t("vertraege.spalteZugeordnet"),
        align: "right",
        render: (v) => {
          const n = zeileZu.get(v.id)?.zahlungen ?? 0;
          const moeglich = zeileZu.get(v.id)?.kandidaten ?? 0;
          return (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              {/* Dass es etwas zu bestätigen gibt, muss in der ZEILE stehen: die Liste
                  dazu liegt aufgeklappt unter der Tabelle, und wer nicht weiss, dass
                  dort etwas wartet, klappt nicht auf. */}
              {moeglich > 0 && <Pill variant="neutral">{t("vertraege.kandidaten.pille", { count: moeglich })}</Pill>}
              {n > 0 ? String(n) : <Pill variant="warn">{t("vertraege.keineZuordnung")}</Pill>}
            </span>
          );
        },
      },
    ];
    if (mitRuecklage) {
      s.push({
        key: "ruecklage",
        label: `${t("vertraege.spalteRuecklage")} ${geld.symbol}`,
        align: "right",
        render: (v) => {
          const wert = zeileZu.get(v.id)?.ruecklage ?? 0;
          return wert > 0 ? geld.format(wert) : <span className="muted">—</span>;
        },
      });
    }
    s.push(
      { key: "_e", label: "", align: "right", schmal: "zweitzeile", render: (v) => <IconButton icon="bearbeiten" label={t("vertraege.bearbeiten")} onClick={() => bearbeiten(v)} /> },
      {
        key: "_x",
        label: "",
        align: "right",
        schmal: "zweitzeile",
        render: (v) => (
          <IconButton
            icon="loeschen"
            ton="gefahr"
            label={t("vertraege.loeschen")}
            onClick={() => loeschfrage.stellen({
              // `v` IST der Vertrag, nicht die Zeile um ihn herum: die Tabelle bekommt
              // `vertraege` (= `zeilen.map(z => z.vertrag)`), und alles daneben schlägt
              // über `v.id` in `zeileZu` nach. Hier stand `v.vertrag.anbieter` — der
              // Zugriff warf beim Klick, der Bestätigungsdialog ging nie auf, und das
              // Löschen sah aus wie ein Knopf ohne Wirkung. `render: (row: any)` in
              // `DataTable.d.ts` hält den Typecheck davon fern; deshalb der Test unten.
              name: v.anbieter,
              // Die Kaskade ist hier echt und nicht klein: vertragLoeschen nimmt die
              // Zahlungsregel, die Erkennungsregel und JEDE Zuordnung mit — auch die von
              // Hand gesetzten. Wer das nicht weiss, verliert Handarbeit.
              folgen: t("vertraege.loeschenFolgen"),
              ausfuehren: async () => { await vertragLoeschen(v.id); await allesNeu(); },
            })}
          />
        ),
      },
    );
    return s;
  }

  /**
   * Die Grundordnung: großer Betrag zuerst. Verglichen wird der BETRAG, nicht sein
   * Vorzeichen — sonst stünden alle Einnahmen vor allen Ausgaben, und die Frage „was
   * kostet am meisten?" wäre nur noch am Ende der Liste zu beantworten. Verträge ohne
   * Regel tragen keinen Betrag und fallen ans Ende.
   */
  function betragsRang(v: Vertrag): number {
    const r = regelZuVertrag.get(v.id);
    return r ? Math.abs(r.betrag) : -1;
  }
  const nachBetrag = useMemo(
    () => [...vertraege].sort((a, b) => betragsRang(b) - betragsRang(a)),
    [vertraege, regelZuVertrag],
  );

  /** Nach nächster Fälligkeit aufsteigend; Verträge ohne Termin ans Ende. */
  const nachFaelligkeit = useMemo(
    () =>
      [...vertraege].sort((a, b) =>
        (zeileZu.get(a.id)?.naechsteZahlung ?? "9999-12-31").localeCompare(
          zeileZu.get(b.id)?.naechsteZahlung ?? "9999-12-31",
        ),
      ),
    [vertraege, zeileZu],
  );

  /** Betrag mit Vorzeichen und Währungssymbol — die Schreibweise der Gruppenköpfe. */
  function betragText(cent: number): string {
    return `${geld.format(Math.round(cent), { mitVorzeichen: true })} ${geld.symbol}`;
  }
  /** Die Regeln der Verträge einer Gruppe (Verträge ohne Regel fallen raus). */
  function regelnVon(vs: Vertrag[]): Zahlungsregel[] {
    // Die Gruppen bekommen nur laufende Verträge (`vertraege`) — dieselbe Grenze wie bei
    // den Kennzahlen oben (`vertraegeLaden`): eine Gruppensumme, die einen beendeten
    // Vertrag mitzählt, widerspräche der Zahl darüber.
    return vs.map((v) => regelZuVertrag.get(v.id)).filter((r): r is Zahlungsregel => !!r);
  }

  /**
   * Gruppen der Turnus-Ansicht: je Rhythmus eine, zuletzt die Verträge ohne Zahlung.
   *
   * Der Kopf nennt zwei VERSCHIEDENE Zahlen: was in der Gruppe je Fälligkeit abgeht
   * (die Summe — bei „jährlich" der Jahresbetrag) und was das im Monat ausmacht. Vorher
   * standen dort der Monatsanteil und der Rücklagenbedarf, und die sind bei einer reinen
   * Abflussgruppe derselbe Wert: zweimal „pro Monat" mit identischem Betrag. Der
   * Rücklagenbedarf steht weiterhin in der Tabellenspalte und in der KPI oben.
   * Bei monatlichem Takt sind Summe und Monatsanteil ohnehin dasselbe — dort nur eine Zahl.
   */
  const turnusGruppen = useMemo(() => {
    const gruppen = RHYTHMEN.map((r) => {
      // Auch hier Betrag groß nach klein — innerhalb einer Turnus-Gruppe ist das die
      // einzige Ordnung, die etwas aussagt: der Takt ist ja schon gleich.
      const drin = vertraege
        .filter((v) => regelZuVertrag.get(v.id)?.rhythmus === r)
        .sort((a, b) => betragsRang(b) - betragsRang(a));
      const monate = RHYTHMUS_MONATE[r];
      const summe = regelnVon(drin).reduce((s, x) => s + x.betrag, 0);
      return {
        key: r as string,
        titel: t(`vertraege.rhythmus.${r}`),
        mitRuecklage: monate > 1,
        vertraege: drin,
        meta:
          monate > 1
            ? t("vertraege.gruppeMetaTurnus", {
                count: drin.length,
                summe: betragText(summe),
                proMonat: betragText(summe / monate),
              })
            : t("vertraege.gruppeMeta", { count: drin.length, betrag: betragText(summe) }),
      };
    });
    const ohne = vertraege.filter((v) => !regelZuVertrag.get(v.id));
    if (ohne.length) {
      gruppen.push({
        key: "ohne",
        titel: t("vertraege.gruppeOhneRegel"),
        mitRuecklage: false,
        vertraege: ohne,
        meta: t("vertraege.gruppeMetaOhne", { count: ohne.length }),
      });
    }
    return gruppen.filter((g) => g.vertraege.length > 0);
  }, [vertraege, regelZuVertrag, geld, t]);

  /**
   * Gruppen der Kategorie-Ansicht. Beantwortet die Frage, die weder Liste noch Turnus
   * beantworten: WOFÜR gehen die festen Kosten drauf? Ein Blick auf „Wohnen 1.240 €,
   * Versicherungen 210 €" sagt mehr über den Haushalt als dieselben Verträge nach
   * Abbuchungstakt sortiert.
   *
   * Gruppiert wird über die Kategorie der REGEL, nicht des Vertrags — der Vertrag trägt
   * keine; die Kategorie ist eine Eigenschaft der Zahlung. Und über deren HAUPTkategorie,
   * nicht über die gebuchte Unterkategorie: gebucht wird auf „Strom", „Gas", „Wasser",
   * und drei Gruppen mit je einem Vertrag beantworten die Frage „wofür geht das Geld?"
   * schlechter als eine Gruppe „Wohnen". Dieselbe Rollup-Regel, nach der auch Budgets
   * und Budgetvorschläge rechnen.
   *
   * Die Rücklagen-Spalte hängt hier daran, ob überhaupt ein nicht-monatlicher Vertrag in
   * der Gruppe steckt: anders als beim Turnus ist der Takt innerhalb einer Kategorie
   * gemischt. Aus demselben Grund nennt der Kopf Monats- UND Jahressumme statt einer
   * Summe „je Fälligkeit" — die gäbe es hier gar nicht, die Fälligkeiten sind gemischt.
   */
  const kategorieGruppen = useMemo(() => {
    const nachId = new Map<string, Vertrag[]>();
    const titelVon = new Map<string, string>();
    for (const v of vertraege) {
      const kategorieId = regelZuVertrag.get(v.id)?.kategorieId;
      const haupt = kategorieId ? hauptkategorie(kategorien, kategorieId) : undefined;
      const id = haupt?.id ?? "__ohne";
      if (haupt) titelVon.set(id, haupt.name);
      const liste = nachId.get(id);
      if (liste) liste.push(v);
      else nachId.set(id, [v]);
    }
    /** Was die Gruppe im Monat kostet — danach ordnen sich die Gruppen. */
    const proMonat = (vs: Vertrag[]) =>
      regelnVon(vs).reduce((sum, r) => sum + r.betrag / RHYTHMUS_MONATE[r.rhythmus], 0);

    return [...nachId.entries()]
      .map(([id, vs]) => {
        const monat = proMonat(vs);
        return {
          key: id,
          titel: titelVon.get(id) ?? t("vertraege.gruppeOhneKategorie"),
          mitRuecklage: regelnVon(vs).some((r) => RHYTHMUS_MONATE[r.rhythmus] > 1),
          vertraege: [...vs].sort((a, b) => betragsRang(b) - betragsRang(a)),
          meta: t("vertraege.gruppeMetaKategorie", {
            count: vs.length,
            proMonat: betragText(monat),
            proJahr: betragText(monat * 12),
          }),
          gewicht: Math.abs(monat),
          // „ohne Kategorie" ganz nach hinten: es ist keine Kategorie, sondern ihr Fehlen.
          ohne: id === "__ohne",
        };
      })
      .sort((a, b) => (a.ohne !== b.ohne ? (a.ohne ? 1 : -1) : b.gewicht - a.gewicht));
  }, [vertraege, regelZuVertrag, kategorien, geld, t]);

  function neu() {
    setMaske({ editId: null, start: leeresFormular(heute) });
  }
  function bearbeiten(v: Vertrag) {
    setMaske({ editId: v.id, start: formularAusVertrag(v, regelZuVertrag.get(v.id), geld) });
  }

  return (
    <div className="screen">
      <PageHead
        title={t("vertraege.titel")}
        subtitle={t("vertraege.untertitel")}
        action={
          <Button variant="primary" plus onClick={neu}>
            {t("vertraege.anlegen")}
          </Button>
        }
      />

      {alleVertraege.length > 0 && (
        <div className="kpis">
          <KPIStat size="chip" label={t("vertraege.kpiAnzahl")} value={String(summe.laufend)} />
          {/* Die erste Stufe der Ergebnisrechnung, über die Verträge als Plan: was sie
              kosten, was sie einbringen, was danach bleibt. Alle drei sind gerichtetes
              Geld, die Farbe kommt deshalb aus dem Vorzeichen (`geldTon`) — und das Wort
              für die dritte ist dasselbe wie in der Übersicht, weil es dieselbe Zahl
              meint. */}
          <KPIStat size="chip" label={t("vertraege.kpiFixkosten")} value={geld.format(summe.fixkostenJeMonat, { mitVorzeichen: true })} unit={geld.symbol} tone={geldTon(summe.fixkostenJeMonat)} />
          <KPIStat size="chip" label={t("vertraege.kpiEinnahmen")} value={geld.format(summe.einnahmenJeMonat, { mitVorzeichen: true })} unit={geld.symbol} tone={geldTon(summe.einnahmenJeMonat)} />
          <KPIStat size="chip" label={t("ergebnis.stufe.nachPflichten")} value={geld.format(summe.nachPflichten, { mitVorzeichen: true })} unit={geld.symbol} tone={geldTon(summe.nachPflichten)} />
          {summe.ruecklage > 0 && (
            // Ohne meta-Zeile: sie machte genau diese Karte eine Zeile höher als ihre
            // Nachbarn, und die Reihe stand sichtbar schief. Was sie erklärte, steht
            // jetzt im Label.
            <KPIStat size="chip" label={t("vertraege.kpiRuecklage")} value={geld.format(summe.ruecklage)} unit={geld.symbol} />
          )}
          {summe.baldKuendbar > 0 && <KPIStat size="chip" label={t("vertraege.kpiBald")} value={String(summe.baldKuendbar)} tone={warnTon(true)} />}
        </div>
      )}

      {vorschlaege.length > 0 && (
        <Card
          title={t("vertraege.vorschlaegeTitel")}
          subtitle={t("vertraege.vorschlaegeUntertitel", { count: vorschlaege.length })}
        >
          <p className="muted" style={{ fontSize: "var(--fs-sm)", maxWidth: 660, margin: "0 0 var(--sp-3)" }}>
            {t("vertraege.vorschlaegeHinweis")}
          </p>
          <DataTable
            sortable
            pageSize={10}
            columns={[
              { key: "anbieter", label: t("vertraege.spalteAnbieter"), schmal: "titel", render: (k: Vertragskandidat) => k.anbieter },
              {
                key: "charakter",
                label: t("vertraege.spalteCharakter"),
                sortValue: (k: Vertragskandidat) => k.charakter,
                render: (k: Vertragskandidat) => (
                  <Pill variant={CHARAKTER_PILL[k.charakter]}>{t(`charakter.${k.charakter}`)}</Pill>
                ),
              },
              { key: "rhythmus", label: t("vertraege.spalteRhythmus"), schmal: "zweitzeile", render: (k: Vertragskandidat) => t(`vertraege.rhythmus.${k.rhythmus}`) },
              {
                key: "betrag",
                label: `${t("vertraege.spalteBetrag")} ${geld.symbol}`,
                align: "right",
                // Schmal: wer, wie viel, wie oft und die drei Knöpfe. Charakter, Stabilität,
                // Anzahl und letzte Zahlung zeigt der Befund hinter „Details".
                schmal: "wert",
                sortValue: (k: Vertragskandidat) => k.betrag,
                render: (k: Vertragskandidat) => geld.format(k.betrag),
              },
              {
                // Die Stabilität sagt, wie ernst der vorgeschlagene Betrag zu nehmen ist:
                // 100 % = immer derselbe (Miete), 30 % = Mittelwert (Strom, Mobilfunk).
                key: "stabil",
                label: t("vertraege.spalteStabil"),
                align: "right",
                sortValue: (k: Vertragskandidat) => k.betragStabilitaet,
                render: (k: Vertragskandidat) =>
                  k.betragStabilitaet >= 0.8 ? (
                    <Pill variant="ok">{t("vertraege.betragFest")}</Pill>
                  ) : (
                    <Pill variant="neutral">{t("vertraege.betragSchwankt")}</Pill>
                  ),
              },
              { key: "anzahl", label: t("vertraege.spalteZahlungen"), align: "right", render: (k: Vertragskandidat) => String(k.anzahl) },
              { key: "letzte", label: t("vertraege.spalteLetzte"), render: (k: Vertragskandidat) => k.letzteZahlung },
              {
                key: "_r",
                label: "",
                align: "right",
                sortable: false,
                schmal: "zweitzeile",
                render: (k: Vertragskandidat) => (
                  <IconButton icon="details" label={t("vertraege.erkennung.aktion")} onClick={() => setBefund(k)} />
                ),
              },
              {
                key: "_u",
                label: "",
                align: "right",
                sortable: false,
                schmal: "zweitzeile",
                render: (k: Vertragskandidat) => (
                  <IconButton icon="uebernehmen" label={t("vertraege.vorschlagUebernehmen")} onClick={() => vorschlagUebernehmen(k)} />
                ),
              },
              {
                key: "_v",
                label: "",
                align: "right",
                sortable: false,
                schmal: "zweitzeile",
                render: (k: Vertragskandidat) => (
                  <IconButton icon="verwerfen" label={t("vertraege.vorschlagVerwerfen")} onClick={() => vorschlagVerwerfen(k)} />
                ),
              },
            ]}
            rows={[...vorschlaege]}
          />
        </Card>
      )}

      {alleVertraege.length === 0 ? (
        // Vor dem Laden nur der alte Satz: ob es Buchungen gibt, weiss erst die Sicht, und
        // sonst stünde einen Augenblick lang der falsche nächste Schritt da.
        !sicht ? (
          <Card>
            <div className="muted">{t("vertraege.leer")}</div>
          </Card>
        ) : (
        <Card>
          {/* Der nächste Schritt hängt daran, was es schon gibt: ohne Buchungen kann die
              Erkennung nichts finden, also erst der Import; mit Vorschlägen stehen die
              darüber, und der Satz zeigt dorthin, statt nur „anlegen" zu sagen. */}
          <LeererZustand
            kopf={t("vertraege.leer")}
            aktionen={
              <>
                {!sicht.hatBuchungen && onNavigate && (
                  <Button variant="primary" onClick={() => onNavigate("import")}>
                    {t("einrichtung.zuBereich", { bereich: t("shell.navImport") })}
                  </Button>
                )}
                <Button variant={sicht.hatBuchungen ? "primary" : undefined} plus onClick={neu}>
                  {t("vertraege.anlegen")}
                </Button>
              </>
            }
          >
            {t("vertraege.leerErklaerung")}{" "}
            {!sicht.hatBuchungen
              ? t("vertraege.leerOhneBuchungen")
              : vorschlaege.length > 0
                ? t("vertraege.leerMitVorschlaegen")
                : t("vertraege.leerOhneVorschlaege")}
          </LeererZustand>
        </Card>
        )
      ) : summe.laufend === 0 ? null : (
        /*
         * Nur mit laufenden Verträgen — gefragt wird der Bestand VOR dem Filter nach Art,
         * sonst nähme der Filter die Karte weg, in der er steht. Sind alle beendet, bleibt
         * die Karte „Beendet" darunter, und der Knopf zum Anlegen steht im Seitenkopf.
         *
         * EINE Card für alle vier Ansichten. Der Umschalter sitzt darin wie eine
         * Filterleiste (dieselbe Bauform wie im Kontenregister) — vorher stand er
         * außerhalb und die gruppierenden Ansichten sprengten die Fläche in eine Card je
         * Gruppe. Damit sah derselbe Bestand je nach Umschalterstellung aus wie ein
         * anderer Screen; die Gruppen sind aber eine Gliederung INNERHALB der Liste,
         * keine eigenständigen Bereiche.
         */
        <Card>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--sp-3)", flexWrap: "wrap", marginBottom: "var(--sp-3)" }}>
            <Umschalter
              label={t("vertraege.ansichtWahl")}
              optionen={ANSICHTEN.map((a) => ({ wert: a, text: t(`vertraege.ansicht.${a}`) }))}
              wert={ansicht}
              aufAendern={setAnsicht}
            />
            {/*
              Die Ordnung steht fest und ist nicht klickbar (siehe Ansicht-Doku oben) —
              also gehört sie hingeschrieben. Sonst sucht man die Sortierpfeile in den
              Spaltenköpfen und hält ihr Fehlen für einen Fehler.
            */}
            <span className="hinweis">{t(`vertraege.ordnung.${ansicht}`)}</span>
            {/* Erst ab zwei Arten: mit nur einer gäbe es zwischen „alle" und ihr nichts zu
                wählen. Rechts abgesetzt, weil er etwas anderes tut als der Umschalter
                links — der ordnet, dieser blendet aus. */}
            {vorhandeneArten.length > 1 && (
              <span className="tabellenfilter" style={{ marginLeft: "auto" }}>
                <Auswahl
                  ariaLabel={t("vertraege.artFilter")}
                  wert={wirksamerFilter}
                  aufAenderung={(w) => setArtFilter(w as ArtFilter)}
                  optionen={[
                    { wert: "alle", text: t("vertraege.artFilterAlle") },
                    ...vorhandeneArten.map((a) => ({ wert: a, text: t(`vertraege.artKurz.${a}`) })),
                  ]}
                />
              </span>
            )}
          </div>

          {ansicht === "turnus" || ansicht === "kategorie" ? (
            (ansicht === "turnus" ? turnusGruppen : kategorieGruppen).map((g, i) => (
              <div
                key={g.key}
                // Trennlinie statt Rahmen: die Gruppen liegen jetzt in EINER Fläche und
                // brauchen nur eine Naht, keine eigene Kante.
                style={i > 0 ? { borderTop: "1px solid var(--line)", marginTop: "var(--sp-5)", paddingTop: "var(--sp-5)" } : undefined}
              >
                <div style={{ fontSize: "var(--fs-title)", fontWeight: "var(--fw-bold)", letterSpacing: "var(--ls-h)" }}>{g.titel}</div>
                <div className="hinweis" style={{ margin: "3px 0 var(--sp-3)" }}>{g.meta}</div>
                <DataTable pageSize={25} columns={spalten(g.mitRuecklage)} rows={g.vertraege} {...zeileWaehlen} />
              </div>
            ))
          ) : (
            <DataTable
              // Ohne key bliebe beim Ansichtswechsel die aufgeschlagene Seite stehen —
              // Seite 3 von „liste" ist in „faelligkeit" ein anderer Ausschnitt.
              key={`${ansicht}·${wirksamerFilter}`}
              pageSize={25}
              columns={spalten(false)}
              rows={ansicht === "faelligkeit" ? nachFaelligkeit : nachBetrag}
              {...zeileWaehlen}
            />
          )}
        </Card>
      )}

      {/* Die beendeten Verträge: eigene Karte unter den laufenden, nur wenn es welche gibt.
          Eine Karte und kein Reiter, weil der Bereich keine Reiter hat und die Liste
          darüber ihre Ansicht schon über einen Umschalter wählt — ein zweites Bedienteil
          zum Umschalten daneben liesse offen, welches von beiden gerade gilt. Ohne
          Ansichten: nach Fälligkeit oder Turnus zu ordnen, was nicht mehr fällig wird,
          sagte nichts. Die Zeilen bleiben dieselben, samt Klick auf die Zahlungen —
          die Zuordnungen eines beendeten Vertrags sind der Grund, ihn zu behalten. */}
      {beendete.length > 0 && (
        <Card
          title={t("vertraege.beendeteTitel", { count: beendete.length })}
          subtitle={t("vertraege.beendeteUntertitel")}
        >
          <div data-testid="beendete-vertraege">
            <DataTable key={wirksamerFilter} pageSize={10} columns={spalten(false)} rows={beendete} {...zeileWaehlen} />
          </div>
        </Card>
      )}

      {/* Die Zahlungen des gewählten Vertrags. Sie stehen UNTER der Tabelle und nicht in
          einem Dialog: man vergleicht sie mit dem, was in der Zeile darüber steht — Betrag,
          Rhythmus, nächste Fälligkeit —, und ein Dialog verdeckte genau das. */}
      {zahlungsdetail && (
        <Card
          ref={zahlungenRef}
          style={{ marginTop: "var(--gap-card)" }}
          title={t("vertraege.zahlungenTitel", { anbieter: zahlungsdetail.vertrag.anbieter })}
        >
          {zahlungen.stand?.treffer === 0 && (
            <div className="hinweis">
              {t("vertraege.keineZahlungen")}
            </div>
          )}
          {zahlungen.stand && zahlungen.stand.treffer > 0 && (
            <>
            <DataTable
              sortable
              columns={[
                { key: "datum", label: t("konten.spalteDatum"), schmal: "titel" },
                {
                  key: "betrag",
                  label: `${t("konten.spalteBetrag")} ${geld.symbol}`,
                  align: "right" as const,
                  schmal: "wert",
                  render: (b: IstBuchung) => (
                    <span style={{ color: geldFarbe(b.betrag) }}>{geld.format(b.betrag)}</span>
                  ),
                },
                {
                  key: "charakter",
                  label: t("vertraege.spalteCharakter"),
                  schmal: "zweitzeile",
                  render: (b: IstBuchung) => t(`charakter.${b.charakter}`),
                },
              ]}
              rows={[...zahlungen.stand.zeilen]}
            />
            <WeitereLaden
              geladen={zahlungen.stand.zeilen.length}
              gesamt={zahlungen.stand.treffer}
              laedt={zahlungen.laedt}
              onLaden={zahlungen.weitereLaden}
            />
            </>
          )}

          {/* Was die Erkennungsregel NICHT gegriffen hat und trotzdem passen könnte. Es
              steht hier, direkt unter den zugeordneten Zahlungen, weil es dieselbe Frage
              von der anderen Seite ist: oben „was gehört dazu", hier „was fehlt noch".
              Die App fragt und ordnet nichts selbst zu — ein passender Betrag ist keine
              Aussage, bis jemand ihn bestätigt. */}
          {kandidaten.stand && kandidaten.stand.treffer > 0 && (
            <div data-testid="zuordnungskandidaten" style={{ borderTop: "1px solid var(--line)", marginTop: "var(--sp-5)", paddingTop: "var(--sp-5)" }}>
              <div style={{ fontSize: "var(--fs-title)", fontWeight: "var(--fw-bold)", letterSpacing: "var(--ls-h)" }}>
                {t("vertraege.kandidaten.titel")}
              </div>
              <p className="hinweis" style={{ maxWidth: 660, margin: "3px 0 var(--sp-3)" }}>
                {t("vertraege.kandidaten.hinweis")}
              </p>
              <DataTable
                columns={[
                  { key: "datum", label: t("konten.spalteDatum"), schmal: "zweitzeile", render: (k: Zuordnungsvorschlag) => k.buchung.datum },
                  {
                    key: "gegenpartei",
                    label: t("vertraege.kandidaten.spalteGegenpartei"),
                    schmal: "titel",
                    // Eine von Hand erfasste Buchung hat keinen Beleg; dann trägt die Notiz
                    // den Namen, unter dem man sie kennt.
                    render: (k: Zuordnungsvorschlag) => (
                      <span>
                        {k.gegenpartei || k.buchung.notiz || <span className="muted">—</span>}
                        {k.verwendungszweck && <span className="muted"> · {k.verwendungszweck}</span>}
                      </span>
                    ),
                  },
                  {
                    key: "betrag",
                    label: `${t("konten.spalteBetrag")} ${geld.symbol}`,
                    align: "right" as const,
                    schmal: "wert",
                    render: (k: Zuordnungsvorschlag) => (
                      <span style={{ color: geldFarbe(k.buchung.betrag) }}>{geld.format(k.buchung.betrag)}</span>
                    ),
                  },
                  {
                    key: "_z",
                    label: "",
                    align: "right" as const,
                    schmal: "zweitzeile",
                    render: (k: Zuordnungsvorschlag) => (
                      <IconButton
                        icon="uebernehmen"
                        label={t("vertraege.kandidaten.zuordnen")}
                        onClick={() => kandidatEntscheiden(k, zahlungsdetail.vertrag.id)}
                      />
                    ),
                  },
                  {
                    key: "_n",
                    label: "",
                    align: "right" as const,
                    render: (k: Zuordnungsvorschlag) => (
                      <IconButton
                        icon="verwerfen"
                        label={t("vertraege.kandidaten.keinVertrag")}
                        onClick={() => kandidatEntscheiden(k, null)}
                      />
                    ),
                  },
                ]}
                rows={[...kandidaten.stand.zeilen]}
              />
              <WeitereLaden
                geladen={kandidaten.stand.zeilen.length}
                gesamt={kandidaten.stand.treffer}
                laedt={kandidaten.laedt}
                onLaden={kandidaten.weitereLaden}
              />
            </div>
          )}
        </Card>
      )}

      {befund && <ErkennungsDialog kandidat={befund} onClose={() => setBefund(null)} />}

      {maske && (
        <VertragModal
          editId={maske.editId}
          start={maske.start}
          onClose={() => setMaske(null)}
          onSaved={async () => { setMaske(null); await allesNeu(); }}
        />
      )}
      {loeschfrage.dialog}

    </div>
  );
}
