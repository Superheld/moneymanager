// Eine Buchung dieser Rücklage zuordnen, von ihr aus gesucht. Ohne Kategorie ist das der einzige
// Weg, auf dem sie etwas trägt; mit einer trägt sie so, was woanders einsortiert ist.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Zuordenbar } from "../../../../application";
import { ruecklageZuordnen, zuordenbareBuchungen } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useNachruecken } from "../bausteine/Abhakliste";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { Textfeld } from "../bausteine/Formular";
import { HAENGT_AN_ALLEM, useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Betrag } from "../bausteine/Zahlen";
import { Geladenes } from "../bausteine/Zustaende";
import { useGefragt } from "./teile";

const kennung = (z: Zuordenbar) => `${z.buchungId} ${z.kategorieId}`;

export function Zuordnen({ ruecklageId }: { ruecklageId: string }) {
  const { t } = useTranslation();
  const [suche, setSuche] = useState("");
  const gefragt = useGefragt(suche);
  const { stand, nochmal } = useFrisch(() => zuordenbareBuchungen(ruecklageId, gefragt), `${ruecklageId} ${gefragt}`, HAENGT_AN_ALLEM);
  const giltTipp = useNachruecken((stand.wert ?? []).map(kennung).join(" "));
  return (
    <>
      <Textfeld name={t("neu.ruecklagen.suche")} wert={suche} onAendern={setSuche} />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(zeilen) => (
          <Liste leer={t("neu.ruecklagen.nichtsZuzuordnen")}>
            {zeilen.map((z) => (
              <Treffer key={kennung(z)} z={z} ruecklageId={ruecklageId} giltTipp={giltTipp} />
            ))}
          </Liste>
        )}
      </Geladenes>
    </>
  );
}

function Treffer({ z, ruecklageId, giltTipp }: { z: Zuordenbar; ruecklageId: string; giltTipp: () => boolean }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const benannt = useBuchungsname();
  const { laeuft, fehler, schreiben } = useSchreiben();
  // Geschrieben, aber noch zu sehen, bis die Liste neu da ist.
  const [fertig, setFertig] = useState(false);
  const zuordnen = async () => {
    if (fertig || !giltTipp()) return;
    if (await schreiben(() => ruecklageZuordnen({ istbuchungId: z.buchungId, kategorieId: z.kategorieId, ruecklageId }))) setFertig(true);
  };
  return (
    <Zeile
      name={<b>{benannt(z.name)}</b>}
      klein={`${datum.mitJahr(z.datum)} ${z.kategorie}`}
      wert={<Betrag cent={z.betrag} vorzeichen />}
      aktionen={
        <>
          <Knopf zweit gesperrt={laeuft || fertig} onKlick={() => void zuordnen()}>
            {t("neu.ruecklagen.gehoertDazu")}
          </Knopf>
          <Klage fehler={fehler} />
        </>
      }
    />
  );
}
