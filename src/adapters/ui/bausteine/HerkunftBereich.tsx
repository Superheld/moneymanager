// Woher die Zeilen eines Kontos kommen — die Rohdaten hinter den Buchungen.
//
// Der Auszug zeigt, was IM KONTO steht. Hier steht, was HEREINKAM: jede eingelesene Zeile
// mit ihrem Lauf und ihrem Schicksal, auch die weggelegten. Sie liegen alle in der
// Datenbank, waren aber nirgends je Konto sichtbar — die Import-Inbox zeigt nur
// Weggelegtes aus Dateien, und die Abruf-Historie sah man nur einmal, im Dialog direkt
// nach dem Abruf.
//
// **Läufe ohne Wirkung bleiben in der Liste, gekennzeichnet.** Der Rückgriff holt bei
// jedem Abruf einige Tage doppelt, damit nachgetragene Buchungen nicht verlorengehen; die
// Mehrzahl aller Läufe bringt deshalb nichts Neues. Sie wegzulassen sähe aus, als wäre nie
// abgerufen worden — und genau das ist die Frage, mit der man hierherkommt. Sie stehen
// deshalb da und tragen einen Vermerk; sortieren kann man ohnehin nach jeder Spalte.
//
// **Seitenweise, neueste zuerst** (seit 2026-12-07). Zeilen und Importe wachsen mit jedem
// Abruf; bis dahin kamen die Rohzeilen ALLER Konten auf einmal, und hier wurde gewählt und
// gefiltert. Jetzt filtert `herkunftszeilenLaden` über alle Zeilen des Kontos und liefert
// einen Ausschnitt, „Weitere laden" hängt den nächsten an (`useSeitenweise`). Sortiert
// eine Spalte, dann das Geladene.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Herkunftsseite, Herkunftsstatus, Herkunftszeile, Laufbefund } from "../../../application";
import { zurueckholen, type Umsatz } from "../../../application/import";
import { herkunftslaeufe, herkunftszeilen, umsatzSpeichern } from "../../dienstzugang";
import { Card, Pill, Button } from ".";
import { Zeilenauswahl } from "./Zeilenauswahl";
import { DataTable } from "./DataTable";
import { useDatum, useGeld } from "./einstellungenKontext";
import { geldFarbe } from "./geldFarbe";
import { Umschalter } from "./Umschalter";
import { fehlerMelden } from "./Meldungen";
import { Stapel } from "./Anordnung";
import { useSeitenweise } from "./useSeitenweise";
import { WeitereLaden } from "./WeitereLaden";

/** Die Importe als Ausschnitt in der Form, die `useSeitenweise` liest. */
interface Laufausschnitt {
  readonly zeilen: readonly Laufbefund[];
  readonly treffer: number;
}

/**
 * Was für ein Konto hereinkam — in zwei Lesarten, und der Unterschied ist der Punkt.
 *
 * **Ohne `zugangId`** (unter der Kontenliste): EINE Tabelle mit allen Zeilen
 * des Kontos, aus jeder Quelle, dazu die Filter. Die Frage dort ist „was steht für dieses
 * Konto überhaupt in der Datenbank" — und darauf wäre eine nach Abrufen getrennte Antwort
 * keine Antwort. Die Läufe stehen hier bewusst NICHT: sie zerlegen genau die Liste, die
 * man am Stück sehen will. Aus welchem Import eine Zeile kam, sagt ihre Spalte.
 *
 * **Mit `zugangId`** (unter einem Bankzugang): die Importe DIESES Zugangs als eigene
 * Tabelle, und die Zeilen erst, wenn einer davon gewählt ist. Die Frage dort ist eine
 * andere: „was hat dieser Abruf gebracht". Wer ihr nachgeht, will die Importe
 * nebeneinander vergleichen — ein Stapel aller Zeilen beantwortet sie nicht.
 *
 * Er steht IMMER unter der Zeile, die ihn geöffnet hat, und führt keine eigene Kontowahl
 * — deshalb ist `kontoId` Pflicht. Es gab einmal ein Register „Herkunft" mit eigener
 * Kontowahl davor; seit die Kontentabelle selbst aufklappt, stellte es dieselbe Frage ein
 * zweites Mal und ist entfallen.
 */
