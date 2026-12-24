// Einstellungen, Daten: Kategorien, Bankzugänge, täglicher Abruf, Sicherung, Ausfuhr, Server.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Bankzugangszeile } from "../../../../application";
import { bankzugangsseite, sicherungsstand, verwaltungZeitplan, verwaltungZeitplanSetzen, type VerwaltungZeitplan } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useFrisch } from "../bausteine/frisch";
import { Block, Liste, Schalterzeile, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { BankzugangBlatt } from "../fints/BankzugangBlatt";
import { BankzugangNeu } from "../fints/BankzugangNeu";
import { DateiEinlesen } from "../import/DateiEinlesen";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { Ausfuhr } from "./Ausfuhr";
import { Kategorienbaum } from "./Kategorienbaum";
import { Server } from "./Server";
import { betriebsart, darfVerwalten, Wahlblatt } from "./teile";

export function EinstellungenDaten() {
  const { t } = useTranslation();
  const art = betriebsart();
  const amServer = art === "amServer" || art === "fenster";
  const [offen, setOffen] = useState<"kategorien" | "ausfuhr" | "server" | null>(null);
  // Hier oben, weil das Blatt eines Zugangs den letzten Lauf daraus zeigt.
  const plan = useFrisch(amServer ? async () => ({ plan: (await darfVerwalten()) ? await verwaltungZeitplan() : null }) : null, "zeitplan", { bereiche: ["fints"] });
  return (
    <>
      <Liste>
        <Zeile name={t("neu.einstellungen.kategorien")} weiter={t("neu.oeffnen")} onKlick={() => setOffen("kategorien")} />
      </Liste>
      <Bankzugaenge laeufe={plan.stand.wert?.plan?.zugaenge ?? []} />
      {amServer && (
        <Geladenes stand={plan.stand} onNochmal={plan.nochmal}>
          {({ plan: p }) => p && <TaeglicherAbruf plan={p} onGesetzt={plan.nochmal} />}
        </Geladenes>
      )}
      {art !== "vorschau" && (
        <Block titel={t("neu.einstellungen.sicherung")}>
          <Liste>
            <Sicherung />
            <Zeile name={t("neu.einstellungen.ausfuhr")} weiter={t("neu.oeffnen")} onKlick={() => setOffen("ausfuhr")} />
          </Liste>
        </Block>
      )}
      {art !== "vorschau" && (
        <Liste>
          <Zeile name={t(amServer ? "neu.einstellungen.server" : "neu.einstellungen.serverVerbinden")} klein={amServer ? t("neu.einstellungen.serverText") : undefined} weiter={t("neu.oeffnen")} onKlick={() => setOffen("server")} />
        </Liste>
      )}
      {offen === "kategorien" && <Kategorienbaum onSchliessen={() => setOffen(null)} />}
      {offen === "ausfuhr" && <Ausfuhr was="bestand" onSchliessen={() => setOffen(null)} />}
      {offen === "server" && <Server onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Bankzugaenge({ laeufe }: { laeufe: VerwaltungZeitplan["zugaenge"] }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const { stand, nochmal } = useFrisch(() => bankzugangsseite(heute()), "bankzugaenge", { bereiche: ["fints", "konten"] });
  const [offen, setOffen] = useState<string | null>(null);
  const [dazu, setDazu] = useState<"bank" | "datei" | null>(null);
  const klein = (z: Bankzugangszeile) =>
    z.freigabeNoetigSeit
      ? t("neu.einstellungen.freigabeNoetig", { datum: datum.mitJahr(z.freigabeNoetigSeit) })
      : [z.konten.length > 0 && t("neu.einstellungen.konten", { count: z.konten.length }), z.abgerufenBis && t("neu.einstellungen.abgerufen", { datum: datum.mitJahr(z.abgerufenBis) })]
          .filter(Boolean)
          .join(", ") || undefined;
  return (
    <Block titel={t("neu.einstellungen.bankzugaenge")}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(zugaenge) => {
          const z = zugaenge.find((x) => x.id === offen);
          return (
            <>
              <Liste>
                {zugaenge.map((x) => (
                  <Zeile key={x.id} name={x.name} klein={klein(x)} weiter={t("neu.ansehen")} onKlick={() => setOffen(x.id)} />
                ))}
                <Zeile name={t("neu.bank.anlegen")} weiter={t("neu.oeffnen")} onKlick={() => setDazu("bank")} />
                <Zeile name={t("neu.einlesen.titel")} weiter={t("neu.oeffnen")} onKlick={() => setDazu("datei")} />
              </Liste>
              {z && <BankzugangBlatt z={z} lauf={laeufe.find((l) => l.zugangId === z.id)} onSchliessen={() => setOffen(null)} />}
            </>
          );
        }}
      </Geladenes>
      {dazu === "bank" && <BankzugangNeu onSchliessen={() => setDazu(null)} />}
      {dazu === "datei" && <DateiEinlesen onSchliessen={() => setDazu(null)} />}
    </Block>
  );
}

/** Volle Stunden genügen; steht eine andere Zeit da, bleibt sie wählbar. */
const stunden = (jetzt: string) => [...new Set([...Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`), jetzt])].sort();

function TaeglicherAbruf({ plan, onGesetzt }: { plan: VerwaltungZeitplan; onGesetzt: () => void }) {
  const { t } = useTranslation();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [offen, setOffen] = useState(false);
  return (
    <Block titel={t("neu.einstellungen.taeglich")}>
      <Liste>
        <Schalterzeile
          name={t("neu.einstellungen.taeglichAbrufen")}
          klein={plan.produktnummerFehlt ? t("neu.einstellungen.produktnummerFehlt") : t("neu.einstellungen.taeglichText")}
          an={plan.an}
          gesperrt={laeuft}
          onSchalten={(an) => void schreiben(() => verwaltungZeitplanSetzen({ an })).then((ja) => ja && onGesetzt())}
        />
        {plan.an && <Zeile name={t("neu.einstellungen.uhrzeit")} wert={plan.uhrzeit} onKlick={() => setOffen(true)} />}
      </Liste>
      <Klage fehler={fehler} />
      {offen && (
        <Wahlblatt
          titel={t("neu.einstellungen.uhrzeit")}
          gewaehlt={plan.uhrzeit}
          optionen={stunden(plan.uhrzeit).map((u) => ({ wert: u, text: u }))}
          onWahl={async (uhrzeit) => {
            await verwaltungZeitplanSetzen({ uhrzeit });
            onGesetzt();
          }}
          onSchliessen={() => setOffen(false)}
        />
      )}
    </Block>
  );
}

/** Von wann die letzte ist: daran sieht man, ob gesichert wird. */
function Sicherung() {
  const { t } = useTranslation();
  const datum = useDatum();
  const { stand, nochmal } = useFrisch(sicherungsstand, "sicherung", {});
  if (stand.wert === null) {
    // Ein Fehler hier nähme sonst die Ausfuhr daneben mit.
    return stand.laedt ? <Zeile name={t("neu.einstellungen.letzteSicherung")} klein={t("neu.laedt")} /> : <Zeile name={t("neu.einstellungen.letzteSicherung")} klein={t("neu.fehler.titel")} weiter={t("neu.fehler.nochmal")} onKlick={nochmal} />;
  }
  const { anzahl, neueste, aelteste } = stand.wert;
  return (
    <Zeile
      name={t("neu.einstellungen.letzteSicherung")}
      klein={aelteste ? t("neu.einstellungen.sicherungen", { count: anzahl, datum: datum.mitJahr(aelteste) }) : undefined}
      wert={neueste ? (neueste === heute() ? t("neu.einstellungen.heute") : datum.mitJahr(neueste)) : t("neu.einstellungen.keine")}
    />
  );
}
