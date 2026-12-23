// Alle Buchungen als Datei ausgeben. Die Warnung steht VOR dem Knopf: sie entscheidet, ob man ihn
// drücken will.
//
// Allein schreibt die App die Datei selbst. Mit dem Server geht es über die Verwaltung: Recht
// `verwalten` und Server-Passwort, im selben Dialog wie überall (`Passwortdialog`); eine eigene
// Maske dafür gibt es hier nicht.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { bestandExport, serverExportAusgeben, type ExportErgebnis } from "../../../dienstzugang";
import { Passwortdialog } from "../../bausteine/Passwortdialog";
import { Blatt } from "../bausteine/Blatt";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Geladenes } from "../bausteine/Zustaende";
import { betriebsart, darfVerwalten } from "./teile";

export function Ausfuhr({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const allein = betriebsart() === "allein";
  const { stand, nochmal } = useFrisch(async () => ({ darf: allein || (await darfVerwalten()) }), "recht", {});
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [ergebnis, setErgebnis] = useState<ExportErgebnis | null>(null);
  const [passwort, setPasswort] = useState(false);

  const ausgeben = () => {
    setErgebnis(null);
    if (!allein) return setPasswort(true);
    void schreiben(async () => setErgebnis({ art: "pfad", pfad: await bestandExport() }));
  };

  return (
    <Blatt titel={t("neu.einstellungen.ausfuhr")} onSchliessen={onSchliessen}>
      <p>{t("neu.einstellungen.ausfuhrText")}</p>
      <p className="n-falsch">{t("neu.einstellungen.ausfuhrWarnung")}</p>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ darf }) =>
          darf ? (
            <Knopf amOrt gesperrt={laeuft} onKlick={ausgeben}>
              {t("neu.einstellungen.ausfuhrKnopf")}
            </Knopf>
          ) : (
            <p className="n-leise">{t("neu.einstellungen.ausfuhrKeinRecht")}</p>
          )
        }
      </Geladenes>
      <Klage fehler={fehler} />
      {ergebnis && (
        <p role="status" className="n-umbruch">
          {t("neu.einstellungen.ausfuhrFertig")} {ergebnis.art === "pfad" ? ergebnis.pfad : ergebnis.name}
        </p>
      )}
      {passwort && (
        <Passwortdialog
          frage={{
            titel: t("neu.einstellungen.ausfuhr"),
            text: t("neu.einstellungen.ausfuhrPasswort"),
            // Ein Fehler (falsch, gesperrt) bleibt im Dialog stehen; er zeigt ihn selbst.
            ausfuehren: async (p) => setErgebnis(await serverExportAusgeben("bestand", p)),
          }}
          onClose={() => setPasswort(false)}
          onErledigt={async () => setPasswort(false)}
        />
      )}
    </Blatt>
  );
}
