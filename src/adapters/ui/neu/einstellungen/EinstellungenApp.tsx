// Einstellungen, App: wie sie spricht, wie sie sich sperrt, welche Fassung läuft.
//
// Passphrase und Wiederherstellungscode stehen in einem eigenen Blatt (`Verschluesselung.tsx`).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { REGIONEN, waehrungNachCode, waehrungssymbol } from "../../../../application";
import { ZEITSPERRE_STUFEN } from "../../../../application/einstellungen";
import { APP_IST_VORAB, APP_VERSION } from "../../../../version";
import { fensterAbmelden, zeitsperre } from "../../../dienstzugang";
import { useRegionUmschalter } from "../../bausteine/einstellungenKontext";
import { oberflaecheNeuLaden } from "../../bausteine/neuladen";
import { oberflaecheWaehlen } from "../../bausteine/oberflaechenwahl";
import { sperrfristSetzen } from "../../bausteine/sperrfrist";
import { Aufklapper } from "../bausteine/Bedienung";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Aktualisierung } from "./Aktualisierung";
import { Personen } from "./Personen";
import { betriebsart, Wahlblatt } from "./teile";
import { Unfertiges } from "./Unfertiges";
import { Verschluesselung } from "./Verschluesselung";

export function EinstellungenApp() {
  const { t } = useTranslation();
  const art = betriebsart();
  const [offen, setOffen] = useState<"personen" | "unfertiges" | null>(null);
  return (
    <>
      <Liste>
        <Region />
        <Zeile name={t("neu.einstellungen.aussehen")} wert={t("neu.einstellungen.wieGeraet")} />
      </Liste>
      {(art === "allein" || art === "amServer") && <Sperre />}
      {art === "fenster" && <Fenstersperre />}
      <Block titel={t("neu.einstellungen.fassung")}>
        {art === "allein" || art === "amServer" ? (
          <Aktualisierung />
        ) : (
          <Liste>
            <Zeile name={t("neu.einstellungen.version")} wert={APP_VERSION} wertKlein={APP_IST_VORAB ? t("shell.abzeichenVorab") : undefined} />
          </Liste>
        )}
      </Block>
      <Knopf zweit onKlick={() => oberflaecheWaehlen("alt")}>
        {t("neu.zurAlten")}
      </Knopf>
      <Aufklapper>
        <Liste>
          <Zeile name={t("neu.einstellungen.personen")} weiter={t("neu.oeffnen")} onKlick={() => setOffen("personen")} />
          <Zeile name={t("neu.einstellungen.unfertiges")} klein={t("neu.einstellungen.unfertigesText")} weiter={t("neu.oeffnen")} onKlick={() => setOffen("unfertiges")} />
        </Liste>
      </Aufklapper>
      {offen === "personen" && <Personen onSchliessen={() => setOffen(null)} />}
      {offen === "unfertiges" && <Unfertiges onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Region() {
  const { t } = useTranslation();
  const { aktuelleLocale, regionSetzen } = useRegionUmschalter();
  const [offen, setOffen] = useState(false);
  const optionen = REGIONEN.map((r) => ({ wert: r.locale, text: `${r.label} · ${waehrungssymbol(waehrungNachCode(r.waehrungCode), r.locale)}` }));
  return (
    <>
      <Zeile name={t("neu.einstellungen.region")} wert={optionen.find((o) => o.wert === aktuelleLocale)?.text} onKlick={() => setOffen(true)} />
      {offen && <Wahlblatt titel={t("neu.einstellungen.region")} gewaehlt={aktuelleLocale} optionen={optionen} onWahl={regionSetzen} onSchliessen={() => setOffen(false)} />}
    </>
  );
}

/** Die Sperre der Desktop-App: wann von selbst, sofort, und die Passphrase. */
function Sperre() {
  const { t } = useTranslation();
  const { sperren } = useRahmen();
  // Kein Schreibweg meldet sie (sie gehört dem Rechner, nicht dem Bestand): nach dem Setzen von Hand.
  const { stand, nochmal } = useFrisch(zeitsperre, "zeitsperre", {});
  const [offen, setOffen] = useState(false);
  const [passphrase, setPassphrase] = useState(false);
  const text = (m: number) => (m === 0 ? t("neu.einstellungen.nie") : t("neu.einstellungen.minuten", { count: m }));
  return (
    <Block titel={t("neu.einstellungen.sperre")}>
      <Liste>
        <Zeile
          name={t("neu.einstellungen.sperrtNach")}
          wert={stand.wert === null ? undefined : text(stand.wert)}
          onKlick={() => setOffen(true)}
        />
        <Zeile name={t("neu.einstellungen.passphrase")} weiter={t("neu.oeffnen")} onKlick={() => setPassphrase(true)} />
      </Liste>
      <Knopf zweit onKlick={sperren}>
        {t("neu.einstellungen.jetztSperren")}
      </Knopf>
      {passphrase && <Verschluesselung onSchliessen={() => setPassphrase(false)} />}
      {offen && stand.wert !== null && (
        <Wahlblatt
          titel={t("neu.einstellungen.sperrtNach")}
          gewaehlt={String(stand.wert)}
          optionen={ZEITSPERRE_STUFEN.map((m) => ({ wert: String(m), text: text(m) }))}
          onWahl={async (m) => {
            await sperrfristSetzen(Number(m));
            nochmal();
          }}
          onSchliessen={() => setOffen(false)}
        />
      )}
    </Block>
  );
}

/** Der Browser entsperrt sich mit dem Passkey des Geräts; einzustellen gibt es daran nichts. */
function Fenstersperre() {
  const { t } = useTranslation();
  const { sperren } = useRahmen();
  const [abmelden, setAbmelden] = useState(false);
  return (
    <Block titel={t("neu.einstellungen.sperre")}>
      <Liste>
        <Zeile name={t("neu.einstellungen.entsperren")} klein={t("neu.einstellungen.entsperrenText")} />
        <Zeile name={t("neu.einstellungen.abmelden")} weiter={t("neu.oeffnen")} onKlick={() => setAbmelden(true)} />
      </Liste>
      <Knopf zweit onKlick={sperren}>
        {t("neu.einstellungen.jetztSperren")}
      </Knopf>
      {abmelden && (
        <Rueckfrage
          titel={t("neu.einstellungen.abmelden")}
          knopf={t("neu.einstellungen.abmeldenKnopf")}
          onTun={fensterAbmelden}
          onFertig={oberflaecheNeuLaden}
          onSchliessen={() => setAbmelden(false)}
        >
          <p>{t("neu.einstellungen.abmeldenText")}</p>
        </Rueckfrage>
      )}
    </Block>
  );
}
