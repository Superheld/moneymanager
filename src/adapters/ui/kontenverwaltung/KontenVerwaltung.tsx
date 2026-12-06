// Konten verwalten — Liste, Bearbeiten, Löschen, und der Weg zum Anlegen.
//
// Bis 2026-08-18 lag das als Karte in den Einstellungen. Ein Konto ist aber kein
// Einstellungswert: es hat einen Stand, eine Bankverbindung und bald einen Abruf auf
// Knopfdruck. Deshalb steht es jetzt unter „Konten" neben der Übersicht.
//
// Das ANLEGEN läuft über einen eigenen Dialog (KontoAnlegenModal), weil dort die Weiche
// online/offline sitzt. Das BEARBEITEN bleibt hier: ein bestehendes Konto umzubenennen
// oder seinen Anfangsbestand zu korrigieren hat mit der Bankverbindung nichts zu tun.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  KONTOTYPEN,
  minorZuMajor,
  KONTOKLASSEN,
  klasseVorschlag,
  istAktiv,
  type Kontoloeschung,
  type Kontoklasse,
  type Kontostand,
  type Kontotyp,
  type Person,
  type Zahlungskonto,
} from "../../../application";
import {
  kontoAnlegen,
  kontoloeschung,
  kontoStilllegen,
  kontoWiederaufnehmen,
} from "../../dienstzugang";
import { Button, Card, DataTable, FormField, Pill } from "../bausteine";
import { Auswahl } from "../bausteine/Auswahl";
import { HerkunftBereich } from "../bausteine/HerkunftBereich";
import { IconButton } from "../bausteine/IconButton";
import { KontoAnlegenModal } from "./KontoAnlegenModal";
import { KontoAufloesenModal } from "./KontoAufloesenModal";
import { Modal } from "../bausteine/Modal";
import { fehlerNachricht, useGeld } from "../bausteine/einstellungenKontext";
import { Kaestchen } from "../bausteine/Kaestchen";
import { Zeile } from "../bausteine/Anordnung";
import { LeererZustand } from "../bausteine/LeererZustand";
import type { ScreenId } from "../bausteine/AppShell";

/** Woran ein Konto hängt: welcher Zugang, welches Bankkonto, bis wann geholt. */
export interface KontoVerbindung {
  readonly zugangId: string;
  readonly zugangName: string;
  readonly schluessel: string;
  readonly letzterAbrufBis?: string;
}

