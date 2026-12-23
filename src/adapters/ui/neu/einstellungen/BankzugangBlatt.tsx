// Ein Bankzugang: welche Konten daran hängen, ob der Server ihn täglich abruft, wie freigegeben
// wird. Hinter dem Stift: das TAN-Verfahren wechseln, den Zugang löschen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Bankzugangszeile } from "../../../../application";
import { bankzugangAendern, bankzugangLoeschen, type VerwaltungZugangslauf } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Wahlfeld } from "../bausteine/Formular";
import { Knopf } from "../bausteine/Knopf";
import { Liste, Schalterzeile, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { AltZeile, betriebsart } from "./teile";

export function BankzugangBlatt({ z, lauf, onSchliessen }: { z: Bankzugangszeile; lauf?: VerwaltungZugangslauf; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const art = betriebsart();
  const amServer = art === "amServer" || art === "fenster";
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [aendern, setAendern] = useState(false);
  const verfahren = z.tanVerfahren.find((v) => v.id === z.tanGewaehlt)?.name;
  return (
    <Blatt titel={z.name} stelle={z.id} onSchliessen={onSchliessen} onBearbeiten={() => setAendern(true)}>
      {z.freigabeNoetigSeit && <p>{t("neu.einstellungen.freigabeText")}</p>}
      <Liste>
        <Zeile name={t("neu.einstellungen.hatKonten")} klein={z.konten.length > 0 ? z.konten.join(", ") : t("neu.einstellungen.keine")} />
        {z.abgerufenBis && <Zeile name={t("neu.einstellungen.zuletztAbgerufen")} wert={datum.mitJahr(z.abgerufenBis)} />}
        <Zeile name={t("neu.einstellungen.tan")} klein={verfahren ?? t(z.tanVerfahren.length > 0 ? "neu.einstellungen.tanOffen" : "neu.einstellungen.tanUnbekannt")} />
        {amServer && z.kannTaeglich && (
          <Schalterzeile
            name={t("neu.einstellungen.taeglichAbrufen")}
            klein={t("neu.einstellungen.taeglichPasst")}
            an={z.taeglich}
            gesperrt={laeuft}
            onSchalten={(an) => void schreiben(() => bankzugangAendern(z.id, { taeglicherAbruf: an }))}
          />
        )}
        {z.taeglich && lauf?.ergebnis && (
          <Zeile
            name={t("neu.einstellungen.letzterLauf")}
            klein={[t(`neu.einstellungen.lauf.${lauf.ergebnis}`), lauf.fehler && t(`fehler.${lauf.fehler}`)].filter(Boolean).join(". ")}
            wert={lauf.laufAm ? datum.mitJahr(lauf.laufAm) : undefined}
          />
        )}
        {/* Prüfen meldet sich mit der PIN bei der Bank an: das bleibt, wo die Maske dafür steht. */}
        {art !== "vorschau" && <AltZeile name={t("neu.einstellungen.pruefen")} klein={t("neu.einstellungen.pruefenText")} screen="kontenverwaltung" />}
      </Liste>
      <Klage fehler={fehler} />
      {aendern && <Aendern z={z} onSchliessen={() => setAendern(false)} onGeloescht={onSchliessen} />}
    </Blatt>
  );
}

function Aendern({ z, onSchliessen, onGeloescht }: { z: Bankzugangszeile; onSchliessen: () => void; onGeloescht: () => void }) {
  const { t } = useTranslation();
  const vorher = z.tanGewaehlt === undefined ? "" : String(z.tanGewaehlt);
  const [tan, setTan] = useState(vorher);
  const [loeschen, setLoeschen] = useState(false);
  // Was gewählt ist und die Bank nicht mehr nennt, bleibt als Eintrag stehen, sonst wählte das Feld still um.
  const bekannt = z.tanVerfahren.some((v) => String(v.id) === vorher);
  const optionen = [...(bekannt ? [] : [{ wert: vorher, text: t("neu.einstellungen.tanOffen") }]), ...z.tanVerfahren.map((v) => ({ wert: String(v.id), text: v.name }))];
  const amServer = betriebsart() === "amServer" || betriebsart() === "fenster";
  return (
    <Blatt titel={t("neu.einstellungen.zugangAendern", { name: z.name })} onSchliessen={onSchliessen}>
      {z.tanVerfahren.length > 0 && (
        <Formular
          onSpeichern={async () => {
            if (tan !== vorher) await bankzugangAendern(z.id, { tanVerfahrenId: Number(tan) });
            onSchliessen();
          }}
        >
          <Wahlfeld name={t("neu.einstellungen.tan")} wert={tan} optionen={optionen} onAendern={setTan} />
        </Formular>
      )}
      <Knopf zweit onKlick={() => setLoeschen(true)}>
        {t("neu.einstellungen.zugangLoeschen")}
      </Knopf>
      {loeschen && (
        <Rueckfrage
          titel={t("neu.einstellungen.zugangLoeschenTitel", { name: z.name })}
          knopf={t("neu.einstellungen.zugangLoeschen")}
          onTun={() => bankzugangLoeschen(z.id)}
          onFertig={onGeloescht}
          onSchliessen={() => setLoeschen(false)}
        >
          <p>{t("neu.einstellungen.zugangLoeschenText")}</p>
          {amServer && <p>{t("neu.einstellungen.pinMit")}</p>}
        </Rueckfrage>
      )}
    </Blatt>
  );
}
