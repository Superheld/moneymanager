// Ein Bankzugang: abrufen, welche Konten daran hängen, ob der Server ihn täglich abruft, wie
// freigegeben wird, und die Anmeldung prüfen. Hinter dem Stift: das TAN-Verfahren wechseln, den Zugang löschen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Bankzugangszeile } from "../../../../application";
import { bankzugangAendern, bankzugangLoeschen, serverBetrieb, vorschauBetrieb, type VerwaltungZugangslauf } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Wahlfeld } from "../bausteine/Formular";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Schalterzeile, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { AbrufBlatt } from "./AbrufBlatt";
import { BankzugangPruefen } from "./BankzugangPruefen";
import { VerbindungBlatt } from "./VerbindungBlatt";

export function BankzugangBlatt({ z, lauf, onSchliessen }: { z: Bankzugangszeile; lauf?: VerwaltungZugangslauf; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const amServer = serverBetrieb();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [aendern, setAendern] = useState(false);
  const [offen, setOffen] = useState<"abrufen" | "pruefen" | null>(null);
  const [schluessel, setSchluessel] = useState<string | null>(null);
  const verbindung = z.verbindungen.find((v) => v.schluessel === schluessel);
  const zu = () => setOffen(null);
  const verfahren = z.tanVerfahren.find((v) => v.id === z.tanGewaehlt)?.name;
  return (
    <Blatt titel={z.name} stelle={z.id} onSchliessen={onSchliessen} onBearbeiten={() => setAendern(true)}>
      {z.freigabeNoetigSeit && <p>{t("neu.einstellungen.freigabeText")}</p>}
      {!vorschauBetrieb() && <Knopf onKlick={() => setOffen("abrufen")}>{t("neu.bank.abrufen")}</Knopf>}
      <Block titel={t("neu.einstellungen.hatKonten")}>
        <Liste leer={t("neu.bank.nochKeinKonto")}>
          {z.verbindungen.map((v) => (
            <Zeile key={v.schluessel} name={v.name} klein={v.abgerufenBis ? t("neu.einstellungen.abgerufen", { datum: datum.mitJahr(v.abgerufenBis) }) : t("neu.bank.nochNie")} weiter={t("neu.ansehen")} onKlick={() => setSchluessel(v.schluessel)} />
          ))}
        </Liste>
      </Block>
      <Liste>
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
        {!vorschauBetrieb() && <Zeile name={t("neu.einstellungen.pruefen")} klein={t("neu.einstellungen.pruefenText")} weiter={t("neu.oeffnen")} onKlick={() => setOffen("pruefen")} />}
      </Liste>
      <Klage fehler={fehler} />
      {offen === "abrufen" && <AbrufBlatt zugangId={z.id} onSchliessen={zu} />}
      {offen === "pruefen" && <BankzugangPruefen z={z} onSchliessen={zu} />}
      {verbindung && <VerbindungBlatt z={z} v={verbindung} onSchliessen={() => setSchluessel(null)} />}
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
  const amServer = serverBetrieb();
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
