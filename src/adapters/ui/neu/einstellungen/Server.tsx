// Der Server: verbinden, ein- und ausschalten, trennen (Desktop-App) und, mit dem Recht
// `verwalten`, seine Geräte und Geheimnisse (`Serververwaltung.tsx`).
//
// **Nichts geschieht von selbst.** Die App fragt den Server nur, wenn jemand „Verbinden“ oder
// „Freigabe prüfen“ antippt, und arbeitet erst mit ihm, wenn der Schalter an ist: nach draussen
// zu sprechen ist eine Handlung (`CLAUDE.md`, „Was die App nach draussen spricht“).
//
// Ein Wechsel lädt die Oberfläche neu (`ui/bausteine/neuladen.ts`).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { adresseFuerDiesenBau, serverAbmelden, serverAnmelden, serverAnschluss, serverBetriebSchalten, serverFreigabePruefen } from "../../../dienstzugang";
import { oberflaecheNeuLaden } from "../../bausteine/neuladen";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Textfeld } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { Liste, Schalterzeile, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Geladenes } from "../bausteine/Zustaende";
import { Serververwaltung } from "./Serververwaltung";
import { betriebsart } from "./teile";

/** Was davon zu sehen ist. Das Token gehört nicht dazu und kommt nicht in den Zustand. */
interface Anschluss {
  readonly adresse: string;
  readonly geraetename: string;
  readonly freigabecode: string | null;
  readonly freigegeben: boolean;
  readonly betrieb: boolean;
}

async function anschlussLaden(): Promise<{ anschluss: Anschluss | null }> {
  const a = await serverAnschluss();
  return { anschluss: a && { adresse: a.adresse, geraetename: a.geraetename, freigabecode: a.freigabecode, freigegeben: a.freigegeben, betrieb: a.betrieb } };
}

export function Server({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const art = betriebsart();
  return (
    <Blatt titel={t(art === "allein" ? "neu.einstellungen.serverVerbinden" : "neu.einstellungen.server")} onSchliessen={onSchliessen}>
      {art !== "fenster" && <Verbindung />}
      {art !== "allein" && <Serververwaltung />}
    </Blatt>
  );
}

function Verbindung() {
  const { stand, nochmal } = useFrisch(anschlussLaden, "anschluss", {});
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {({ anschluss: a }) => (!a ? <Verbinden onVerbunden={nochmal} /> : a.freigegeben ? <Verbunden a={a} onGeaendert={nochmal} /> : <Wartet a={a} onGeaendert={nochmal} />)}
    </Geladenes>
  );
}

function Verbinden({ onVerbunden }: { onVerbunden: () => void }) {
  const { t } = useTranslation();
  const [adresse, setAdresse] = useState("");
  const [name, setName] = useState(() => t("neu.einstellungen.anschluss.geraetVorgabe"));
  return (
    <>
      <p>{t("neu.einstellungen.anschluss.text")}</p>
      <Formular
        satz={t("neu.einstellungen.anschluss.heisst", { name })}
        annahmen={<Textfeld name={t("neu.einstellungen.anschluss.geraet")} wert={name} onAendern={setName} pflicht />}
        knopf={t("neu.einstellungen.anschluss.verbinden")}
        onSpeichern={async () => {
          // Vor dem Netz: eine abgelehnte Adresse wird gar nicht erst angesprochen, und der Satz
          // sagt warum. Er ist derselbe, den `fehlerNachricht` für diesen Fehler hat.
          const befund = adresseFuerDiesenBau(adresse);
          if (!befund.ok) return t(`server.adresseAbgelehnt.${befund.grund}`);
          if (!name.trim()) return t("neu.einstellungen.anschluss.ohneName");
          await serverAnmelden(adresse, name);
          onVerbunden();
        }}
      >
        <Textfeld name={t("neu.einstellungen.anschluss.adresse")} hinweis={t("neu.einstellungen.anschluss.adresseText")} platzhalter="https://name.dein-tailnet.ts.net" wert={adresse} onAendern={setAdresse} pflicht />
      </Formular>
    </>
  );
}