export function HerkunftBereich({
  kontoId,
  zugangId,
}: {
  /** Das Konto, dessen Zeilen gezeigt werden. Pflicht — siehe Kopf. */
  kontoId: string;
  zugangId?: string;
}) {
  /** Welcher Lauf seine Zeilen zeigt. Nur im Zugangs-Fall überhaupt wählbar. */
  const [laufId, setLaufId] = useState<string | null>(null);
  const { t } = useTranslation();
  const geld = useGeld();
  // Der Lauf trägt sein Datum voll aus (`mitJahr`), die Zeile darunter mit
  // zweistelligem Jahr — dort ist die Spalte schmal und der Lauf steht daneben.
  const datum = useDatum();
  const [filter, setFilter] = useState<Herkunftsstatus>("alle");
  /**
   * Nach QUELLE eingrenzen — auf der Kontenseite, wo die Importliste bewusst fehlt.
   *
   * Dort steht alles in EINER Tabelle, und die Frage „was kam eigentlich aus der Bank und
   * was aus einer Datei" muss trotzdem beantwortbar bleiben. Über die Zeilen zu blättern
   * und die Herkunftsspalte zu lesen ist keine Antwort.
   */
  const [quelle, setQuelle] = useState<string>("alle");

  /**
   * Die Importe — nur unter einem Zugang gezeigt (siehe Kopf), also nur dort geholt.
   */
  const laeufe = useSeitenweise<Laufbefund, Laufausschnitt>(
    zugangId
      ? (seite) => herkunftslaeufe(kontoId, zugangId, seite).then((l) => ({ zeilen: l.laeufe, treffer: l.treffer }))
      : null,
    { schluessel: `${kontoId}|${zugangId ?? ""}`, filter: [], zeilenId: (l) => l.lauf.id },
  );

  /**
   * Die Rohzeilen. Unter einem Zugang erst, wenn ein Import gewählt ist — vorher steht
   * nur der Satz, dass man einen wählen soll, und es gibt nichts zu holen.
   */
  const zeilen = useSeitenweise<Herkunftszeile, Herkunftsseite>(
    zugangId && !laufId
      ? null
      : (seite) => herkunftszeilen(kontoId, { zugangId, laufId: laufId ?? undefined, quelle, status: filter }, seite),
    { schluessel: kontoId, filter: [zugangId, laufId, quelle, filter], zeilenId: (z) => z.umsatz.id },
  );

  const quellen = zeilen.stand?.quellen ?? [];
  const alleLaeufe = laeufe.stand?.zeilen ?? [];
  const gefiltert = zeilen.stand?.zeilen ?? [];
  /**
   * Gibt es das Konto? Ohne Zugang sagt es die Antwort der Zeilen (`null`: unbekannt).
   * Unter einem Zugang kommt das Konto aus dessen Liste und steht fest.
   */
  const aktiv = zugangId ? true : zeilen.stand !== null;

  async function zurueck(umsatz: Umsatz) {
    try {
      await umsatzSpeichern(zurueckholen(umsatz));
      await Promise.all([zeilen.neuLaden(), laeufe.neuLaden()]);
    } catch (e) {
      fehlerMelden(e);
    }
  }

  return (
    <Stapel abstand={4}>

      {aktiv && (
        <>
          {/* Die IMPORTE dieses Zugangs — eine eigene Tabelle, in der man sie
              nebeneinander vergleichen kann. Nur hier: unter der Kontenliste zerlegten
              sie die Zeilenliste, die man dort am Stück sehen will. */}
          {zugangId && (
          <Card title={t("konten.herkunft.laeufeTitel")}>
            {alleLaeufe.length === 0 ? (
              <div className="hinweis">{t("konten.herkunft.keineLaeufe")}</div>
            ) : (
              <DataTable
                sortable
                istAktiv={(l: Laufbefund) => l.lauf.id === laufId}
                onRowClick={(l: Laufbefund) => setLaufId(laufId === l.lauf.id ? null : l.lauf.id)}
                columns={[
                  {
                    key: "zeitpunkt",
                    label: t("konten.herkunft.spalteImport"),
                    sortValue: (l: Laufbefund) => l.lauf.zeitpunkt,
                    render: (l: Laufbefund) => datum.mitJahr(l.lauf.zeitpunkt),
                  },
                  {
                    key: "quelle",
                    label: t("konten.detail.herkunft"),
                    render: (l: Laufbefund) => <Pill variant="neutral">{l.lauf.quelle}</Pill>,
                  },
                  { key: "zeilen", label: t("konten.herkunft.spalteZeilen"), align: "right" as const },
                  { key: "verbucht", label: t("konten.herkunft.status.verbucht"), align: "right" as const },
                  { key: "offen", label: t("konten.herkunft.status.neu"), align: "right" as const },
                  { key: "weggelegt", label: t("konten.herkunft.filter.weggelegt"), align: "right" as const },
                  {
                    key: "_wirkung",
                    label: "",
                    // Der Rückgriff holt bei jedem Abruf einige Tage doppelt, damit
                    // nachgetragene Buchungen nicht verlorengehen; die Mehrzahl aller Läufe
                    // bringt deshalb nichts Neues. Sie bleiben in der Liste — verschwiegen
                    // sähe es aus, als wäre nie abgerufen worden — und sind als solche
                    // gekennzeichnet.
                    render: (l: Laufbefund) =>
                      l.verbucht === 0 && l.offen === 0 ? (
                        <span className="muted" style={{ fontSize: "var(--fs-2xs)" }}>
                          {t("konten.herkunft.nichtsNeues")}
                        </span>
                      ) : null,
                  },
                ]}
                rows={[...alleLaeufe]}
              />
            )}
            <WeitereLaden geladen={alleLaeufe.length} gesamt={laeufe.stand?.treffer ?? 0} laedt={laeufe.laedt} onLaden={laeufe.weitereLaden} />
          </Card>
          )}

          {/* Die Rohzeilen. Der Filter ist der Punkt: weggelegte Zeilen waren bisher
              nirgends je Konto zu sehen.
              Unter einem Zugang erscheinen sie erst NACH der Wahl eines Imports: dort
              lautet die Frage „was hat dieser Abruf gebracht", und ein Stapel aller Zeilen
              verdeckt sie, statt sie zu beantworten. */}
          {zugangId && !laufId ? (
            <Card>
              <div className="hinweis">
                {alleLaeufe.length === 0
                  ? t("konten.herkunft.keineLaeufeZugang")
                  : t("konten.herkunft.laufWaehlen")}
              </div>
            </Card>
          ) : (
          <Card>
            <div style={{ display: "flex", gap: "var(--sp-2)", marginBottom: "var(--sp-2)", flexWrap: "wrap", alignItems: "center" }}>
              <Umschalter
                label={t("konten.herkunft.filterWahl")}
                optionen={(["alle", "verbucht", "weggelegt", "offen"] as const).map((f) => ({ wert: f, text: t(`konten.herkunft.filter.${f}`) }))}
                wert={filter}
                aufAendern={setFilter}
              />

              {/* Nach Quelle eingrenzen — nur wo es überhaupt mehrere gibt. Ein Filter mit
                  einer einzigen Möglichkeit fragt nach etwas, das schon feststeht.
                  Unter einem Zugang entfällt er: dort steht die Quelle über die Wahl des
                  Imports ohnehin fest. */}
              {!zugangId && quellen.length > 1 && (
                <Zeilenauswahl
                  label={t("konten.detail.herkunft")}
                  wert={quelle}
                  onChange={setQuelle}
                  moeglichkeiten={[
                    { wert: "alle", text: t("konten.herkunft.filter.alle") },
                    ...quellen.map((q) => ({ wert: q, text: q })),
                  ]}
                />
              )}
            </div>

            {!zeilen.stand ? (
              <div className="hinweis">{t("weitereLaden.laedt")}</div>
            ) : gefiltert.length === 0 ? (
              <div className="hinweis">{t("konten.herkunft.keineZeilen")}</div>
            ) : (
              <DataTable
                columns={[
                  { key: "datum", label: t("konten.spalteDatum"), render: (z) => datum.kurz(z.umsatz.buchungstag) },
                  {
                    key: "bez", label: t("konten.spalteBeschreibung"), maxWidth: 280,
                    render: (z) => z.umsatz.gegenpartei || z.umsatz.verwendungszweck || "—",
                  },
                  {
                    key: "betrag", label: `${t("konten.spalteBetrag")} ${geld.symbol}`, align: "right",
                    sortValue: (z) => z.umsatz.betrag,
                    render: (z) => (
                      <span className="num" style={{ fontWeight: 700, color: geldFarbe(z.umsatz.betrag) }}>
                        {geld.format(z.umsatz.betrag, { mitVorzeichen: true })}
                      </span>
                    ),
                  },
                  {
                    key: "status", label: t("konten.herkunft.spalteStatus"),
                    render: (z) => (
                      <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        <Pill variant={z.umsatz.status === "verbucht" ? "ok" : z.umsatz.status === "neu" ? "warn" : "neutral"}>
                          {t(`konten.herkunft.status.${z.umsatz.status}`)}
                        </Pill>
                        {/* Der Widerspruch, den man sonst nie sieht: der Umsatz sagt
                            „verbucht", die Buchung dazu gibt es nicht mehr. */}
                        {z.umsatz.status === "verbucht" && !z.gebucht && (
                          <Pill variant="warn">{t("konten.herkunft.buchungFehlt")}</Pill>
                        )}
                      </span>
                    ),
                  },
                  { key: "quelle", label: t("konten.detail.herkunft"), render: (z) => z.lauf?.quelle ?? "—" },
                  {
                    key: "_a", label: "", align: "right", sortable: false,
                    render: (z) =>
                      z.umsatz.status === "verworfen" || z.umsatz.status === "duplikat" ? (
                        <Button variant="link" style={{ padding: 0, fontSize: "var(--fs-xs)" }} onClick={() => void zurueck(z.umsatz)}>
                          {t("konten.herkunft.zurueckholen")}
                        </Button>
                      ) : null,
                  },
                ]}
                rows={[...gefiltert]}
              />
            )}
            {zeilen.stand && (
              <WeitereLaden geladen={gefiltert.length} gesamt={zeilen.stand.treffer} laedt={zeilen.laedt} onLaden={zeilen.weitereLaden} />
            )}
          </Card>
          )}
        </>
      )}
    </Stapel>
  );
}
