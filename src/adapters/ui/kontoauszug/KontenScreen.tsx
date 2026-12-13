// Konten (P3) — die kontozentrische Sicht. Oben alle Konten mit realem Stand; darunter
// das Register eines gewählten Kontos: Anfangsbestand → gebuchte Ist-Buchungen (laufender
// Saldo) → „heute" → geplante Buchungen der kommenden X Tage (abhakbar). Plus manuelle
// Buchung erfassen (ADR-0002 rev.: Bar dauerhaft, Bankkonten vorläufig bis Import).
//
// Das Register kommt seit 2026-12-07 seitenweise und neueste zuerst (`kontoauszug`),
// gefiltert am Ort der Daten; die Kontoliste (`konten`) trägt keine Buchung mehr. Warum,
// steht in `../CLAUDE.md` unter „Der Kontoauszug steht in zwei Karten". Seit Leitung 10
// trägt sie nur, was die Liste zeigt: Vormerkungen und Depot des GEWÄHLTEN Kontos kommen aus
// `kontodetail`, der Kategorienbaum einmal beim Öffnen aus `kategorienliste`.
//
// i18n + Mehrwährung (ADR-0004): alle sichtbaren Strings über t()/<Trans>, alles Geld über
// useGeld() (Parse bei Eingabe, Format + Symbol bei Anzeige).

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  buchungslisteBetroffen,
  betrifft,
  istGeteilt,
  type Abhaengigkeit,
  type Aenderungsbereich,
  type Aenderungsmeldung,
  type Dublettenvergleich,
  type IstBuchung,
  type Kategorie,
  type Belegungssicht,
  type Kontensicht,
  type Kontoauszugsseite,
  type Kontoauszugszeilen,
  type Registerzeile,
  type Vertrag,
} from "../../../application";
import {
  buchungenSammelbearbeiten,
  dublettenvergleich,
  kategorienliste,
  kontobelegung,
  konten as kontenLaden,
  kontodetail,
  kontoauszug,
  kontoauszugzeilen,
  letztesKonto,
  letztesKontoMerken,
  pruefmarkerSetzen,
  vertragsliste,
} from "../../dienstzugang";
import type { ScreenId } from "../bausteine/AppShell";
import { Button, Card, DataTable, Pill } from "../bausteine";
import { EinordnungsPillen, einordnungsText } from "./EinordnungsPillen";
import { VormerkungsBlock } from "./VormerkungsBlock";
import { UmbuchungModal } from "./UmbuchungModal";
import { useRegisterfilter } from "./useRegisterfilter";
import { useSammelauswahl } from "../bausteine/useSammelauswahl";
import { BuchungDetail } from "../bausteine/BuchungDetail";
import { DublettenVergleich } from "./DublettenVergleich";
import { SammelDialog } from "./SammelDialog";
import { AbrufDialog } from "../bausteine/AbrufDialog";
import { DepotAuszug } from "./DepotAuszug";
import { BelegungKarte } from "./BelegungKarte";
import { Auswahl } from "../bausteine/Auswahl";
import { CategoryPicker } from "../bausteine/CategoryPicker";
import { PageHead } from "../bausteine/PageHead";
import { LeererZustand } from "../bausteine/LeererZustand";
import { AbrufKnopf } from "../bausteine/AbrufKnopf";
import { IconButton } from "../bausteine/IconButton";
import { useDatum, useGeld, fehlerNachricht } from "../bausteine/einstellungenKontext";
import { geldFarbe } from "../bausteine/geldFarbe";
import { Kaestchen } from "../bausteine/Kaestchen";
import { Umschalter } from "../bausteine/Umschalter";
import { Toggle } from "@base-ui/react/toggle";
import { Button as BaseButton } from "@base-ui/react/button";
import { fehlerMelden } from "../bausteine/Meldungen";
import { useSchmal } from "../bausteine/useSchmal";
import { SchmalKlappblock } from "../bausteine/SchmalKlappblock";
import { useSeitenweise } from "../bausteine/useSeitenweise";
import { WeitereLaden } from "../bausteine/WeitereLaden";
import { useNachladen } from "../bausteine/useNachladen";
import { useAenderung } from "../bausteine/aenderungen";

/** Stabil leer, damit die abgeleiteten Werte nicht bei jedem Render neu entstehen. */
const KEINE_ZEILEN: readonly Registerzeile[] = [];

// Wovon die Teile dieses Bildschirms abhängen — gegen die Änderungsmeldung jedes
// Schreibaufrufs gehalten (`useAenderung`), statt nach jeder Handlung alles neu zu holen.
//
// - Die Kontoliste zeigt Stände: sie hängt an Betrag, Datum und Konto jeder Buchung (`lage`),
//   am Anfangsbestand und an dem, was Abruf und Depot dazuschreiben. Eine Kategorie lässt sie
//   stehen.
// - Die Belegung rechnet, wem das Geld gehört: dafür zählt auch die Einordnung — Kategorie,
//   Vertrag, Rücklage einer Buchung —, und was Rücklagen, Budgets und Verträge selbst sind.
// - Die Vertragsliste steht in der Sammelbearbeitung zur Auswahl.
// - Der Auszug zeigt an jeder Zeile Namen von Kategorie und Vertrag und die Einordnung: ändert
//   sich einer dieser Bereiche, kann jede Zeile anders aussehen.
const KONTEN_HAENGEN_AN: Abhaengigkeit = { buchungen: { konten: "alle", ab: "lage" }, bereiche: ["konten", "fints", "depot"] };
const BELEGUNG_HAENGT_AN: Abhaengigkeit = {
  buchungen: { konten: "alle", ab: "einordnung" },
  bereiche: ["konten", "kategorien", "vertraege", "ruecklagen", "budgets"],
};
const VERTRAEGE_HAENGEN_AN: Abhaengigkeit = { bereiche: ["vertraege"] };
const AUSZUG_HAENGT_AN: readonly Aenderungsbereich[] = ["konten", "kategorien", "vertraege", "ruecklagen", "budgets"];

const ART_OPTS = [
  { v: "alle", k: "konten.artAlle" },
  { v: "einnahmen", k: "konten.artEinnahmen" },
  { v: "ausgaben", k: "konten.artAusgaben" },
  { v: "umbuchung", k: "konten.artUmbuchung" },
] as const;