/** Freigegeben wird am Server; dieses Gerät zeigt den Code, den man dort vergleicht. */
function Wartet({ a, onGeaendert }: { a: Anschluss; onGeaendert: () => void }) {
  const { t } = useTranslation();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [nochNicht, setNochNicht] = useState(false);
  const [kopiert, setKopiert] = useState(false);
  const befehl = `docker exec <container> node server.mjs geraete freigeben ${a.freigabecode ?? ""}`;

  const pruefen = () => {
    setNochNicht(false);
    void schreiben(async () => {
      if ((await serverFreigabePruefen()) === "wartet") setNochNicht(true);
      else onGeaendert();
    });
  };
  // Ohne Zugriff auf die Zwischenablage steht der Befehl trotzdem da und lässt sich markieren.
  const kopieren = () => void navigator.clipboard?.writeText(befehl).then(() => setKopiert(true), () => {});

  return (
    <>
      <p>{t("neu.einstellungen.anschluss.wartet", { adresse: a.adresse })}</p>
      <pre className="n-code n-code--gross" data-testid="freigabecode">
        {a.freigabecode}
      </pre>
      <p className="n-leise">{t("neu.einstellungen.anschluss.befehl")}</p>
      <pre className="n-code" data-testid="freigabebefehl">
        {befehl}
      </pre>
      <Knopfreihe>
        <Knopf amOrt gesperrt={laeuft} onKlick={pruefen}>
          {t("neu.einstellungen.anschluss.pruefen")}
        </Knopf>
        <Knopf zweit amOrt onKlick={kopieren}>
          {t(kopiert ? "neu.einstellungen.kopiert" : "neu.einstellungen.anschluss.kopieren")}
        </Knopf>
      </Knopfreihe>
      {nochNicht && <p role="status">{t("neu.einstellungen.anschluss.nochNicht")}</p>}
      <Klage fehler={fehler} />
      <Liste>
        <Trennen a={a} onGetrennt={onGeaendert} />
      </Liste>
    </>
  );
}

function Verbunden({ a, onGeaendert }: { a: Anschluss; onGeaendert: () => void }) {
  const { t } = useTranslation();
  const { laeuft, fehler, schreiben } = useSchreiben();
  return (
    <>
      <Liste>
        <Zeile name={a.adresse} klein={t("neu.einstellungen.anschluss.heisst", { name: a.geraetename })} />
        <Schalterzeile
          name={t("neu.einstellungen.anschluss.arbeiten")}
          klein={t("neu.einstellungen.anschluss.arbeitenText")}
          an={a.betrieb}
          gesperrt={laeuft}
          onSchalten={(an) =>
            void schreiben(() => serverBetriebSchalten(an)).then((ja) => {
              if (!ja) return;
              // Erst der gespeicherte Stand, dann neu laden.
              onGeaendert();
              oberflaecheNeuLaden();
            })
          }
        />
        <Trennen a={a} onGetrennt={onGeaendert} />
      </Liste>
      <Klage fehler={fehler} />
    </>
  );
}

function Trennen({ a, onGetrennt }: { a: Anschluss; onGetrennt: () => void }) {
  const { t } = useTranslation();
  const [frage, setFrage] = useState(false);
  return (
    <>
      <Zeile name={t("neu.einstellungen.anschluss.trennen")} weiter={t("neu.oeffnen")} onKlick={() => setFrage(true)} />
      {frage && (
        <Rueckfrage
          titel={t("neu.einstellungen.anschluss.trennen")}
          knopf={t("neu.einstellungen.anschluss.trennenKnopf")}
          onTun={serverAbmelden}
          onFertig={() => {
            setFrage(false);
            onGetrennt();
            // Wer mit dem Server gearbeitet hat, sieht danach wieder den eigenen Bestand.
            if (a.betrieb) oberflaecheNeuLaden();
          }}
          onSchliessen={() => setFrage(false)}
        >
          <p>{t("neu.einstellungen.anschluss.trennenText")}</p>
        </Rueckfrage>
      )}
    </>
  );
}
