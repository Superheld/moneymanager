// Einstellungen — Personalisierung (Sprache & Währung, Personen), Kategorien,
// Verschlüsselung, Über die App (Version, Aktualisierung, Experimente), Export. Anlegen UND
// Bearbeiten je im Modal (gleiche Maske, vorbefüllt). Reload-fest über die SQLite-Repos.
//
// Zwei Bereiche sind hier ausgezogen: die Kategorie-Erkennung nach „Training" und die
// Konten nach „Konten". Beides ist keine Einstellung, sondern eigene Arbeit — ein Konto
// hat einen Stand, eine Bankverbindung und bald einen Abruf auf Knopfdruck.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type Kategorie,
  type Person,
} from "../../../application";
import {
  stammdaten,
} from "../../dienstzugang";
import { Bereich } from "../bausteine/Bereich";
import { VerschluesselungCard } from "../zugang/VerschluesselungCard";
import { ExportCard } from "./ExportCard";
import { BestandsexportCard } from "./BestandsexportCard";
import { Card } from "../bausteine";
import { ServerKarte } from "./ServerKarte";
import { fensterBetrieb, serverBetrieb } from "../../dienstzugang";
import { FensterKarte } from "./FensterKarte";
import { KonfigurationImportCard } from "./KonfigurationImportCard";
import {
  useExperimentSchalter,
} from "../bausteine/einstellungenKontext";
import { RegionCard, ExperimenteCard, AktualisierungCard } from "./VerhaltenKarten";
import { PersonenCard, KategorienCard } from "./StammdatenKarten";


export function EinstellungenScreen({ onSperren }: { onSperren?: () => void }) {
  const { t } = useTranslation();
  // Nur zum Lesen: das Export-Register gibt es erst, wenn das Experiment an ist. Der
  // Hook liest aus dem Kontext, kostet also nichts, obwohl ihn die Experimente-Karte
  // weiter unten ebenfalls zieht.
  const { experimente } = useExperimentSchalter();
  const [personen, setPersonen] = useState<Person[]>([]);
  const [kategorien, setKategorien] = useState<Kategorie[]>([]);
  // Im Fenster (Browser, vom Server ausgeliefert) gibt es nicht, was nur die Desktop-App hat:
  // Passphrase und Sperre, den Updater und die Wahl zwischen zwei Beständen.
  const imFenster = fensterBetrieb();

  async function laden() {
    const d = await stammdaten();
    setPersonen([...d.personen]);
    setKategorien([...d.kategorien]);
  }
  useEffect(() => {
    laden();
  }, []);

  return (
    <Bereich
      titel={t("einstellungen.titel")}
      register={[
        // Sprache, Währung und Personen sind Angaben ÜBER den Haushalt — wer er ist und
        // wie er liest. Die Kategorien stehen daneben, weil sie etwas anderes sind: die
        // Ordnung, nach der gebucht wird.
        {
          id: "personalisierung",
          label: t("einstellungen.personalisierung.titel"),
          untertitel: t("einstellungen.personalisierung.untertitel"),
          stapeln: true,
          inhalt: () => (
            <>
              <RegionCard />
              <PersonenCard personen={personen} onChange={laden} />
            </>
          ),
        },
        {
          id: "kategorien",
          label: t("einstellungen.kategorie.titel"),
          untertitel: t("einstellungen.kategorie.untertitel"),
          inhalt: () => <KategorienCard kategorien={kategorien} onChange={laden} />,
        },
        ...(imFenster
          ? []
          : [
              {
                id: "verschluesselung",
                label: t("zugang.kartenTitel"),
                untertitel: t("zugang.kartenText"),
                stapeln: true,
                inhalt: () => <VerschluesselungCard onSperren={onSperren} />,
              },
            ]),
        // Version, Aktualisierung und Experimente beantworten dieselbe Frage: welche
        // Fassung der App läuft hier, und was davon ist eingeschaltet.
        {
          id: "app",
          label: t("einstellungen.app.titel"),
          untertitel: t("einstellungen.app.untertitel"),
          stapeln: true,
          inhalt: () => (
            <>
              {!imFenster && <AktualisierungCard />}
              <ExperimenteCard />
              {imFenster ? <FensterKarte onSperren={onSperren} /> : <ServerKarte />}
            </>
          ),
        },
        // Das Register erscheint erst, wenn das Experiment an ist — ein Reiter, der
        // seinen Inhalt nur mit einem Hinweis „erst einschalten" fuellt, ist ein
        // leeres Versprechen. Der Schalter im Register „Über die App" ist der Weg dorthin.
        ...(experimente.export
          ? [
              {
                id: "export",
                label: t("einstellungen.export.titel"),
                untertitel: t("einstellungen.export.untertitel"),
                stapeln: true,
                // Im Server-Betrieb ist der Export nicht da: er schriebe den Bestand dieses
                // Rechners, während der Bildschirm den des Servers zeigt.
                inhalt: () =>
                  serverBetrieb() ? (
                    <Card title={t("einstellungen.export.titel")}>
                      <p className="muted" style={{ margin: 0 }}>{t("server.nichtVerfuegbar")}</p>
                    </Card>
                  ) : (
                  <>
                    <ExportCard />
                    <BestandsexportCard />
                    {/* Der Import steht UNTER den Exporten und nicht in einem eigenen
                        Register: es ist dieselbe Datei, einmal hinaus und einmal herein.
                        Wer den Reiter „Export" offen hat, hat die Frage schon gestellt. */}
                    <KonfigurationImportCard />
                  </>
                  ),
              },
            ]
          : []),
      ]}
    />
  );
}

