// Ein Konto an seinem Bankzugang: bis wann es abgerufen ist, und wie man es wieder löst. Das
// Umsatzformat wählt die App von selbst; die Handwahl ist zur Fehlersuche da.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Bankverbindung, Bankzugangszeile, Formatwahl } from "../../../../application";
import { kontozuordnungLoeschen, umsatzformatSetzen } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Wahlfeld } from "../bausteine/Formular";
import { Knopf } from "../bausteine/Knopf";
import { Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";

export function VerbindungBlatt({ z, v, onSchliessen }: { z: Bankzugangszeile; v: Bankverbindung; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const [format, setFormat] = useState<Formatwahl>(v.formatwahl);
  const [loesen, setLoesen] = useState(false);
  // Was die Bank nicht kann, steht nicht zur Wahl: eine Festlegung darauf liesse jeden Abruf leer
  // laufen. Was schon gewählt ist, bleibt stehen, auch wenn sie es nicht mehr nennt.
  const formate = (["automatisch", "CAMT", "MT940"] as const).filter((f) => f === "automatisch" || f === v.formatwahl || (f === "CAMT" ? z.kannCamt : z.kannMt940));
  return (
    <Blatt titel={v.name} stelle={v.schluessel} onSchliessen={onSchliessen}>
      <Liste>
        <Zeile name={t("neu.bank.beiDerBank")} klein={v.schluessel.replace("|", " ").trim()} />
        <Zeile name={t("neu.einstellungen.zuletztAbgerufen")} wert={v.abgerufenBis ? datum.mitJahr(v.abgerufenBis) : t("neu.bank.nochNie")} />
      </Liste>
      <Knopf zweit onKlick={() => setLoesen(true)}>
        {t("neu.bank.loesen")}
      </Knopf>
      {formate.length > 1 && (
        <Aufklapper text={t("neu.bank.fehlersuche")}>
          <Formular
            onSpeichern={async () => {
              if (format !== v.formatwahl) await umsatzformatSetzen(z.id, v.schluessel, format);
              onSchliessen();
            }}
          >
            <Wahlfeld name={t("neu.bank.format")} wert={format} onAendern={(w) => setFormat(w as Formatwahl)} optionen={formate.map((f) => ({ wert: f, text: f === "automatisch" ? t("neu.bank.formatSelbst") : t("neu.bank.formatNur", { format: f }) }))} />
          </Formular>
        </Aufklapper>
      )}
      {loesen && (
        <Rueckfrage titel={t("neu.bank.loesenTitel", { name: v.name })} knopf={t("neu.bank.loesen")} onTun={() => kontozuordnungLoeschen(z.id, v.schluessel)} onFertig={onSchliessen} onSchliessen={() => setLoesen(false)}>
          <p>{t("neu.bank.loesenText")}</p>
        </Rueckfrage>
      )}
    </Blatt>
  );
}