function heuteIso(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}
export function KontenScreen({ onNavigate }: { onNavigate: (id: ScreenId) => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  // MIT Jahr. Ohne es liest sich eine Liste, die über den Jahreswechsel reicht, als wäre
  // alles aus demselben Jahr; im Register stehen alle Buchungen eines Kontos.
  const datum = useDatum();
  const heute = useMemo(heuteIso, []);
  const [sicht, setSicht] = useState<Kontensicht | null>(null);
  const [aktivId, setAktivIdRoh] = useState("");
  /** Das Paar, das gerade nebeneinander liegt — beide Seiten und der Grund. */
  const [vergleich, setVergleich] = useState<Dublettenvergleich | null>(null);
  const [buchenOffen, setBuchenOffen] = useState(false);
  const [umbuchenOffen, setUmbuchenOffen] = useState(false);
  const [editBuchung, setEditBuchung] = useState<IstBuchung | null>(null);
  /** Die Sammelbearbeitung (Dialog) über die markierten Zeilen — siehe `useSammelauswahl`. */
  const [sammelOffen, setSammelOffen] = useState(false);
  const [vertraege, setVertraege] = useState<Vertrag[]>([]);
  /** Der Kategorienbaum — einmal beim Öffnen, keine Änderung hier verändert ihn. */
  const [kategorien, setKategorien] = useState<readonly Kategorie[]>([]);
  const [abruf, setAbruf] = useState(false);
  /** Wem das Geld auf jedem Konto gehört — aus derselben Rechnung wie die Rücklagen-Deckung. */
  const [belegung, setBelegung] = useState<Belegungssicht | null>(null);
  /** Der Abgleich des Anfangsbestands — ein Eingriff, deshalb mit Vorschau. */
  const [fehler, setFehler] = useState<string | null>(null);

  /**
   * Setzt das aktive Konto und merkt es sich fuer den naechsten Besuch des Bereichs.
   *
   * Das Merken laeuft nebenher und ohne auf sein Ende zu warten: es entscheidet nichts,
   * und ein Klick, der auf einen Schreibvorgang wartet, faende sich langsam an. Geht es
   * schief, steht beim naechsten Mal das erste Konto da — dasselbe wie vorher.
   */
  function setAktivId(id: string) {
    setAktivIdRoh(id);
    if (id) void letztesKontoMerken(id).catch(() => {});
  }

  // EIN Ladevorgang, EIN setState für die Kontoliste. Das Gebuchte kommt getrennt und
  // fertig (`kontoauszug`): Name, Kategorie und Einordnung stehen schon an der Zeile, es
  // gibt nichts mehr, das kurz gegen eine leere Liste rechnen könnte.
  //
  // Nur beim Öffnen; danach fragt jeder Teil für sich neu, wenn eine Änderungsmeldung ihn
  // betrifft (`nachMeldung` unten).
  async function oeffnen() {
    // Zusammen laden: die Vertragsliste steht in der Sammelbearbeitung neben den
    // Kategorien, und gestaffelt gesetzt waere ihr Auswahlfeld beim ersten Render leer.
    //
    // Der Kategorienbaum nur beim Öffnen: keine Handlung hier legt eine Kategorie an oder
    // benennt sie um, und bis Leitung 10 kam er mit der Kontoliste nach jeder Änderung neu.
    const vorher = { ...anfragen.current };
    const [s, v, gemerkt, bel, kat] = await Promise.all([
      kontenLaden(),
      vertragsliste(),
      letztesKonto(),
      // Ohne Belegung steht der Auszug trotzdem da — gemeldet wird es aber.
      kontobelegung(heute).catch((e) => { fehlerMelden(e); return null; }),
      kategorienliste(),
    ]);
    // Kam inzwischen eine Meldung und mit ihr eine frischere Antwort, gilt die.
    if (vorher.konten === anfragen.current.konten) setSicht(s);
    if (vorher.belegung === anfragen.current.belegung) setBelegung(bel);
    if (vorher.vertraege === anfragen.current.vertraege) setVertraege([...v]);
    setKategorien(kat);
    // Ein bereits gewaehltes Konto behaelt den Vorrang vor dem gemerkten: wer waehrend des
    // Ladens schon geklickt hat, soll nicht zurueckgesetzt werden. Und beide gelten nur,
    // solange es das Konto noch gibt — sonst das erste.
    setAktivIdRoh((id) => {
      const gibtEs = (x: string) => !!x && s.zeilen.some((z) => z.konto.id === x);
      return gibtEs(id) ? id : gibtEs(gemerkt) ? gemerkt : s.zeilen[0]?.konto.id ?? "";
    });
  }
  useEffect(() => {
    void oeffnen();
  }, []);

  /** Je Teil die Nummer der jüngsten Frage — eine ältere Antwort, die später kommt, setzt nichts. */
  const anfragen = useRef({ konten: 0, belegung: 0, vertraege: 0 });
  function neuFragen<T>(teil: keyof typeof anfragen.current, frage: () => Promise<T>, setzen: (wert: T) => void) {
    const nummer = ++anfragen.current[teil];
    frage().then((wert) => { if (nummer === anfragen.current[teil]) setzen(wert); }, fehlerMelden);
  }

  const kontozeilen = sicht?.zeilen ?? [];
  const hatBindung = [...(belegung?.jeKonto.values() ?? [])].some((b) => b.gebunden > 0);
  /** Name je Konto, für das Gegenkonto einer Umbuchung und den Zwilling einer Dublette. */
  const kontoName = useMemo(() => new Map(kontozeilen.map((z) => [z.konto.id, z.konto.bezeichnung])), [kontozeilen]);
  const aktivZeile = kontozeilen.find((z) => z.konto.id === aktivId);
  const aktiv = aktivZeile?.konto;
  /**
   * Was nur das gewählte Konto betrifft: seine Vormerkungen, am Depot-Konto die Positionen.
   * Bis Leitung 10 kam beides für JEDES Konto mit der Kontoliste. Neu gefragt beim
   * Kontowechsel und nach jedem Neuladen der Liste (`sicht` ist dann ein neues Objekt),
   * weil ein Abruf neue Vormerkungen bringt.
   */
  const detail = useNachladen(aktiv ? () => kontodetail(aktiv.id) : null, [aktiv?.id, sicht]);
  const depotstand = detail.wert?.depot;
  /**
   * Konten ohne Bankverbindung — die einzigen, auf denen von Hand gebucht wird.
   *
   * Auf einem abgerufenen Konto sagt die BANK, was daraufsteht. Eine von Hand angelegte
   * Zeile wäre dort eine Behauptung gegen den Kontoauszug: sie steht im Saldo, die Bank
   * kennt sie nicht, und beim nächsten Abgleich taucht die Differenz auf, ohne dass noch
   * jemand wüsste, woher sie kam. Was fehlt, holt der Abruf; was falsch ist, wird
   * verworfen.
   */
  const offlineKonten = useMemo(() => kontozeilen.filter((z) => !z.online).map((z) => z.konto), [kontozeilen]);

  // Die Filter über das gebuchte Register: Suche, Art, Kategorie, nur Dubletten. Gefiltert
  // wird am Ort der Daten, über das GANZE Register des Kontos (`kontoauszugLaden`).
  const { katFilter, setKatFilter, artFilter, setArtFilter, regSuche, setRegSuche, sucheGefragt, nurDubletten, setNurDubletten } =
    useRegisterfilter({ kontoId: aktivId });

  /**
   * Das Gebuchte des gewählten Kontos — neueste zuerst, seitenweise, mit laufendem Saldo.
   *
   * Bis 2026-12-07 kam mit der Kontoliste jede Buchung des Bestands, und dieser Bildschirm
   * rechnete daraus selbst Register, Filter und Seiten; im Server-Betrieb ging dabei bei
   * jedem Öffnen der ganze Bestand über die Leitung. Ein Depot-Konto hat kein Gebuchtes.
   */
  const registerfilter = { suche: sucheGefragt, art: artFilter, kategorie: katFilter, nurDubletten, waehrung: geld.waehrung, locale: geld.locale };
  const auszug = useSeitenweise<Registerzeile, Kontoauszugsseite>(
    aktiv && !aktivZeile?.depot ? (seite) => kontoauszug(aktiv.id, registerfilter, seite, heute) : null,
    {
      schluessel: aktivId,
      filter: [sucheGefragt, artFilter, katFilter, nurDubletten, geld.waehrung.code, geld.locale, !!aktivZeile?.depot],
      zeilenId: (r) => r.buchung.id,
    },
  );
  const seite = auszug.stand;

  /**
   * Nach jedem Schreibaufruf, gleich von wo (Liste, Buchungsdialog, Sammelbearbeitung,
   * Abruf): jeder Teil fragt neu, was die Meldung an ihm ändern kann — sonst nichts.
   *
   * Der Auszug unterscheidet dreierlei (`buchungslisteBetroffen`): nichts auf diesem Konto;
   * nur einzelne Zeilen (eine Kategorie, eine Notiz, ein Vertrag) — dann fragt er genau sie
   * unter dem Filter nach, samt Kopf (`abgleichen`), und eine Zeile, die nicht mehr passt,
   * fällt heraus; oder die Liste selbst kann sich verschoben haben (Betrag, Datum, eine neue
   * oder gelöschte Buchung) — dann lädt er so viel neu, wie geladen war. Bis Leitung 11 lud
   * jede Handlung Kontoliste, Belegung und Auszug ganz, ausser beim Prüf-Marker, den der
   * Dialog als einzigen selbst als klein einstufte.
   */
  function nachMeldung(m: Aenderungsmeldung) {
    if (betrifft(m, KONTEN_HAENGEN_AN)) {
      neuFragen("konten", kontenLaden, (s) => {
        setSicht(s);
        // Ein gelöschtes Konto kann nicht gewählt bleiben.
        setAktivIdRoh((id) => (s.zeilen.some((z) => z.konto.id === id) ? id : s.zeilen[0]?.konto.id ?? ""));
      });
    }
    if (betrifft(m, BELEGUNG_HAENGT_AN)) neuFragen("belegung", () => kontobelegung(heute), setBelegung);
    if (betrifft(m, VERTRAEGE_HAENGEN_AN)) neuFragen("vertraege", vertragsliste, (v) => setVertraege([...v]));
    if (!aktiv || aktivZeile?.depot) return;
    const betroffen = buchungslisteBetroffen(m, aktiv.id, AUSZUG_HAENGT_AN);
    if (betroffen.art === "ganz") void auszug.neuLaden();
    if (betroffen.art === "zeilen") {
      const kontoId = aktiv.id;
      void auszug.abgleichen(betroffen.buchungen, (ids): Promise<Kontoauszugszeilen | null> =>
        kontoauszugzeilen(kontoId, [...ids], registerfilter, heute));
    }
  }
  useAenderung(nachMeldung);
  const gebuchtGefiltert = seite?.zeilen ?? KEINE_ZEILEN;
  const dublettenAnzahl = seite?.dublettenAnzahl ?? 0;
  /**
   * Der reale Stand in der Kopfzeile. Aus dem Register, sobald es da ist (wie bis dahin);
   * solange es geholt wird, derselbe Wert aus der Kontoliste — beide sind Anfangsbestand
   * plus jede Buchung des Kontos, und der Kopf soll nicht leer stehen.
   */
  const standHeute = seite?.standHeute ?? aktivZeile?.realerStand ?? 0;

  // Ist der letzte Verdacht erledigt, verschwindet der Filterknopf — der Filter selbst
  // blieb bisher an und liess eine leere Tabelle zurück, ohne dass noch etwas dastand,
  // womit man ihn wieder ausschaltet. Der Erfolg sah aus wie ein Datenverlust.
  useEffect(() => {
    if (seite && seite.dublettenAnzahl === 0) setNurDubletten(false);
  }, [seite?.dublettenAnzahl]);

  /**
   * Kategorie einer Zeile setzen oder leeren — direkt aus der Liste heraus.
   *
   * Über `buchungenSammelbearbeiten` mit genau einer Buchung und nicht über
   * `buchungBearbeiten`: der Sammelweg nimmt Betrag, Datum und Konto GAR NICHT an. Eine
   * Kategoriewahl kann damit an keiner anderen Angabe etwas verstellen, und das ist an
   * einer Stelle, die man beim Durchsehen im Vorbeigehen bedient, mehr wert als der
   * kürzere Aufruf. Er zieht ausserdem den Charakter mit und setzt die Herkunft auf
   * „manuell" — dieselben zwei Dinge, die auch der Dialog tut.
   *
   * `null` statt `""`: leeren ist eine Entscheidung („gehört in keine Kategorie") und
   * etwas anderes als „nicht angegeben".
   */
  async function kategorieZuweisen(b: IstBuchung, kategorieId: string) {
    setFehler(null);
    try {
      await buchungenSammelbearbeiten([b], { kategorieId: kategorieId || null }, [...kategorien]);
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }

  /**
   * Öffnet den Vergleich. Die beiden Seiten holt der Use-Case: der Zwilling kann auf einer
   * Seite stehen, die nicht geladen ist, oder auf einem anderen Konto. Kommt nichts
   * zurück, ist der Verdacht veraltet (der Zwilling ist weg) — der Dialog hätte nur eine
   * Spalte.
   */
  async function vergleichOeffnen(buchung: IstBuchung) {
    try {
      const v = await dublettenvergleich(buchung.id);
      if (v) setVergleich(v);
    } catch (e) {
      fehlerMelden(e);
    }
  }

  /**
   * Die Pille „prüfen" nimmt den Marker weg. Was danach neu kommt, sagt die Meldung
   * (`nachMeldung`): der Marker ändert nur die Zeile selbst.
   */
  async function pruefmarkerWeg(istId: string) {
    try {
      await pruefmarkerSetzen(istId, false);
    } catch (e) {
      fehlerMelden(e);
    }
  }

  // Markieren für die Sammelbearbeitung — über die GELADENEN Treffer des Filters (siehe
  // `useSammelauswahl`, auch zum Ausdünnen beim Filterwechsel). Was noch nicht geladen ist,
  // hat niemand vor sich; die Aktionsleiste sagt das.
  const alleIds = useMemo(
    () => gebuchtGefiltert.map((r) => r.buchung.id),
    [gebuchtGefiltert],
  );
  const sammel = useSammelauswahl(alleIds);

  // Die Auswahl gehört zum Register des Kontos — sie über einen Wechsel mitzunehmen
  // hiesse, Buchungen zu ändern, die man nicht mehr vor sich hat.
  useEffect(() => {
    sammel.leeren();
    // `sammel` ist je Render neu; gemeint ist nur der Kontowechsel.
  }, [aktivId]);

  /** Die markierten Zeilen als echte Buchungen — nur die, die es noch gibt. */
  const gewaehlteBuchungen = useMemo(
    () => gebuchtGefiltert.flatMap((r) => (sammel.auswahl.has(r.buchung.id) ? [r.buchung] : [])),
    [gebuchtGefiltert, sammel.auswahl],
  );
  /**
   * Was die Bank geliefert hat, unter den geladenen Zeilen — der Löschschutz des
   * Sammeldialogs. Die Herkunft steht fertig an jeder Zeile (`ausBankabruf`).
   */
  const ausBankabruf = useMemo(
    () => new Set(gebuchtGefiltert.flatMap((r) => (r.ausBankabruf ? [r.buchung.id] : []))),
    [gebuchtGefiltert],
  );





  /**
   * Schmal (unter 700 px) steht oben das gewählte Konto und darunter sein Gebuchtes
   * (seit 2026-11-22). Die Kontenliste rückt ans Ende und klappt ein; gewählt wird oben
   * über ein Auswahlfeld im Kopf des Auszugs, der „Abrufen" mitnimmt. Vorher kamen erst
   * die ganze Liste, dann der Kopf, dann die Buchungen — bis zur ersten Buchung rund drei
   * Bildschirme. Breit ändert sich nichts.
   *
   * `useSchmal` statt CSS, weil sich das Markup ändert (Auswahlfeld statt Name, Liste
   * eingeklappt). Ohne ein Konto bleibt die Liste oben und offen: sie trägt dann den
   * leeren Zustand mit seinen Wegen. Geprüft in `schmal.test.tsx`.
   */
  const schmal = useSchmal();
  const listeUnten = schmal && kontozeilen.length > 0;
  /** Nur zeigen, wenn es überhaupt etwas abzurufen gibt — ein Knopf, der nichts tun kann, ist eine Frage an den Nutzer statt einer Antwort. */
  // Im Server-Betrieb sagt der Knopf selbst, dass der Abruf dort noch kommt (`AbrufKnopf`).
  const abrufDa = kontozeilen.some((z) => z.online);
  const abrufKnopf = abrufDa && <AbrufKnopf onClick={() => setAbruf(true)} />;
  const belegungKarte = aktiv && belegung?.jeKonto.get(aktiv.id) && (
    <BelegungKarte
      belegung={belegung.jeKonto.get(aktiv.id)!}
      namen={belegung.namen}
      arten={belegung.arten}
      hinweis={belegung.hinweise.get(aktiv.id)}
      konto={aktiv.bezeichnung}
    />
  );

  const kontenKarte = (
      <Card
        title={t("konten.deineKonten")}
        subtitle={t("konten.deineKontenUntertitel")}
        action={
          <span style={{ display: "flex", gap: "var(--sp-2)" }}>
            {/* Schmal steht „Abrufen" im Kopf des Auszugs, oben — hier unten fände ihn
                niemand. */}
            {!listeUnten && abrufKnopf}
            <Button plus onClick={() => onNavigate("kontenverwaltung")}>{t("konten.kontoAnlegen")}</Button>
          </span>
        }
      >
        {kontozeilen.length === 0 && !sicht ? (
          <div className="muted">{t("konten.keineKonten")}</div>
        ) : kontozeilen.length === 0 ? (
          // „Konto anlegen" steht schon im Kopf dieser Karte. Der Knopf hier zeigt den
          // zweiten Weg: eine eingelesene Datei bringt ihre Konten selbst mit.
          <LeererZustand
            kopf={t("konten.keineKonten")}
            aktionen={
              <Button onClick={() => onNavigate("import")}>
                {t("einrichtung.zuBereich", { bereich: t("shell.navImport") })}
              </Button>
            }
          >
            {t("konten.leerOhneKonto")}
          </LeererZustand>
        ) : (
          <DataTable
            sortable
            onRowClick={(z) => setAktivId(z.konto.id)}
            istAktiv={(z) => z.konto.id === aktivId}
            columns={[
              { key: "bezeichnung", label: t("konten.spalteBezeichnung"), render: (z) => (<span style={{ fontWeight: z.konto.id === aktivId ? "var(--fw-bold)" : "var(--fw-semi)" }}>{z.konto.bezeichnung}</span>) },
              { key: "typ", label: t("konten.spalteTyp"), sortValue: (z) => z.konto.typ, render: (z) => <Pill variant="neutral">{t(`konten.typ.${z.konto.typ}`)}</Pill> },
              {
                key: "verbindung",
                label: t("konten.spalteVerbindung"),
                sortValue: (z) => (z.online ? "0" : "1"),
                render: (z) =>
                  z.online ? (
                    <Pill variant="ok">{t("konten.online")}</Pill>
                  ) : (
                    <Pill variant="neutral">{t("konten.offline")}</Pill>
                  ),
              },
              { key: "ist", label: `${t("konten.spalteIst")} ${geld.symbol}`, align: "right", sortValue: (z) => z.bewegungen, render: (z) => (z.bewegungen ? geld.format(z.bewegungen, { mitVorzeichen: true }) : "—") },
              {
                key: "real",
                label: `${t("konten.spalteRealerStand")} ${geld.symbol}`,
                align: "right",
                // Ein Depot-Konto hat keine Buchungen; sein realer Stand waere dauerhaft
                // null, waehrend der Wert daneben in der Wertreihe steht. Gezeigt wird
                // deshalb der zuletzt gemeldete Depotwert - mit dem Stichtag im Titel,
                // damit er nicht wie ein gerechneter Saldo aussieht.
                //
                // Das Wort „Depot" stand bis 2026-09-22 hinter der Zahl und ist weg: die
                // Typ-Spalte derselben Zeile sagt es bereits. Ein Etikett, das in einer
                // Zeile zweimal steht, traegt beim zweiten Mal nichts mehr bei.
                sortValue: (z) => z.depot?.aktuell?.gesamtwert ?? z.realerStand,
                render: (z) =>
                  z.depot ? (
                    <span
                      style={{ fontWeight: "var(--fw-bold)" }}
                      title={t("depot.standErklaerung", { datum: z.depot.aktuell ? datum.mitJahr(z.depot.aktuell.stichtag) : "—" })}
                    >
                      {z.depot.aktuell ? geld.format(z.depot.aktuell.gesamtwert) : "—"}
                    </span>
                  ) : (
                    <span style={{ fontWeight: "var(--fw-bold)" }}>{geld.format(z.realerStand)}</span>
                  ),
              },
              // „frei" nur, wenn irgendein Konto überhaupt etwas gebunden hat — sonst stünde
              // dieselbe Zahl zweimal nebeneinander.
              ...(hatBindung
                ? [
                    {
                      key: "frei",
                      label: `${t("konten.spalteFrei")} ${geld.symbol}`,
                      align: "right" as const,
                      sortValue: (z: (typeof kontozeilen)[number]) => belegung?.jeKonto.get(z.konto.id)?.frei ?? z.realerStand,
                      render: (z: (typeof kontozeilen)[number]) => {
                        const b = belegung?.jeKonto.get(z.konto.id);
                        if (!b || b.gebunden === 0) return <span className="muted">—</span>;
                        return (
                          <span style={{ color: geldFarbe(b.frei) }} title={t("konten.spalteFreiHinweis")}>
                            {geld.format(b.frei)}
                          </span>
                        );
                      },
                    },
                  ]
                : []),
            ]}
            rows={[...kontozeilen]}
          />
        )}
      </Card>
  );

  return (
    <div className="screen">
      {/* Ohne Untertitel, und das ist eine Entscheidung: „Kontostände, gebuchte und
          voraussichtliche Buchungen je Konto" sagte genau das, was man sieht. Was hier
          eine AUSSAGE trägt, steht an der Karte, wo es hingehört — „Anfangsbestand +
          bestätigte Ist-Buchungen = realer Stand". */}
      <PageHead title={t("konten.titel")} />

      {!listeUnten && kontenKarte}

      {!schmal && belegungKarte}


      {abruf && (
        <AbrufDialog onClose={() => setAbruf(false)} />
      )}

      {/* Ein Depot-Konto bekommt den Bestand statt des Auszugs: es hat keine Bewegungen,
          und die gewohnte Liste stünde dauerhaft leer. */}
      {!schmal && aktiv && depotstand && <DepotAuszug konto={aktiv} sicht={depotstand} />}

      {/* Schmal steht der Kopf auch über einem Depot: er trägt dort das Auswahlfeld, ohne
          das man von einem Depot nicht mehr wegkäme (die Liste liegt eingeklappt unten). */}
      {aktiv && (!aktivZeile?.depot || schmal) && (
        // Kein eigener Rand oben: `.screen` setzt den Kartenabstand. Mit ihm standen über
        // dieser Karte 32 px und darunter 16 — am Bildschirmvergleich gefunden.
        <Card pad>
          {/* Statement-Masthead: wessen Auszug, welcher reale Stand */}
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "var(--sp-4)", flexWrap: "wrap", marginBottom: "var(--sp-4)" }}>
            <div style={{ minWidth: 0, flex: schmal ? "1 1 100%" : undefined }}>
              {schmal ? (
                // Schmal wählt man das Konto hier — die Liste liegt eingeklappt unten.
                // Der Typ steht dort in seiner Spalte.
                <Auswahl
                  ariaLabel={t("konten.detail.konto")}
                  wert={aktivId}
                  aufAenderung={setAktivId}
                  optionen={kontozeilen.map((z) => ({ wert: z.konto.id, text: z.konto.bezeichnung }))}
                />
              ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                  <span style={{ fontSize: "var(--fs-h3)", fontWeight: "var(--fw-bold)", letterSpacing: "var(--ls-h)" }}>{aktiv.bezeichnung}</span>
                  <Pill variant="neutral">{t(`konten.typ.${aktiv.typ}`)}</Pill>
                </div>
              )}
              {aktivZeile?.depot ? (
                // Nur schmal: ein Depot hat keine Buchungen, sein Stand ist der zuletzt
                // gemeldete Wert — wie in der Spalte „realer Stand" der Liste.
                <div style={{ marginTop: 8 }}>
                  <span
                    className="num"
                    style={{ fontSize: "var(--fs-h1)", fontWeight: "var(--fw-black)", letterSpacing: "var(--ls-tight)", lineHeight: 1 }}
                    title={t("depot.standErklaerung", { datum: aktivZeile.depot.aktuell ? datum.mitJahr(aktivZeile.depot.aktuell.stichtag) : "—" })}
                  >
                    {aktivZeile.depot.aktuell ? geld.formatMitSymbol(aktivZeile.depot.aktuell.gesamtwert) : "—"}
                  </span>
                </div>
              ) : (
                <>
                  <div style={{ display: "flex", alignItems: "baseline", gap: "var(--sp-3)", marginTop: 8 }}>
                    <span className="num" style={{ fontSize: "var(--fs-h1)", fontWeight: "var(--fw-black)", letterSpacing: "var(--ls-tight)", lineHeight: 1, color: standHeute < 0 ? "var(--warn-deep)" : "var(--ink)" }}>
                      {geld.formatMitSymbol(standHeute)}
                    </span>
                    <span style={{ fontSize: "var(--fs-eyebrow)", fontWeight: "var(--fw-bold)", textTransform: "uppercase", letterSpacing: "var(--ls-eyebrow)", color: "var(--ink-3)" }}>{t("konten.realerStandLabel")}</span>
                  </div>
                  {/* Woraus die grosse Zahl darüber besteht — ausgeschrieben statt als
                      „Anfangsbestand X · Σ Ist Y". Die alte Fassung nannte
                      zwei Zahlen und verschwieg, dass sie zusammen genau den Stand darüber
                      ergeben; „Σ Ist" hiess dabei nichts, was ausserhalb des Codes jemand
                      wissen konnte. */}
                  <div className="hinweis" style={{ marginTop: 6 }}>
                    {t("konten.standHerkunft", {
                      anfang: geld.formatMitSymbol(aktiv.saldo),
                      bewegung: geld.formatMitSymbol(aktivZeile?.bewegungen ?? 0, { mitVorzeichen: true }),
                    })}
                  </div>
                </>
              )}

              {/* Der Abgleich gegen eine unabhängige Quelle. Ohne ihn ist der Stand oben
                  nur in sich schlüssig — er kann vollständig aussehen und trotzdem eine
                  Buchung vermissen. Die Differenz macht daraus eine Aussage: null heißt
                  beweisbar vollständig, alles andere benennt, wieviel fehlt.
                  Vorzeichen mit Bedeutung: die Quelle hat mehr (+) → es fehlt eine
                  Einnahme; die App hat mehr (−) → eine Ausgabe fehlt oder etwas ist
                  doppelt drin.

                  Und seit es eine Anker-HISTORIE gibt, steht darunter die Auskunft, die
                  wirklich weiterhilft: nicht nur wieviel fehlt, sondern seit wann. */}
              {/* Nur noch die AUSKUNFT, nicht mehr der Arbeitsplatz.
                  Ob der Stand stimmt, will man hier sehen — warum er nicht stimmt und was
                  dagegen zu tun ist, ist eine eigene Frage mit eigenem Platz (Verwaltung →
                  Konten → Abgleich). Sie stand hier als Pille mit einer Zahl, die sagt
                  „irgendwo fehlen 600 Euro", ohne hinzuzeigen — die Auskunft, die am
                  wenigsten hilft. */}
              {aktivZeile?.abweichung !== undefined && (
                <div style={{ fontSize: "var(--fs-xs)", marginTop: 6, display: "flex", gap: "var(--sp-2)", flexWrap: "wrap", alignItems: "baseline" }}>
                  <Pill variant={(aktivZeile.abweichung ?? 0) === 0 ? "ok" : "warn"}>
                    {(aktivZeile.abweichung ?? 0) === 0
                      ? t("konten.abgleich.stimmt")
                      : t("konten.abgleich.differenz", { betrag: geld.formatMitSymbol(aktivZeile.abweichung ?? 0, { mitVorzeichen: true }) })}
                  </Pill>
                  {(aktivZeile.abweichung ?? 0) !== 0 && (
                    <Button variant="link" style={{ padding: 0 }} onClick={() => onNavigate("kontenverwaltung")}>
                      {t("konten.abgleichBereich.hinweg")}
                    </Button>
                  )}
                </div>
              )}

            </div>
            <span style={{ display: "flex", gap: "var(--sp-2)", alignItems: "center", flexWrap: "wrap" }}>
              {/* Schmal hier statt im Kopf der Liste, die eingeklappt unten liegt. Gefüllt
                  nur, wenn das gewählte Konto selbst abgerufen wird — sonst ist „Buchung"
                  daneben der Hauptknopf. */}
              {listeUnten && abrufDa && (
                <Button variant={aktivZeile?.online ? "primary" : undefined} onClick={() => setAbruf(true)}>{t("konten.abrufen")}</Button>
              )}
              {/* Umbuchen legt ZWEI neue Buchungen an — beide müssen auf Konten landen,
                  die von Hand geführt werden. Für die Gegenseite einer Bank-Abhebung gibt
                  es den anderen Weg: im Detail der abgerufenen Zeile das Gegenbein
                  erzeugen. Dort erfindet niemand die Bankbuchung, sie ist schon da.

                  Deshalb steht der Knopf auch nur an einem OFFLINE-Konto: die Umbuchung
                  geht immer VON dem Auszug aus, der gerade offen ist (`vonId={aktivId}`).
                  Bei einem Online-Konto wäre die Ausgangsseite eine, auf der von Hand gar
                  nicht gebucht werden darf — der Dialog bot sie an und konnte sie nicht
                  einlösen; `UmbuchungModal` fiel dann still auf das erste Konto seiner
                  Liste zurück. Für den Zufluss auf einem Online-Konto ist derselbe Weg
                  zuständig wie für den Abfluss: das Gegenbein aus der abgerufenen Zeile. */}
              {aktivZeile && !aktivZeile.online && offlineKonten.length >= 2 && (
                <Button plus onClick={() => { setFehler(null); setUmbuchenOffen(true); }}>{t("konten.umbuchen")}</Button>
              )}
              {aktivZeile && !aktivZeile.online && (
                <Button variant="primary" plus onClick={() => { setFehler(null); setBuchenOffen(true); }}>{t("konten.btnBuchung")}</Button>
              )}
            </span>
          </div>

          {fehler && <div className="err" style={{ marginTop: 10 }}>{fehler}</div>}
        </Card>
      )}

      {schmal && aktiv && depotstand && <DepotAuszug konto={aktiv} sicht={depotstand} />}

      {/* Das Gebuchte steht in einer EIGENEN Karte und nimmt die ganze Breite.

          Eine eigene Karte, weil es eine Sache für sich ist: sie liegt NEBEN der
          Kopf-Karte und nicht darin — keine Karte in einer Karte (siehe ui/CLAUDE.md),
          geprüft in `kartenschachtelung.test.tsx`.

          Die geplante Vorschau STAND daneben und steht jetzt in der Übersicht. Zwei
          Gründe, und der zweite wiegt schwerer: der Auszug beantwortet „was ist
          passiert", eine Liste über die Zukunft daneben beantwortet eine andere Frage im
          selben Bild. Und „was kommt noch auf mich zu" ist keine Frage EINES Kontos — wer
          vier führt, musste vier Auszüge öffnen und zusammenzählen. Dieselbe Trennung,
          die den Kontoabgleich schon aus der Kontenliste in einen eigenen Bereich
          geschoben hat. Der reale Stand von heute bleibt hier: er ist eine Auskunft ÜBER
          dieses Konto und steht oben in der Kopfzeile, wo er hingehört.

          Und die ganze Breite ist die Folge davon. Der goldene Schnitt zugunsten der
          Buchungen (1,618 : 1) teilte den Platz mit der Vorschau; ohne sie blieb ein
          Raster mit einer Spalte stehen, und die Tabelle mit ihren sieben Spalten und dem
          Seitenschalter endete bei knapp zwei Dritteln — Platz, den nichts mehr
          beanspruchte. Ein Raster überlebt die Karte nicht, die es begründet hat. */}
      {/* VORGEMERKT steht ÜBER dem Gebuchten, und die Reihenfolge ist die Aussage: was
          die Bank noch nicht gebucht hat, ist das Naechste, was passiert. Unter der
          Liste stuende es wie ein Nachtrag. */}
      {aktiv && !aktivZeile?.depot && (
        <VormerkungsBlock vormerkungen={detail.wert?.vormerkungen ?? []} />
      )}

      {aktiv && !aktivZeile?.depot && (
        <Card title={t("konten.gebuchtTitel")}>
          {/* Filterleiste: Suche · Art (segmented) · Kategorie · Treffer */}
          <div className="tabellenfilter" style={{ display: "flex", alignItems: "center", gap: "var(--sp-3)", flexWrap: "wrap", marginBottom: "var(--sp-3)" }}>
            <span style={{ position: "relative", flex: "1 1 200px", minWidth: 160, display: "inline-flex", alignItems: "center" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--ink-3)" strokeWidth="2.2" style={{ position: "absolute", left: 10, pointerEvents: "none" }}><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg>
              <input className="field" style={{ width: "100%", paddingLeft: 30 }} value={regSuche} onChange={(e) => setRegSuche(e.target.value)} placeholder={t("konten.suche")} />
            </span>
            <Umschalter
              label={t("konten.artWahl")}
              optionen={ART_OPTS.map((opt) => ({ wert: opt.v, text: t(opt.k) }))}
              wert={artFilter}
              aufAendern={setArtFilter}
            />
            <Auswahl
              ariaLabel={t("konten.alleKategorien")}
              wert={katFilter}
              aufAenderung={setKatFilter}
              optionen={[
                { wert: "alle", text: t("konten.alleKategorien") },
                ...(seite?.kategorien ?? []).map((k) => ({ wert: k.id, text: k.name })),
                { wert: "__ohne", text: t("konten.ohneKategorie") },
              ]}
            />
            <span className="hinweis">{t("konten.buchungenAnzahl", { n: seite?.treffer ?? 0 })}</span>
            {/* Erscheint nur, wenn es etwas zu sehen gibt. Ein Schalter, der dauerhaft
                „0 mögliche Dubletten" anbietet, ist eine Frage ohne Antwort. */}
            {dublettenAnzahl > 0 && (
              // Base UI `Toggle`: ein Schalter, der gedrückt bleibt — `aria-pressed` kommt von
              // dort, wie vorher von Hand.
              <Toggle
                pressed={nurDubletten}
                onPressedChange={setNurDubletten}
                style={{
                  padding: "5px 10px", fontSize: "var(--fs-ui)", fontFamily: "var(--font-ui)",
                  fontWeight: "var(--fw-bold)", borderRadius: "var(--r-md)", cursor: "pointer",
                  border: "1px solid var(--warn, var(--line))",
                  background: nurDubletten ? "var(--warn)" : "var(--warn-wash, transparent)",
                  color: nurDubletten ? "var(--auf-akzent)" : "var(--warn-deep, var(--ink-2))",
                  whiteSpace: "nowrap",
                }}
              >
                {t("konten.dubletten.filter", { n: dublettenAnzahl })}
              </Toggle>
            )}
            <Kaestchen
              an={sammel.modus}
              aufAendern={sammel.modusSetzen}
              style={{ fontSize: "var(--fs-xs)", color: "var(--ink-2)", whiteSpace: "nowrap" }}
            >
              {t("konten.sammel.modus")}
            </Kaestchen>
          </div>

          {/* Die Aktionsleiste erscheint erst, wenn etwas markiert ist — vorher gäbe es
              nichts zu tun, und ein grauer Knopf ist eine Frage ohne Antwort. */}
          {sammel.modus && sammel.auswahl.size > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: "var(--sp-3)", flexWrap: "wrap", marginBottom: "var(--sp-3)", padding: "8px 12px", borderRadius: "var(--r-md)", background: "var(--accent-wash)" }}>
              <span style={{ fontSize: "var(--fs-sm)", fontWeight: "var(--fw-bold)", color: "var(--accent-deep)" }}>
                {t("konten.sammel.gewaehlt", { n: sammel.auswahl.size })}
              </span>
              <Button variant="primary" onClick={() => setSammelOffen(true)}>{t("konten.sammel.bearbeiten")}</Button>
              <Button variant="link" onClick={sammel.leeren}>{t("konten.sammel.aufheben")}</Button>
              {/* Die Auswahl wirkt auf das Geladene. Gibt es mehr Treffer, steht es hier,
                  bevor jemand alles markiert und glaubt, das ganze Konto zu ändern. */}
              {auszug.weitere && seite && (
                <span className="hinweis" style={{ flexBasis: "100%" }}>
                  {t("konten.sammel.nurGeladene", { geladen: seite.zeilen.length, gesamt: seite.treffer })}
                </span>
              )}
            </div>
          )}

          {!seite ? (
            // Das Gebuchte wird gerade geholt. Ein Satz dafür und keine leere Tabelle: die
            // läse sich als „keine Buchungen".
            <div className="muted">{auszug.laedt ? t("weitereLaden.laedt") : t("konten.keineGebucht")}</div>
          ) : seite.gebucht === 0 ? (
            // Das Konto hat GAR keine Buchung — nicht nur keine, die zum Filter passt.
            // Wie sie hereinkommen, hängt am Konto: ein verbundenes holt sie bei der Bank,
            // auf einem anderen kommen sie aus einer Datei oder von Hand (der Knopf
            // „Buchung" steht im Kopf darüber).
            <LeererZustand
              kopf={t("konten.keineGebucht")}
              aktionen={
                abrufDa && aktivZeile?.online ? (
                  <Button variant="primary" onClick={() => setAbruf(true)}>{t("konten.abrufen")}</Button>
                ) : (
                  <Button onClick={() => onNavigate("import")}>
                    {t("einrichtung.zuBereich", { bereich: t("shell.navImport") })}
                  </Button>
                )
              }
            >
              {t(aktivZeile?.online ? "konten.leerOhneBuchungenOnline" : "konten.leerOhneBuchungen")}
            </LeererZustand>
          ) : gebuchtGefiltert.length === 0 ? (
            <div className="muted">{t("konten.keineGebucht")}</div>
          ) : (
            <>
            {/* Keine Seiten in der Tabelle: sie zeigt alles Geladene, neueste zuerst, und
                darunter holt „Weitere laden" den nächsten Ausschnitt. Bis 2026-12-07
                blätterte sie in Seiten zu fünfundzwanzig durch das ganze, mitgeschickte
                Register. */}
            <DataTable
              columns={[
                // Die Auswahlspalte gibt es nur im Auswahlmodus — sonst hätte jede Zeile
                // dauerhaft ein Kästchen, das in neun von zehn Sitzungen niemand braucht.
                ...(sammel.modus
                  ? [{
                      key: "_sel",
                      label: (
                        <Kaestchen
                          an={sammel.alleGewaehlt}
                          label={t("konten.sammel.alleWaehlen")}
                          aufAendern={sammel.alleUmschalten}
                        />
                      ),
                      sortable: false,
                      render: (r: Registerzeile) => (
                        <Kaestchen
                          an={sammel.istGewaehlt(r.buchung.id)}
                          label={t("konten.sammel.zeileWaehlen")}
                          aufAendern={() => sammel.umschalten(r.buchung.id)}
                        />
                      ),
                    }]
                  : []),
                { key: "datum", label: t("konten.spalteDatum"), render: (r) => datum.mitJahr(r.buchung.datum) },
                {
                  // Nicht umbrechen (flexWrap): eine zweizeilige Zeile macht die Liste
                  // unruhig, und die Spalten daneben springen von Zeile zu Zeile. Der
                  // volle Text steht im title, für die Fälle, in denen abgeschnitten wird.
                  key: "bez", label: t("konten.spalteBeschreibung"), maxWidth: 320,
                  // Die Zeile öffnet die Buchung, und ihr Name zeigt das an — nicht das
                  // Datum davor (`bezeichner`, siehe `DataTable`).
                  bezeichner: true,
                  render: (r) => (
                    <span title={r.bezeichnung} style={{ display: "inline-flex", alignItems: "center", gap: 7, flexWrap: "nowrap", maxWidth: "100%" }}>
                      <span className="zeilenname" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.bezeichnung}</span>
                      {r.buchung.gegenkontoId && <span className="hinweis" style={{ whiteSpace: "nowrap" }}>{r.buchung.betrag < 0 ? "→" : "←"} {kontoName.get(r.buchung.gegenkontoId) ?? "?"}</span>}
                      {/* Der Prüf-Marker steht VOR den anderen Pillen: die übrigen sagen,
                          was eine Zeile IST, dieser sagt, was noch zu tun ist. Klick nimmt
                          ihn weg — dafür ist er ein Knopf und kein Etikett.
                          Warnfarbe und Imperativ, weil er eine AUFFORDERUNG ist; grün und
                          „erledigt" lasen sich als Haken und damit als das Gegenteil. */}
                      {r.buchung.zuPruefen && (
                        <BaseButton
                          type="button"
                          aria-label={t("konten.pruefenWeg")}
                          title={t("konten.pruefenWeg")}
                          style={{ flex: "0 0 auto", display: "inline-flex", background: "none", border: 0, padding: 0, cursor: "pointer" }}
                          onClick={(e) => {
                            e.stopPropagation();
                            void pruefmarkerWeg(r.buchung.id);
                          }}
                        >
                          <Pill variant="warn">{t("konten.pillZuPruefen")}</Pill>
                        </BaseButton>
                      )}
                      {!r.buchung.gegenkontoId && r.buchung.quelle === "manuell" && <Pill variant="neutral">{t("konten.pillManuell")}</Pill>}
                      {/* Gehört die Zeile zu einem Vertrag, steht der Anbieter dran.
                          Der NAME und nicht bloss „Vertrag": dass es einer ist, sieht man
                          an der Pille ohnehin — WELCHER, ist die Auskunft, für die man
                          vorher die Zeile öffnen musste. */}
                      {r.vertragsname && (
                        // Der title sitzt am Wrapper und nicht an der Pille — dieselbe
                        // Regel wie beim Dublettenverdacht darunter: `bausteine/` ist
                        // teils aus dem Design-System kopiert und kennt die Eigenschaft
                        // nicht, und dort wird nichts erfunden.
                        <span
                          title={t("konten.pillVertrag", { anbieter: r.vertragsname })}
                          style={{ flex: "0 0 auto", display: "inline-flex", maxWidth: 120, overflow: "hidden" }}
                        >
                          <Pill variant="plan" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                            {r.vertragsname}
                          </Pill>
                        </span>
                      )}
                      {/* Der Verdacht steht an BEIDEN Zeilen — es gibt kein Original.
                          Die Gründe hängen im title, entschieden wird im Detail. */}
                      {r.dublette && (
                        // Der title sitzt am Wrapper, nicht an der Pille: `bausteine/` ist teils aus
                        // dem Design-System kopiert und kennt die Eigenschaft nicht —
                        // dort wird nichts erfunden.
                        <BaseButton
                          type="button"
                          aria-label={t("konten.vergleich.oeffnen")}
                          style={{ flex: "0 0 auto", display: "inline-flex", background: "none", border: 0, padding: 0, cursor: "pointer" }}
                          title={[
                            r.dublette.gruende.join(" · "),
                            t("konten.dubletten.zwilling", { datum: r.dublette.zwillingDatum }),
                            // Nur wenn der Zwilling woanders liegt — sonst wäre es eine
                            // Zeile, die bei jeder Dublette dasselbe sagt.
                            ...(r.dublette.zwillingKontoId !== r.buchung.kontoId
                              ? [t("konten.dubletten.anderesKonto", { konto: kontoName.get(r.dublette.zwillingKontoId) ?? "?" })]
                              : []),
                            t("konten.vergleich.oeffnen"),
                          ].join(" · ")}
                          onClick={(e) => {
                            // Die Zeile selbst öffnet das Detail — der Vergleich ist eine
                            // eigene Frage und darf sie nicht mitauslösen.
                            e.stopPropagation();
                            if (r.dublette) void vergleichOeffnen(r.buchung);
                          }}
                        >
                          <Pill variant="warn">
                            {t(r.dublette.urteil === "identisch" ? "konten.dubletten.sicher" : "konten.dubletten.verdacht")}
                          </Pill>
                        </BaseButton>
                      )}
                    </span>
                  ),
                },
                {
                  key: "kat", label: t("konten.spalteKategorie"), maxWidth: 180,
                  sortValue: (r) => (r.buchung.gegenkontoId ? "" : r.kategorieName),
                  // Die Kategorie ist hier ÄNDERBAR, nicht nur abzulesen.
                  //
                  // Sie ist die Angabe, die nach einem Import am häufigsten nicht stimmt,
                  // und sie stand in einer Spalte, die aussah wie eine Anzeige: wer sie
                  // korrigieren wollte, musste den Dialog öffnen, eine Kategorie wählen,
                  // speichern und schliessen — vier Schritte für eine Entscheidung, die
                  // man beim Durchsehen der Liste schon getroffen hat.
                  //
                  // Zwei Zeilen bekommen den Wähler NICHT, und beide aus demselben Grund:
                  // sie haben keine EINE Kategorie, in die eine Wahl passen würde. Ein
                  // Umbuchungs-Bein trägt gar keine (es verschiebt eigenes Geld), eine
                  // aufgeteilte Buchung trägt mehrere. Bei ihnen bliebe unklar, was ein
                  // Klick eigentlich täte.
                  //
                  // Die aufgeteilte Zeile zeigt dafür eine PILLE und keinen Strich: sie
                  // trägt keine Kategorie, weil die Teile die Wahrheit sind — nicht, weil
                  // niemand eine vergeben hätte. Ein Strich sagte hier „noch
                  // einzusortieren" und schickte auf die Suche nach einer Lücke, die
                  // keine ist.
                  render: (r) =>
                    // Das Umbuchungs-Bein bleibt hier LEER. Bis 2026-11-15 stand an dieser
                    // Stelle eine Pille „Umbuchung"; die steht jetzt eine Spalte weiter
                    // unter „Einordnung", zusammen mit jeder anderen Art. Beide zu zeigen
                    // hiesse, dasselbe Wort zweimal nebeneinander zu schreiben — und kein
                    // Strich, weil der „noch einzusortieren" sagte, wo nichts fehlt.
                    r.buchung.gegenkontoId
                      ? null
                      : istGeteilt(r.buchung)
                        ? <Pill variant="neutral">{t("konten.split.pille")}</Pill>
                        : (
                            <CategoryPicker
                              kompakt
                              ariaLabel={t("konten.spalteKategorie")}
                              kategorien={[...kategorien]}
                              value={r.buchung.kategorieId ?? ""}
                              onChange={(id) => void kategorieZuweisen(r.buchung, id)}
                            />
                          ),
                },
                {
                  // Was die Zeile kaufmännisch IST — eine eigene Spalte neben der Kategorie
                  // und nicht eine weitere Pille am Namen: dort stehen schon bis zu vier
                  // (prüfen, manuell, Vertrag, Dublette), und die sagen etwas über
                  // einzelne Zeilen. Die Einordnung hat JEDE Zeile; als Spalte liest man
                  // sie hinunter und kann nach ihr sortieren („zeig mir alles Ungeplante").
                  //
                  // Neben der Kategorie, weil sie deren Folge ist: die Kategorie sagt,
                  // WOFÜR, die Einordnung, wie es deshalb ZÄHLT. Die Art kommt fertig aus
                  // der Sicht (`core/einordnung.ts`), hier wird nichts entschieden.
                  //
                  // Schmal braucht sie keine Angabe: keine Spalte dieser Tabelle setzt
                  // `schmal`, also wandert sie mit Datum und Kategorie in die zweite Zeile.
                  key: "einordnung", label: t("einordnung.spalte"), maxWidth: 220,
                  sortValue: (r) => r.einordnung.map((e) => einordnungsText(t, e)).join(" "),
                  render: (r) => <EinordnungsPillen einordnung={r.einordnung} />,
                },
                { key: "betrag", label: `${t("konten.spalteBetrag")} ${geld.symbol}`, align: "right", sortValue: (r) => r.buchung.betrag, render: (r) => <span className="num" style={{ fontWeight: 700, color: geldFarbe(r.buchung.betrag) }}>{geld.format(r.buchung.betrag, { mitVorzeichen: true })}</span> },
                { key: "saldo", label: `${t("konten.spalteSaldo")} ${geld.symbol}`, align: "right", sortValue: (r) => r.saldo, render: (r) => geld.format(r.saldo) },
                {
                  key: "_a", label: "", align: "right", sortable: false,
                  render: (r) => <IconButton icon="bearbeiten" label={t("konten.bearbeiten")} onClick={() => setEditBuchung(r.buchung)} />,
                },
              ]}
              rows={[...gebuchtGefiltert]}
              // Die ganze Zeile öffnet die Buchung, wie in jeder anderen Tabelle. Bis
              // 2026-11-12 tat das nur der Stift am Ende — die Zeile sah klickbar aus und
              // war es nicht.
              onRowClick={(r) => setEditBuchung(r.buchung)}
              // Gebucht, aber der Buchungstag liegt noch vor uns: die Bank fuehrt die
              // Zeile bereits im Saldo, passiert ist sie noch nicht. Sie steht deshalb
              // hier oben und nicht unter „geplant" — gedaempft, damit man den
              // Unterschied sieht, statt sich spaeter ueber sie zu wundern.
              rowStyle={(r: Registerzeile) => (r.zukuenftig ? { opacity: 0.55 } : undefined)}
            />
            <WeitereLaden geladen={gebuchtGefiltert.length} gesamt={seite.treffer} laedt={auszug.laedt} onLaden={auszug.weitereLaden} />
            </>
          )}
        </Card>
      )}

      {/* Schmal nach dem Gebuchten: was auf dem gewählten Konto gebunden ist, und die
          Liste aller Konten — eingeklappt, mit ihren Spalten wie breit. */}
      {schmal && belegungKarte}
      {listeUnten && (
        <SchmalKlappblock titel={t("konten.deineKonten")} zusatz={`(${kontozeilen.length})`}>
          {kontenKarte}
        </SchmalKlappblock>
      )}

      {/* Anlegen und Bearbeiten sind derselbe Dialog: ohne `buchung` legt er eine neue an,
          vorbelegt mit dem Konto, dessen Register gerade offen ist. */}
      {buchenOffen && aktiv && (
        <BuchungDetail
          vorgabe={{ kontoId: aktiv.id, datum: heute }}
          onClose={() => setBuchenOffen(false)}
        />
      )}

      {editBuchung && (
        <BuchungDetail
          buchung={editBuchung}
          // Was die BANK geliefert hat, wird verworfen statt gelöscht: gelöscht käme es
          // beim nächsten Abruf zurück. Was aus einer Datei kam, hat diese Bindung nicht
          // und wird schlicht gelöscht.
          ausBankabruf={ausBankabruf.has(editBuchung.id)}
          onClose={() => setEditBuchung(null)}
        />
      )}

      {vergleich && (
        <DublettenVergleich
          links={vergleich.links}
          rechts={vergleich.rechts}
          verdacht={vergleich.verdacht}
          onClose={() => setVergleich(null)}
        />
      )}

      {sammelOffen && (
        <SammelDialog
          buchungen={gewaehlteBuchungen}
          kategorien={[...kategorien]}
          vertraege={vertraege}
          gesperrteIds={ausBankabruf}
          onClose={() => setSammelOffen(false)}
          onGeaendert={() => sammel.leeren()}
        />
      )}

      {umbuchenOffen && aktiv && (
        <UmbuchungModal
          konten={offlineKonten}
          vonId={aktivId}
          heute={heute}
          onClose={() => setUmbuchenOffen(false)}
          onSaved={() => setUmbuchenOffen(false)}
        />
      )}
    </div>
  );
}