export function KontenVerwaltung({
  konten,
  personen,
  personName,
  kontostaende,
  verbindungen,
  onTrennen,
  onChange,
  geladen = true,
  onNavigate,
}: {
  konten: Zahlungskonto[];
  personen: Person[];
  personName: Map<string, string>;
  /** Die Zahlen je Konto, fertig gerechnet aus `stammdatenLaden`. */
  kontostaende: readonly Kontostand[];
  /** Bankverbindung je Zahlungskonto — fehlt sie, ist das Konto offline. */
  verbindungen: ReadonlyMap<string, KontoVerbindung>;
  /** Löst die Verbindung eines Kontos (der Zugang selbst bleibt bestehen). */
  onTrennen: (v: KontoVerbindung) => Promise<void>;
  onChange: () => void;
  /** Erst geladen steht die Erklärung da — vorher sähe auch ein voller Bestand leer aus. */
  geladen?: boolean;
  /** Führt aus dem leeren Bereich in den Import. Ohne ihn (Tests) nur der Knopf zum Anlegen. */
  onNavigate?: (id: ScreenId) => void;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const stand = new Map(kontostaende.map((k) => [k.konto.id, k]));
  const [offen, setOffen] = useState(false);
  /**
   * Welches Konto seine eingelesenen Zeilen zeigt — direkt unter der Tabelle.
   *
   * Derselbe Aufbau wie im Kontoauszug: oben die Liste, darunter das Gewählte. Ein Sprung
   * in ein anderes Register waere schneller getippt und im Gebrauch schlechter — man
   * verliert die Zeile aus den Augen, von der man ausgegangen ist, und muss zurück, um
   * das nächste Konto anzusehen.
   */
  const [zeilenVon, setZeilenVon] = useState<string | null>(null);
  const [anlegen, setAnlegen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [bezeichnung, setBezeichnung] = useState("");
  const [typ, setTyp] = useState<Kontotyp>("Giro");
  /**
   * Wofür das Konto da ist. Getrennt vom Typ, weil beide verschiedene Fragen beantworten
   * — und weil nur die Klasse darüber entscheidet, ob der Saldo als verfügbar zählt.
   */
  const [klasse, setKlasse] = useState<Kontoklasse>("liquide");
  const [iban, setIban] = useState("");
  const [inhaberIds, setInhaberIds] = useState<string[]>([]);
  const [saldoText, setSaldoText] = useState("");
  /**
   * Der Zustand im Dialog — nur zur ANZEIGE, und er wird sofort geschrieben.
   *
   * Er läuft ausdrücklich NICHT über `speichern`: `kontoAnlegen` fasst `aktiv` nicht an
   * (sonst holte jedes Umbenennen ein stillgelegtes Konto zurück in die Gegenwart), also
   * hätte ein Feld, das erst beim Speichern wirkt, keinen Weg in den Bestand. Der Schalter
   * hier ruft denselben Dienst wie der in der Liste, und dieser Zustand hält nur nach, was
   * danach dasteht — sonst zeigte der Dialog den alten Stand weiter, bis man ihn schliesst.
   */
  const [aktiv, setAktiv] = useState(true);
  /** Welches Konto gerade im Aufloesen-Dialog steht, samt der Zaehlung dazu. */
  const [aufloesen, setAufloesen] = useState<{ konto: Zahlungskonto; loeschung: Kontoloeschung } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  function toggleInhaber(id: string) {
    setInhaberIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }
  const verbindung = editId ? verbindungen.get(editId) : undefined;

  async function trennen() {
    if (!verbindung) return;
    await onTrennen(verbindung);
    setOffen(false);
  }

  function bearbeiten(k: Zahlungskonto) {
    setEditId(k.id);
    setBezeichnung(k.bezeichnung);
    setTyp(k.typ);
    setKlasse(k.klasse);
    setIban(k.iban ?? "");
    setInhaberIds([...k.inhaberIds]);
    setSaldoText(String(minorZuMajor(k.saldo, geld.waehrung)));
    setAktiv(istAktiv(k));
    setFehler(null);
    setOffen(true);
  }
  async function speichern() {
    setFehler(null);
    try {
      await kontoAnlegen(
        { bezeichnung, typ, klasse, iban, inhaberIds, saldo: geld.parse(saldoText) ?? 0 },
        editId ?? undefined,
      );
      setOffen(false);
      onChange();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }

  return (
    <>
    <Card action={<Button variant="primary" plus onClick={() => setAnlegen(true)}>{t("einstellungen.konto.anlegen")}</Button>}>
      {konten.length === 0 && !geladen ? (
        <div className="muted">{t("einstellungen.konto.leer")}</div>
      ) : konten.length === 0 ? (
        // Das ist der erste Schritt der Einrichtung — wer hier landet, fängt gerade an.
        // Zwei Wege, und beide gehören genannt: von Hand anlegen, oder eine Datei
        // einlesen, die ihre Konten selbst mitbringt.
        <LeererZustand
          kopf={t("einstellungen.konto.leer")}
          aktionen={
            <>
              <Button variant="primary" plus onClick={() => setAnlegen(true)}>{t("einstellungen.konto.anlegen")}</Button>
              {onNavigate && (
                <Button onClick={() => onNavigate("import")}>
                  {t("einrichtung.zuBereich", { bereich: t("shell.navImport") })}
                </Button>
              )}
            </>
          }
        >
          {t("einstellungen.konto.leerErklaerung")}
        </LeererZustand>
      ) : (
        <DataTable
          onRowClick={(k: Zahlungskonto) => setZeilenVon(zeilenVon === k.id ? null : k.id)}
          istAktiv={(k: Zahlungskonto) => k.id === zeilenVon}
          columns={[
            {
              key: "bezeichnung",
              label: t("einstellungen.konto.spalteBezeichnung"),
              // Die ganze Zeile führt weiter, der Name zeigt es an (`DataTable`,
              // Bezeichner). Bis 2026-11-11 war nur der Name ein Link und die Zeile
              // daneben stumm — anders als in jeder anderen Tabelle.
              render: (k: Zahlungskonto) => (
                <Zeile inline umbruch={false}>
                  <span className="zeilenname">{k.bezeichnung}</span>
                  {/* Die Marke steht NEBEN dem Namen und nicht in einer eigenen Spalte:
                      der Zustand ist selten, eine Spalte dafuer waere in jeder Zeile
                      leer — und hier liest es sich als das, was es ist, ein Teil der
                      Identitaet des Kontos. Die Zeile bleibt ansonsten normal lesbar:
                      ein ausgegrautes Konto saehe nach „nicht benutzbar" aus, und
                      benutzbar ist es sehr wohl, nur nicht fuer Neues. */}
                  {!istAktiv(k) && <Pill variant="neutral">{t("konten.stillgelegt")}</Pill>}
                </Zeile>
              ),
            },
            { key: "typ", label: t("einstellungen.konto.spalteTyp"), render: (k) => t(`einstellungen.konto.typ.${k.typ}`) },
            {
              key: "klasse",
              label: t("einstellungen.konto.spalteKlasse"),
              render: (k) => t(`einstellungen.konto.klasse.${k.klasse}`),
            },
            {
              key: "verbindung",
              label: t("konten.spalteVerbindung"),
              render: (k) =>
                verbindungen.has(k.id) ? (
                  <Pill variant="ok">{t("konten.online")}</Pill>
                ) : (
                  <Pill variant="neutral">{t("konten.offline")}</Pill>
                ),
            },
            { key: "iban", label: t("einstellungen.konto.spalteIban"), render: (k) => k.iban ?? "—" },
            { key: "inhaber", label: t("einstellungen.konto.spalteInhaber"), render: (k) => (k.inhaberIds.length ? k.inhaberIds.map((id: string) => personName.get(id) ?? "?").join(", ") : "—") },
            // EINE Zahl je Konto, der reale Stand. Anfangsbestand und Bewegungen standen bis
            // 2026-11-12 als eigene Spalten daneben — die Rechnung dahinter, keine Auskunft
            // über das Konto, und sie schoben die Spalte, um die es geht, aus dem Bild. Den
            // Anfangsbestand pflegt der Bearbeiten-Dialog, die Bewegungen zeigt der Auszug.
            { key: "real", label: `${t("einstellungen.konto.spalteKontostand")} ${geld.symbol}`, align: "right", render: (k: Zahlungskonto) => <span style={{ fontWeight: "var(--fw-bold)" }}>{geld.format(stand.get(k.id)?.realerStand ?? k.saldo)}</span> },
            { key: "_e", label: "", align: "right", render: (k) => <IconButton icon="bearbeiten" label={t("einstellungen.bearbeiten")} onClick={() => bearbeiten(k)} /> },
            // **EIN Symbol, immer dasselbe, immer da.** Vorher standen hier drei
            // Aktionen (stilllegen, loeschen, und am stillgelegten Konto zusaetzlich
            // endgueltig loeschen) — drei Dinge, die zusammengehoeren, nebeneinander, und
            // nichts sagte wie. Der Muelleimer konnte fuer jedes Konto mit Geschichte nur
            // ablehnen, und der Icon-Satz wechselte je Zustand.
            //
            // Was moeglich ist, entscheidet jetzt der Dialog. `ton` bleibt normal: dieser
            // Knopf fragt nur — das Zerstoerende steht drinnen und traegt dort seine Farbe.
            {
              key: "_a",
              label: "",
              align: "right",
              render: (k: Zahlungskonto) => (
                <IconButton
                  icon="aufloesen"
                  label={t("konten.aufloesen.knopf")}
                  hinweis={t("konten.aufloesen.knopfHinweis")}
                  onClick={async () => {
                    // Gezaehlt wird beim Oeffnen und nicht beim Laden der Liste: es sind
                    // acht Abfragen je Konto, und zehn Konten fuehrten achtzig davon aus,
                    // um einen Dialog zu fuellen, den fast niemand aufschlaegt.
                    setAufloesen({ konto: k, loeschung: await kontoloeschung(k.id) });
                  }}
                />
              ),
            },
          ]}
          rows={konten}
        />
      )}

      {offen && (
        <Modal
          title={editId ? t("einstellungen.konto.modalBearbeiten") : t("einstellungen.konto.modalAnlegen")}
          onClose={() => setOffen(false)}
          footer={<><Button variant="primary" onClick={speichern}>{t("einstellungen.speichern")}</Button><Button variant="link" onClick={() => setOffen(false)}>{t("einstellungen.abbrechen")}</Button>{fehler && <span className="err">{fehler}</span>}</>}
        >
          {/* Die Verbindung gehört an den Anfang: sie entscheidet, wie viel an diesem
              Konto überhaupt von Hand gilt. IBAN und Bezeichnung kommen bei einem
              Online-Konto von der Bank, und der Stand füllt sich über den Abruf. */}
          <FormField label={t("konten.verbindung.titel")}>
            {verbindung ? (
              <span style={{ display: "flex", gap: "var(--sp-2)", alignItems: "center", flexWrap: "wrap" }}>
                <Pill variant="ok">{t("konten.online")}</Pill>
                <span>{verbindung.zugangName}</span>
                <span className="hinweis">
                  {verbindung.schluessel.replace("|", " · ")}
                  {verbindung.letzterAbrufBis
                    ? ` · ${t("konten.verbindung.abgerufenBis", { datum: verbindung.letzterAbrufBis })}`
                    : ` · ${t("konten.verbindung.nieAbgerufen")}`}
                </span>
                <Button variant="link" onClick={() => void trennen()}>
                  {t("konten.verbindung.trennen")}
                </Button>
              </span>
            ) : (
              <span style={{ display: "flex", gap: "var(--sp-2)", alignItems: "center", flexWrap: "wrap" }}>
                <Pill variant="neutral">{t("konten.offline")}</Pill>
                <span className="hinweis">
                  {t("konten.verbindung.hinweisOffline")}
                </span>
              </span>
            )}
          </FormField>

          {/* Der Zustand steht NEBEN der Verbindung und nach demselben Muster: eine Pille,
              die ihn nennt, ein Satz, der ihn erklärt, und der Weg, ihn zu ändern. Beides
              sind Auskünfte über das Konto als Ganzes und keine Stammdatenfelder — deshalb
              stehen sie über dem Gitter und nicht darin.

              Nur beim BEARBEITEN: ein Konto, das gerade angelegt wird, ist geführt, und ein
              Schalter dafür wäre eine Frage, die sich niemand stellt. */}
          {editId && (
            <FormField label={t("konten.zustandTitel")}>
              <span style={{ display: "flex", gap: "var(--sp-2)", alignItems: "center", flexWrap: "wrap" }}>
                <Pill variant={aktiv ? "ok" : "neutral"}>
                  {aktiv ? t("konten.gefuehrt") : t("konten.stillgelegt")}
                </Pill>
                <span className="hinweis">
                  {aktiv ? t("konten.zustandHinweisGefuehrt") : t("konten.zustandHinweisStill")}
                </span>
                <Button variant="link"
                  title={aktiv ? t("konten.stilllegenHinweis") : t("konten.wiederaufnehmenHinweis")}
                  onClick={async () => {
                    if (aktiv) await kontoStilllegen(editId);
                    else await kontoWiederaufnehmen(editId);
                    setAktiv(!aktiv);
                    onChange();
                  }}
                >
                  {aktiv ? t("konten.stilllegen") : t("konten.wiederaufnehmen")}
                </Button>
              </span>
            </FormField>
          )}

          <div className="form-grid">
            <FormField label={t("einstellungen.konto.feldBezeichnung")} required>
              <input className="field" value={bezeichnung} onChange={(e) => setBezeichnung(e.target.value)} placeholder={t("einstellungen.konto.feldBezeichnungPlaceholder")} />
            </FormField>
            <FormField label={t("einstellungen.konto.feldTyp")}>
              <Auswahl
                ariaLabel={t("einstellungen.konto.feldTyp")}
                wert={typ}
                aufAenderung={(v) => {
                  const neu = v as Kontotyp;
                  setTyp(neu);
                  // Nur beim ANLEGEN nachziehen. Wer ein bestehendes Konto bearbeitet, hat
                  // seine Klasse womöglich bewusst gesetzt — die wegen eines Typwechsels
                  // zurückzusetzen, wäre eine stille Änderung an der Liquiditätsrechnung.
                  if (!editId) setKlasse(klasseVorschlag(neu));
                }}
                optionen={KONTOTYPEN.map((kt) => ({ wert: kt, text: t(`einstellungen.konto.typ.${kt}`) }))}
              />
            </FormField>
            <FormField
              label={t("einstellungen.konto.feldKlasse")}
              hint={t(`einstellungen.konto.klasseHinweis.${klasse}`)}
            >
              <Auswahl
                ariaLabel={t("einstellungen.konto.feldKlasse")}
                wert={klasse}
                aufAenderung={(v) => setKlasse(v as Kontoklasse)}
                optionen={KONTOKLASSEN.map((kk) => ({ wert: kk, text: t(`einstellungen.konto.klasse.${kk}`) }))}
              />
            </FormField>
            <FormField label={t("einstellungen.konto.feldIban")} hint={t("einstellungen.konto.feldIbanHinweis")}>
              <input className="field" value={iban} onChange={(e) => setIban(e.target.value)} placeholder={t("einstellungen.konto.ibanPlatzhalter")} />
            </FormField>
            <FormField label={t("einstellungen.konto.feldKontostand")} hint={t("einstellungen.konto.feldKontostandHinweis")}>
              <input className="field" inputMode="decimal" value={saldoText} onChange={(e) => setSaldoText(e.target.value)} placeholder={geld.format(0)} />
            </FormField>
            <FormField label={t("einstellungen.konto.feldInhaber")}>
              {personen.length === 0 ? (
                <span className="muted">{t("einstellungen.konto.feldInhaberLeer")}</span>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--sp-3)", paddingTop: 4 }}>
                  {personen.map((p) => (
                    <Kaestchen key={p.id} an={inhaberIds.includes(p.id)} aufAendern={() => toggleInhaber(p.id)} style={{ fontSize: "var(--fs-sm)" }}>
                      {p.name}
                    </Kaestchen>
                  ))}
                </div>
              )}
            </FormField>
          </div>
        </Modal>
      )}
      {anlegen && (
        <KontoAnlegenModal
          personen={personen}
          konten={konten}
          onClose={() => setAnlegen(false)}
          onGespeichert={onChange}
        />
      )}
    </Card>

    {/* Die Buchungsliste steht als EIGENE Tabelle unter der Kontentabelle — nicht in ihr.
        Sie bringt eine eigene Karte mit, und eine Karte in einer Karte ergibt zwei
        Rahmen um dieselbe Sache: der Inhalt rückt zweimal ein, und die Trennung, die
        eine Karte leisten soll, wird zur Verschachtelung. Dasselbe Muster wie bei den
        Bankzugängen, wo die Kontenliste ebenfalls daneben steht. */}
    {zeilenVon && (
      <div style={{ marginTop: "var(--gap-card)" }}>
        <HerkunftBereich key={zeilenVon} kontoId={zeilenVon} />
      </div>
    )}
    {aufloesen && (
      <KontoAufloesenModal
        konto={aufloesen.konto}
        loeschung={aufloesen.loeschung}
        onClose={() => setAufloesen(null)}
        onFertig={() => { setAufloesen(null); onChange(); }}
      />
    )}

    </>
  );
}

