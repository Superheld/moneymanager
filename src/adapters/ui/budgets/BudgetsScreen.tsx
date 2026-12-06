// Budgets — monatliche und die mit Übertrag.
//
// Ein Budget mit Übertrag ist das Budget für Unregelmässiges (Reparaturen): sein Rest
// verfällt nicht. Es ist ein Budget der Art `uebertrag` mit eigener Rechnung
// (`core/budgets/uebertrag.ts`, seit Migration 90). Bis Migration 81 hiess es
// „aufbauend", von 2026-11-15 bis 2026-11-30 stand es als Rücklage, die weiterläuft, im
// Bereich Rücklagen. Hier steht alles, was einen Betrag im Monat für eine Kategorie
// einplant; auf der Rücklagenseite stehen Sparziele und Wertverluste.
//
// Die Verschachtelung gilt weiter: ein Budget auf einer Unterkategorie nimmt dem Dach
// seinen Verbrauch weg (core/budget), eine Rücklage darunter ebenso. Damit man das SIEHT,
// ist die Liste seit 2026-11-29 keine Liste der Budgets mehr, sondern eine aller
// Ausgabenkategorien, und an jeder steht, welches Budget sie trägt (`KategorienListe`).
//
// Die Kennzahlen stehen als eigene Reihe ÜBER den Karten, nicht darin — wie auf der
// Übersicht. In der Karte konkurrierten sie mit der Tabelle um dieselbe Fläche.
//
// PILOT für ADR-0004: alle sichtbaren Strings über t()/<Trans>, alles Geld über useGeld().

import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  type Budgetbereich,
  type Budgetvorschlag,
  type Uebertragvorschlag,
  type IstBuchung,
} from "../../../application";
import {
  budgetbereich, budgetLoeschen, budgetvorschlagVerwerfen, uebertragvorschlaege, uebertragvorschlagVerwerfen,
} from "../../dienstzugang";
import { UebertragVorschlaege } from "./UebertragVorschlaege";
import { Button, Card, DataTable, KPIStat, Pill } from "../bausteine";
import { BuchungDetail } from "../bausteine/BuchungDetail";
import { BudgetVerlauf } from "./BudgetVerlauf";
import { BudgetbelegungKarte } from "./BudgetbelegungKarte";
import { BudgetDialog, type BudgetVorbelegung } from "./BudgetDialog";
import { KategorienListe, listenbudgetId, type Listenbudget } from "./KategorienListe";
import { IconButton, IconLeiste } from "../bausteine/IconButton";
import { betont } from "../bausteine/betonung";
import { PageHead } from "../bausteine/PageHead";
import { warnTon } from "../bausteine/geldFarbe";
import { useGeld } from "../bausteine/einstellungenKontext";
import { useLoeschfrage } from "../bausteine/Loeschfrage";
import { LeererZustand } from "../bausteine/LeererZustand";
import type { ScreenId } from "../bausteine/AppShell";

