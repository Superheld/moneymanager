// Konten verwalten — Anlegen, Bearbeiten, Löschen, Bankverbindung.
//
// Getrennt von der Konten-ÜBERSICHT, und die Trennung folgt der Frage, was man gerade
// tut: die Übersicht ist die tägliche Sicht auf Stände und Buchungen, das hier ist der
// Ort, an dem ein Konto entsteht oder seine Verbindung bekommt. Deshalb steht sie unter
// Überblick und dieser Screen unter Verwaltung.
//
// Zwei Register: die Konten selbst und die Bankzugänge dahinter. Der Bankabruf-Screen lag
// bis 2026-08-18 unter Import — dort war er nur, weil er als Erprobung entstanden ist.

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Kontostand, Person, Zahlungskonto } from "../../../application";
import {
  bankzugaenge,
  kontozuordnungen,
  kontozuordnungLoeschen,
  stammdaten,
  serverBetrieb,
} from "../../dienstzugang";
import { Bereich } from "../bausteine/Bereich";
import { Card } from "../bausteine";
import { AbgleichBereich } from "./AbgleichBereich";
import { BankzugaengeScreen } from "../fints/BankzugaengeScreen";
import { KontenVerwaltung, type KontoVerbindung } from "./KontenVerwaltung";
import { fehlerMelden } from "../bausteine/Meldungen";
import type { ScreenId } from "../bausteine/AppShell";

/**
 * `onNavigate` ist freiwillig: ohne Konto führt der leere Bereich damit in den Import.
 * Ohne Shell (Tests) steht dort nur der Knopf zum Anlegen.
 */
export function KontenVerwaltungScreen({ onNavigate }: { onNavigate?: (id: ScreenId) => void } = {}) {
  const { t } = useTranslation();
  const [geladen, setGeladen] = useState(false);
  const [personen, setPersonen] = useState<Person[]>([]);
  const [konten, setKonten] = useState<Zahlungskonto[]>([]);
  const [kontostaende, setKontostaende] = useState<readonly Kontostand[]>([]);
  const [verbindungen, setVerbindungen] = useState<Map<string, KontoVerbindung>>(new Map());

  // Zusammen laden und zusammen setzen: gestaffelte setState lassen die abgeleiteten
  // Werte (realer Stand, Inhaber-Namen) kurz gegen leere Listen rechnen.
  async function laden() {
    // Mit dem Server gibt es weder Bankzugänge noch Zuordnungen (Stufe 3): sie lokal zu
    // lesen zeigte Verbindungen des anderen Bestands neben den Konten des Servers.
    const ohneBank = serverBetrieb();
    const [daten, zuordnungen, zugaenge] = await Promise.all([
      stammdaten(),
      ohneBank ? [] : kontozuordnungen(),
      ohneBank ? [] : bankzugaenge(),
    ]);
    setPersonen([...daten.personen]);
    setKonten([...daten.konten]);
    setKontostaende(daten.kontostaende);
    setVerbindungen(
      new Map(
        zuordnungen.map((z) => [
          z.zahlungskontoId,
          {
            zugangId: z.zugangId,
            zugangName: zugaenge.find((b) => b.id === z.zugangId)?.bezeichnung ?? z.zugangId,
            schluessel: z.schluessel,
            letzterAbrufBis: z.letzterAbrufBis,
          },
        ]),
      ),
    );
  }

  useEffect(() => {
    // Schlägt das Laden fehl, bleibt die Liste leer — aber mit Meldung: eine stumme leere
    // Liste sähe aus wie „du hast keine" (siehe `Meldungen`).
    laden().then(() => setGeladen(true)).catch(fehlerMelden);
  }, []);

  const personName = useMemo(() => new Map(personen.map((p) => [p.id, p.name])), [personen]);


  return (
    <Bereich
      titel={t("konten.verwaltungTitel")}
      register={[
        {
          id: "konten",
          label: t("konten.registerKonten"),
          untertitel: t("einstellungen.konto.untertitel"),
          inhalt: () => (
            <KontenVerwaltung
              konten={konten}
              personen={personen}
              personName={personName}
              kontostaende={kontostaende}
              verbindungen={verbindungen}
              onTrennen={async (v) => {
                // Nur die Zuordnung fällt weg — der Zugang bleibt, er kann weitere
                // Konten tragen. Was schon importiert wurde, bleibt ebenfalls stehen.
                await kontozuordnungLoeschen(v.zugangId, v.schluessel);
                await laden();
              }}
              onChange={() => void laden()}
              geladen={geladen}
              onNavigate={onNavigate}
            />
          ),
        },
        {
          id: "abgleich",
          label: t("konten.abgleichBereich.register"),
          untertitel: t("konten.abgleichBereich.untertitel"),
          inhalt: () => <AbgleichBereich />,
        },
        {
          id: "zugaenge",
          label: t("konten.registerZugaenge"),
          untertitel: t("bankzugaenge.untertitel"),
          inhalt: () =>
            // Die Bankzugänge gehören dem Bestand auf diesem Rechner; mit dem Server gibt es
            // sie nicht (Bank kommt mit Stufe 3 dorthin), und lokal anzuzeigen hiesse, den
            // anderen Bestand neben dem des Servers zu zeigen.
            serverBetrieb() ? (
              <Card title={t("konten.registerZugaenge")}>
                <p className="muted" style={{ margin: 0 }}>{t("server.nichtVerfuegbar")}</p>
              </Card>
            ) : (
              <BankzugaengeScreen kontoNamen={new Map(konten.map((k) => [k.id, k.bezeichnung]))} />
            ),
        },
      ]}
    />
  );
}
