// Der Knopf der beiden Export-Karten — lokal oder über den Server, je nach Betrieb.
//
// **Lokal** schreibt der Aufruf die Datei in den Download-Ordner (`konfigurationExport`,
// `bestandExport`), wie immer.
//
// **Im Server-Betrieb** geht der Export über die Verwaltung (`serverExportAusgeben`): er verlangt
// das Recht `verwalten` und das Server-Passwort, weil er den ganzen Bestand in einem Rutsch auf
// dieses Gerät zieht — ein gestohlenes, entsperrtes Handy soll das nicht können. Ob das Gerät
// das Recht hat, fragt der Knopf selbst (`ich`); ohne es ist er ausgegraut und sagt warum.
// Ein Gerät, das gar nicht antworten kann (kein Netz), gilt als „darf nicht“: ein Knopf, der
// ins Leere läuft, hilft niemandem.
//
// Das Passwort wird je Export abgefragt und nirgends gemerkt (derselbe Dialog wie in der
// Verwaltung); Fehler (falsch, gesperrt) bleiben im Dialog stehen.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../bausteine";
import {
  bestandExport,
  konfigurationExport,
  serverBetrieb,
  serverExportAusgeben,
  verwaltungIch,
  type ExportErgebnis,
} from "../../dienstzugang";
import { Passwortdialog } from "../bausteine/Passwortdialog";

type Art = "konfiguration" | "bestand";

export function ExportKnopf({
  art,
  beschriftung,
  onErgebnis,
  onFehler,
}: {
  art: Art;
  beschriftung: string;
  onErgebnis: (ergebnis: ExportErgebnis | null) => void;
  onFehler: (text: string | null) => void;
}) {
  const { t } = useTranslation();
  const server = serverBetrieb();
  const [recht, setRecht] = useState<"pruefe" | "ja" | "nein">(server ? "pruefe" : "ja");
  const [laeuft, setLaeuft] = useState(false);
  const [frage, setFrage] = useState(false);

  useEffect(() => {
    if (!server) return;
    let lebt = true;
    verwaltungIch()
      .then((ich) => lebt && setRecht(ich.rechte.includes("verwalten") ? "ja" : "nein"))
      .catch(() => lebt && setRecht("nein"));
    return () => {
      lebt = false;
    };
  }, [server]);

  async function lokal() {
    setLaeuft(true);
    onFehler(null);
    onErgebnis(null);
    try {
      onErgebnis({ art: "pfad", pfad: await (art === "bestand" ? bestandExport() : konfigurationExport()) });
    } catch (e) {
      onFehler(t("einstellungen.export.fehler", { grund: String(e) }));
    } finally {
      setLaeuft(false);
    }
  }

  return (
    <>
      <div>
        <Button
          variant="primary"
          onClick={() => (server ? (onFehler(null), onErgebnis(null), setFrage(true)) : void lokal())}
          laeuft={laeuft}
          disabled={recht !== "ja"}
        >
          {laeuft ? t("einstellungen.export.laeuft") : beschriftung}
        </Button>
      </div>
      {server && recht === "nein" && (
        <p className="muted" style={{ margin: 0 }} data-testid="export-kein-recht">
          {t("einstellungen.export.server.keinRecht")}
        </p>
      )}
      {server && recht === "pruefe" && (
        <p className="muted" style={{ margin: 0 }}>
          {t("einstellungen.export.server.pruefe")}
        </p>
      )}
      {frage && (
        <Passwortdialog
          frage={{
            titel: t("einstellungen.export.server.passwortTitel"),
            text: t("einstellungen.export.server.passwortText"),
            ausfuehren: async (passwort) => {
              // Ein Fehler (falsch, gesperrt) bleibt im Dialog stehen; er zeigt ihn selbst.
              onErgebnis(await serverExportAusgeben(art, passwort));
            },
          }}
          onClose={() => setFrage(false)}
          onErledigt={async () => setFrage(false)}
        />
      )}
    </>
  );
}

/** Wohin die Datei gekommen ist: Pfad (Desktop-App) oder Name des Downloads (Fenster). */
export function Exportergebnis({ ergebnis }: { ergebnis: ExportErgebnis }) {
  const { t } = useTranslation();
  return (
    <p style={{ margin: 0 }}>
      {ergebnis.art === "pfad" ? t("einstellungen.export.fertig") : t("einstellungen.export.server.heruntergeladen")}{" "}
      <code style={{ userSelect: "all", wordBreak: "break-all" }}>{ergebnis.art === "pfad" ? ergebnis.pfad : ergebnis.name}</code>
    </p>
  );
}