function heuteIso(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

/**
 * `onNavigate` ist freiwillig: der leere Bereich führt damit in den Import. Ohne Shell
 * (Tests) steht dort nur der Knopf zum Anlegen.
 */
export function BudgetsScreen({ onNavigate }: { onNavigate?: (id: ScreenId) => void } = {}) {
  const loeschfrage = useLoeschfrage();
  const { t } = useTranslation();
  const geld = useGeld();
  const heute = useMemo(heuteIso, []);

  const [bereich, setBereich] = useState<Budgetbereich | null>(null);
  /** Wofür sich ein Budget mit Übertrag lohnt (`UebertragVorschlaege`) — dieselbe Einstufung wie die Vorschläge darüber. */
  const [uebertragVorschlaege, setUebertragVorschlaege] = useState<readonly Uebertragvorschlag[]>([]);
  /**
   * Welches Budget seinen Verlauf zeigt — höchstens eines. Zwei aufgeklappte Charts
   * untereinander schöben die Liste aus dem Bild, von der man ausgegangen ist.
   */
  const [offenesBudget, setOffenesBudget] = useState<string | null>(null);
  /**
   * Die Buchung aus der Verbrauchsliste, die gerade im Dialog steht.
   *
   * Der Verlauf zeigt, WORAUS der Verbrauch eines Monats besteht — und das ist die
   * Stelle, an der eine falsch einsortierte Zeile auffällt. Von hier aus zu korrigieren
   * spart den Umweg über den Kontoauszug.
   */
  const [detail, setDetail] = useState<IstBuchung | null>(null);
  /**
   * Der Verlauf steht unter der ganzen Liste, nicht unter der geklickten Zeile — eine
   * Tabelle kann nichts zwischen zwei Zeilen einhängen. Bei sechs Budgets plus
   * Vorschlagskarte liegt er damit unter dem Sichtbaren, und wer klickt, sieht nichts
   * passieren und hält es für kaputt. Deshalb wird er beim Aufklappen herangeholt.
   */
  const verlaufRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    // `?.` auch am Aufruf: jsdom kennt `scrollIntoView` nicht, und ein Screen-Test soll
    // nicht an einer Bequemlichkeit scheitern.
    if (offenesBudget) verlaufRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [offenesBudget]);

  /** Auf- und zuklappen — von der Zeile wie vom Namen aus dieselbe Geste. */
  function verlaufUmschalten(id: string) {
    setOffenesBudget((cur) => (cur === id ? null : id));
  }

  /**
   * Der Dialog: `null` zu, `"neu"` zum Anlegen (mit Vorbelegung aus einem Vorschlag),
   * sonst die ID des bearbeiteten Budgets. Sein Zustand gehört ihm
   * (`BudgetDialog`); der aktuelle Stand wird bei jedem Render aus der Liste gesucht, damit
   * er nach dem Entfernen einer Version die neue Reihe zeigt.
   */
  const [dialog, setDialog] = useState<
    { neu: true; vorbelegung?: BudgetVorbelegung } | { neu: false; id: string } | null
  >(null);

  // EIN Ladevorgang, EIN setState: gestaffelte await/setState-Paare lassen abgeleitete
  // Werte kurz gegen leere Listen rechnen (ein Kategorie-Lookup meldet dann für einen
  // Render „ohne Kategorie").
  async function laden() {
    const [b, v] = await Promise.all([budgetbereich(heute), uebertragvorschlaege(heute)]);
    setBereich(b);
    setUebertragVorschlaege(v);
  }
  useEffect(() => {
    laden();
  }, []);

  /**
   * Die Liste in Baumordnung: ein Budget steht unter dem, in dem es liegt. Nur so ist
   * ablesbar, dass das Dach für alles AUSSER ihm gilt — sein Verbrauch zählt dort nicht.
   * Geordnet und gerechnet wird das in
   * `budgetstaende` (Anwendungsschicht), nicht hier.
   */
  const zeilen = bereich?.staende ?? [];
  const mitUebertrag = bereich?.uebertrag ?? [];
  /** Beide Sorten in einer Liste — für alles, was nur „ein Budget" braucht. */
  const alle = useMemo<Listenbudget[]>(
    () => [
      ...zeilen.map((stand): Listenbudget => ({ art: "monatlich", stand })),
      ...mitUebertrag.map((stand): Listenbudget => ({ art: "uebertrag", stand })),
    ],
    [zeilen, mitUebertrag],
  );
  const kategorien = bereich?.kategorien ?? [];
  const konten = bereich?.konten ?? [];
  const vorschlaege = bereich?.vorschlaege ?? [];
  /** Die Zeile, deren Verlauf offen ist — sie kann nach einem Löschen weg sein. */
  const offenesZeile = alle.find((b) => listenbudgetId(b) === offenesBudget);
  /** Das Budget, das der Dialog gerade bearbeitet, im aktuellen Stand. */
  const bearbeitet = dialog && !dialog.neu ? alle.find((b) => listenbudgetId(b) === dialog.id) ?? null : null;

  /**
   * Die Kennzahlen summieren über beide Sorten. Doppelt zählt dabei nichts: ein Dach gilt
   * für alles ausser dem, was darunter ein eigenes Budget hat, Betrag wie Verbrauch sind
   * getrennt.
   *
   * **Nur die Auslastung bleibt bei den monatlichen.** Sie fragt „wie viel vom Rahmen
   * dieses Monats ist weg"; der Übertrag eines Budgets für Reparaturen ist kein Rahmen
   * dieses Monats, und mit ihm im Nenner sähe jeder Monat entspannter aus, als er ist.
   */
  const summe = useMemo(() => {
    let proMonat = 0, rahmen = 0, verbraucht = 0, monatlichVerbraucht = 0;
    for (const z of zeilen) {
      rahmen += z.monat.verfuegbar;
      monatlichVerbraucht += z.monat.verbraucht;
    }
    for (const b of alle) {
      proMonat += b.stand.proMonat;
      verbraucht += b.stand.monat.verbraucht;
    }
    return {
      proMonat,
      verbraucht,
      // Bei null geklemmt: kam unterm Strich mehr zurück, als ausgegeben wurde, ist vom
      // Rahmen nichts weg — „−4 %" läse sich als Rechenfehler.
      auslastung: rahmen > 0 ? Math.max(0, Math.round((monatlichVerbraucht / rahmen) * 100)) : 0,
      ueberzogen: alle.filter((b) => b.stand.rest < 0).length,
    };
  }, [zeilen, alle]);

  const neu = () => setDialog({ neu: true });
  const bearbeiten = (b: Listenbudget) => setDialog({ neu: false, id: listenbudgetId(b) });

  /**
   * Übernimmt einen Vorschlag in die Anlege-Maske — bestätigt wird dort.
   *
   * Hier stehen nur Budgets. Eine Kategorie, in der zweimal im Jahr etwas passiert,
   * bekäme mit einem monatlichen Rahmen die falsche Zusage; ihr Vorschlag steht im
   * Bereich Rücklagen. Bis 2026-11-16 stand er hier mit der Art „Rücklage" und öffnete
   * den Dialog einer Rücklage — wer hier ein Budget erwartete, fand danach keins.
   */
  function vorschlagUebernehmen(v: Budgetvorschlag) {
    setDialog({ neu: true, vorbelegung: { kategorieId: v.kategorieId, betrag: v.vorschlag } });
  }

  async function vorschlagVerwerfen(v: Budgetvorschlag) {
    await budgetvorschlagVerwerfen(v.kategorieId);
    await laden();
  }

  return (
    <div className="screen">
      <PageHead
        title={t("budgets.titel")}
        subtitle={t("budgets.untertitel")}
        action={
          <Button variant="primary" plus onClick={neu}>
            {t("budgets.anlegen")}
          </Button>
        }
      />

      <p style={{ color: "var(--ink-2)", fontSize: "var(--fs-body)", lineHeight: 1.55, maxWidth: 660, margin: "0 0 var(--sp-3)" }}>
        <Trans i18nKey="budgets.erklaerung" components={betont} />
      </p>

      {/* Kennzahlen als eigene Reihe, nicht in der Karte — dieselbe Ordnung wie auf der
          Übersicht: erst die Zahlen, dann das, worüber sie sprechen. */}
      {alle.length > 0 && (
        <div className="kpis">
          <KPIStat size="chip" label={t("budgets.kpiAnzahl")} value={String(alle.length)} />
          <KPIStat size="chip" label={t("budgets.kpiProMonat")} value={geld.format(summe.proMonat)} unit={geld.symbol} />
          {/* Ein negativer Verbrauch ist ein Rückfluss. Unter „Verbraucht" läse sich auch
              ein Minusbetrag als ausgegeben — das Wort gewinnt gegen das Vorzeichen
              (`core/buchung/CLAUDE.md`). Also wechselt das Wort, und der Betrag steht
              ohne Vorzeichen da; `Math.abs` ist hier richtig, WEIL das Wort mitwandert. */}
          <KPIStat
            size="chip"
            label={t(summe.verbraucht < 0 ? "budgets.kpiZurueck" : "budgets.kpiVerbraucht")}
            value={geld.format(Math.abs(summe.verbraucht))}
            unit={geld.symbol}
          />
          <KPIStat size="chip" label={t("budgets.kpiAuslastung")} value={String(summe.auslastung)} unit="%" tone={warnTon(summe.auslastung > 100)} />
          {summe.ueberzogen > 0 && (
            <KPIStat size="chip" label={t("budgets.kpiUeberzogen")} value={String(summe.ueberzogen)} tone="warn" />
          )}
        </div>
      )}

      {alle.length === 0 ? (
        <Card title={t("budgets.abschnittListe")}>
          {/* Vor dem Laden nur der alte Satz: ob es Buchungen gibt, weiss erst die Sicht,
              und daran hängt der nächste Schritt — ohne Buchungen gibt es nichts, woraus
              sich ein Budget vorschlagen liesse, also zuerst der Import. */}
          {!bereich ? (
            <div className="muted">{t("budgets.leer")}</div>
          ) : (
            <LeererZustand
              kopf={t("budgets.leer")}
              aktionen={
                <>
                  {!bereich.hatBuchungen && onNavigate && (
                    <Button variant="primary" onClick={() => onNavigate("import")}>
                      {t("einrichtung.zuBereich", { bereich: t("shell.navImport") })}
                    </Button>
                  )}
                  <Button variant={bereich.hatBuchungen ? "primary" : undefined} plus onClick={neu}>
                    {t("budgets.anlegen")}
                  </Button>
                </>
              }
            >
              {t("budgets.leerErklaerung")}
              {!bereich.hatBuchungen
                ? ` ${t("budgets.leerOhneBuchungen")}`
                : vorschlaege.length + uebertragVorschlaege.length > 0
                  ? ` ${t("budgets.leerMitVorschlaegen")}`
                  : ""}
            </LeererZustand>
          )}
        </Card>
      ) : (
        <Card title={t("budgets.liste.titel")} subtitle={t("budgets.liste.hinweis")}>
          <KategorienListe
            zeilen={bereich?.kategoriezeilen ?? []}
            offen={offenesBudget}
            onZeile={(b) => verlaufUmschalten(listenbudgetId(b))}
            onBearbeiten={bearbeiten}
            onAnlegen={(kategorieId) => setDialog({ neu: true, vorbelegung: { kategorieId } })}
            onRuecklage={onNavigate ? () => onNavigate("ruecklagen") : undefined}
            onLoeschen={(b) => loeschfrage.stellen({
              name: b.art === "monatlich" ? b.stand.kategorieName : b.stand.name,
              folgen: t(b.art === "monatlich" ? "budgets.loeschenFolgen" : "budgets.loeschenFolgenUebertrag"),
              ausfuehren: async () => {
                await budgetLoeschen(b.stand.budget.id);
                await laden();
              },
            })}
          />
        </Card>
      )}

      {/* Der Verlauf NEBEN der Liste, nicht darin: die Liste steckt schon in einer Karte,
          und eine zweite darin wären zwei Rahmen um dieselbe Sache. Der `key` sorgt dafür,
          dass beim Wechsel auf ein anderes Budget die Monatsauswahl neu anfängt statt auf
          einem Index zu stehen, den die kürzere Reihe womöglich gar nicht hat. */}
      {bereich && offenesZeile && (
        <div ref={verlaufRef}>
        <BudgetVerlauf
          key={listenbudgetId(offenesZeile)}
          sicht={bereich.sicht}
          budget={offenesZeile}
          heute={heute}
          zeilenkontext={bereich.zeilenkontext}
          onSchliessen={() => setOffenesBudget(null)}
          onBuchung={setDetail}
        />
        </div>
      )}

      {/* Wo das Angesammelte der Budgets mit Übertrag liegt. Unter Liste und Verlauf:
          hier wird nachgesehen, nicht gearbeitet — aber vor den Vorschlägen, weil es um
          die eigenen Budgets geht. */}
      {bereich && <BudgetbelegungKarte sicht={bereich.belegung} />}

      {/*
        Die Vorschläge stehen UNTER der Liste, nicht darüber.

        Sie sind kein Einstieg, sondern ein Nachtrag: wer den Bereich öffnet, will
        sehen, was er sich vorgenommen hat, und nicht zuerst, was die App ihm
        vorschlägt. Über der Liste schob sich der Vorschlag bei jedem Besuch vor die
        eigenen Zahlen — und je mehr Kategorien sich bewegen, desto weiter rutschte
        das Eigentliche nach unten.

        Auch unter dem Verlauf und nicht zwischen ihm und der Liste: der Verlauf
        gehört an die Zeile, die ihn aufgeklappt hat (siehe dort).
      */}
      {vorschlaege.length > 0 && (
        <Card
          title={t("budgets.vorschlaegeTitel")}
          subtitle={t("budgets.vorschlaegeUntertitel", { count: vorschlaege.length })}
        >
          <p className="muted" style={{ fontSize: "var(--fs-sm)", maxWidth: 660, margin: "0 0 var(--sp-3)" }}>
            {t("budgets.vorschlaegeHinweis")}
          </p>
          <DataTable
            sortable
            pageSize={10}
            columns={[
              { key: "kategorie", label: t("budgets.spalteKategorie"), schmal: "titel", render: (v: Budgetvorschlag) => v.name },
              {
                key: "median",
                label: `${t("budgets.spalteBisher")} ${geld.symbol}`,
                align: "right",
                // Schmal: Kategorie, vorgeschlagener Betrag, darunter bisher, ob der Betrag
                // schwankt, und die Knöpfe. Die Zahl der Monate fällt weg.
                schmal: "zweitzeile",
                zweitzeileName: t("budgets.spalteBisher"),
                // OHNE die Vertragsraten: was ein Vertrag abbucht, steuert kein Budget, und
                // die Karte zeigt nur, wogegen eines zählte. Bis 2026-12-01 stand hier die
                // ganze Summe und daneben eine Spalte „davon Vertrag".
                sortValue: (v: Budgetvorschlag) => v.steuerbar,
                render: (v: Budgetvorschlag) => geld.format(v.steuerbar),
              },
              {
                key: "vorschlag",
                label: `${t("budgets.spalteVorschlag")} ${geld.symbol}`,
                align: "right",
                schmal: "wert",
                sortValue: (v: Budgetvorschlag) => v.vorschlag,
                render: (v: Budgetvorschlag) => <b>{geld.format(v.vorschlag)}</b>,
              },
              {
                // Sagt, wie oft der Rahmen reißen wird: ×1 = jeden Monat gleich,
                // ×23 = ein einzelner Monat war das Dreiundzwanzigfache.
                key: "schwankung",
                label: t("budgets.spalteSchwankung"),
                align: "right",
                schmal: "zweitzeile",
                sortValue: (v: Budgetvorschlag) => v.schwankung,
                render: (v: Budgetvorschlag) =>
                  v.schwankung <= 2 ? (
                    <Pill variant="ok">{t("budgets.stabil")}</Pill>
                  ) : (
                    <Pill variant="warn">{t("budgets.schwankend", { faktor: v.schwankung })}</Pill>
                  ),
              },
              { key: "monate", label: t("budgets.spalteMonate"), align: "right", render: (v: Budgetvorschlag) => String(v.monate) },
              {
                key: "_a",
                label: "",
                align: "right",
                sortable: false,
                schmal: "zweitzeile",
                render: (v: Budgetvorschlag) => (
                  <IconLeiste>
                    <IconButton icon="uebernehmen" label={t("budgets.vorschlagUebernehmen")} onClick={() => vorschlagUebernehmen(v)} />
                    <IconButton icon="verwerfen" label={t("budgets.vorschlagVerwerfen")} onClick={() => void vorschlagVerwerfen(v)} />
                  </IconLeiste>
                ),
              },
            ]}
            rows={[...vorschlaege]}
          />
        </Card>
      )}

      <UebertragVorschlaege
        vorschlaege={uebertragVorschlaege}
        onUebernehmen={(v) => setDialog({ neu: true, vorbelegung: { kategorieId: v.kategorieId, betrag: v.vorschlag, art: "uebertrag" } })}
        onVerwerfen={(v) => void uebertragvorschlagVerwerfen(v.kategorieId).then(laden)}
      />

      {dialog && (dialog.neu || bearbeitet) && (
        <BudgetDialog
          bearbeitet={bearbeitet}
          vorbelegung={dialog.neu ? dialog.vorbelegung : undefined}
          heute={heute}
          kategorien={kategorien}
          konten={konten}
          onClose={() => setDialog(null)}
          onGespeichert={async () => { setDialog(null); await laden(); }}
          onGeaendert={laden}
        />
      )}

      {/* Nach einer Änderung den ganzen Bereich neu rechnen: eine geänderte Kategorie
          verschiebt Geld zwischen Budgets, nicht nur innerhalb des offenen. */}
      {detail && (
        <BuchungDetail buchung={detail} onClose={() => setDetail(null)} onGeaendert={laden} />
      )}
      {loeschfrage.dialog}

    </div>
  );
}
