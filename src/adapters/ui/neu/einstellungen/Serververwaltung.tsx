// Geräte am Server freigeben und sperren, Verwalter ernennen, Passkeys zurücksetzen, PIN und
// Produktnummer hinterlegen (`server/CLAUDE.md`, „Server verwalten“). Nur für ein Gerät mit dem
// Recht `verwalten`; geprüft wird jede Aktion am Server, hier wird nur gezeigt, was geht.
//
// **Der Code wird getippt, nicht angetippt.** Ein wartendes Gerät steht mit Namen in der Liste,
// aber ohne Code: den liest man am NEUEN Gerät ab. Ein Antippen bestätigte nur, was niemand
// verglichen hat.
//
// **Das Server-Passwort wird je Aktion abgefragt** (`Passwortdialog`) und nie gemerkt.
//
// **PIN und Produktnummer gehen nur hinein.** Zu sehen ist, ob und seit wann sie hinterlegt sind;
// der Server gibt sie nicht heraus.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  bankzugangsseite,
  verwaltungFreigeben,
  verwaltungGeheimnisse,
  verwaltungGeraete,
  verwaltungIch,
  verwaltungPasskeyZuruecksetzen,
  verwaltungPinLoeschen,
  verwaltungPinSetzen,
  verwaltungProduktnummerLoeschen,
  verwaltungProduktnummerSetzen,
  verwaltungVerwalterSetzen,
  verwaltungWiderrufen,
  type VerwaltungZugang,
} from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Passwortdialog, type Passwortfrage } from "../../bausteine/Passwortdialog";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Textfeld } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";

const istVerwalter = (z: VerwaltungZugang) => z.rechte.includes("verwalten");

export function Serververwaltung() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(
    async () => {
      const ich = await verwaltungIch();
      if (!ich.rechte.includes("verwalten")) return { geraete: null, passwortGesetzt: false };
      // Widerrufene und Verfallene sind erledigt; Agenten stehen auf ihrer eigenen Seite.
      const geraete = (await verwaltungGeraete()).filter((z) => z.art === "geraet" && (z.zustand === "freigegeben" || z.zustand === "wartend"));
      return { geraete, passwortGesetzt: ich.passwortGesetzt };
    },
    "verwaltung",
    {},
  );
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {({ geraete, passwortGesetzt }) =>
        geraete === null ? (
          <p className="n-leise">{t("neu.einstellungen.verwaltung.keinRecht")}</p>
        ) : (
          <>
            {!passwortGesetzt && (
              <p className="n-falsch" role="status">
                {t("neu.einstellungen.verwaltung.ohnePasswort")}
              </p>
            )}
            <Geraete geraete={geraete} onGeaendert={nochmal} />
            <Geheimnisse />
          </>
        )
      }
    </Geladenes>
  );
}

function useGeraetText(): (z: VerwaltungZugang) => string | undefined {
  const { t } = useTranslation();
  return (z) =>
    [
      z.dies && t("neu.einstellungen.verwaltung.dieses"),
      z.zustand === "wartend" && t("neu.einstellungen.verwaltung.wartet"),
      istVerwalter(z) && t("neu.einstellungen.verwaltung.verwalter"),
      z.passkey === "fehlt" && t("neu.einstellungen.verwaltung.passkeyFehlt"),
    ]
      .filter(Boolean)
      .join(", ") || undefined;
}

function Geraete({ geraete, onGeaendert }: { geraete: readonly VerwaltungZugang[]; onGeaendert: () => void }) {
  const { t } = useTranslation();
  const text = useGeraetText();
  const [offen, setOffen] = useState<string | null>(null);
  const [freigeben, setFreigeben] = useState(false);
  const [freigegeben, setFreigegeben] = useState<string | null>(null);
  const z = geraete.find((g) => g.kennung === offen);
  return (
    <Block titel={t("neu.einstellungen.verwaltung.geraete")}>
      <Liste>
        {geraete.map((g) => (
          <Zeile key={g.kennung} name={g.name} klein={text(g)} weiter={t("neu.ansehen")} onKlick={() => setOffen(g.kennung)} />
        ))}
      </Liste>
      {freigegeben && <p role="status">{t("neu.einstellungen.verwaltung.freigegeben", { name: freigegeben })}</p>}
      <Knopf zweit onKlick={() => setFreigeben(true)}>
        {t("neu.einstellungen.verwaltung.freigeben")}
      </Knopf>
      {freigeben && (
        <Freigeben
          onSchliessen={() => setFreigeben(false)}
          onFreigegeben={(name) => {
            setFreigeben(false);
            setFreigegeben(name);
            onGeaendert();
          }}
        />
      )}
      {z && <GeraetBlatt z={z} onGeaendert={onGeaendert} onSchliessen={() => setOffen(null)} />}
    </Block>
  );
}

function Freigeben({ onFreigegeben, onSchliessen }: { onFreigegeben: (name: string) => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  return (
    <Blatt titel={t("neu.einstellungen.verwaltung.freigeben")} onSchliessen={onSchliessen}>
      <Formular
        knopf={t("neu.einstellungen.verwaltung.freigebenKnopf")}
        onSpeichern={async () => {
          onFreigegeben((await verwaltungFreigeben(code.trim())).name);
        }}
      >
        <Textfeld name={t("neu.einstellungen.verwaltung.code")} hinweis={t("neu.einstellungen.verwaltung.codeText")} platzhalter="ABC-DEF" wert={code} onAendern={setCode} pflicht />
      </Formular>
    </Blatt>
  );
}

function GeraetBlatt({ z, onGeaendert, onSchliessen }: { z: VerwaltungZugang; onGeaendert: () => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const text = useGeraetText();
  const [passwort, setPasswort] = useState<Passwortfrage | null>(null);
  const [sperren, setSperren] = useState(false);
  const verwalter = istVerwalter(z);
  const frei = z.zustand === "freigegeben";
  const passwortText = t("neu.einstellungen.verwaltung.passwort");

  const rechtSetzen = () =>
    setPasswort({
      titel: t(verwalter ? "neu.einstellungen.verwaltung.entziehenTitel" : "neu.einstellungen.verwaltung.ernennenTitel", { name: z.name }),
      text: `${t(verwalter ? "neu.einstellungen.verwaltung.entziehenText" : "neu.einstellungen.verwaltung.ernennenText")} ${passwortText}`,
      ausfuehren: async (p) => void (await verwaltungVerwalterSetzen(z.kennung, !verwalter, p)),
    });
  const passkeyWeg = () =>
    setPasswort({
      titel: t("neu.einstellungen.verwaltung.passkeyTitel", { name: z.name }),
      text: `${t("neu.einstellungen.verwaltung.passkeyText")} ${passwortText}`,
      ausfuehren: async (p) => void (await verwaltungPasskeyZuruecksetzen(z.kennung, p)),
    });
  // Einem Verwalter den Zugang zu nehmen verlangt das Passwort, bei jedem anderen genügt die Rückfrage.
  const sperrenFragen = () =>
    verwalter
      ? setPasswort({
          titel: t("neu.einstellungen.verwaltung.sperrenTitel", { name: z.name }),
          text: `${t("neu.einstellungen.verwaltung.sperrenText")} ${passwortText}`,
          ausfuehren: async (p) => void (await verwaltungWiderrufen(z.kennung, p)),
        })
      : setSperren(true);

  return (
    <Blatt titel={z.name} stelle={z.kennung} onSchliessen={onSchliessen}>
      <Liste>
        {text(z) && <Zeile name={text(z)} />}
        <Zeile name={t("neu.einstellungen.angelegt")} wert={datum.mitJahr(z.angelegtAm)} />
        <Zeile name={z.zuletztAm ? t("neu.einstellungen.zuletztBenutzt") : t("neu.einstellungen.nieBenutzt")} wert={z.zuletztAm ? datum.mitJahr(z.zuletztAm) : undefined} />
      </Liste>
      {frei && (
        <Knopf zweit onKlick={rechtSetzen}>
          {t(verwalter ? "neu.einstellungen.verwaltung.entziehen" : "neu.einstellungen.verwaltung.ernennen")}
        </Knopf>
      )}
      {frei && z.passkey === "eingerichtet" && (
        <Knopf zweit onKlick={passkeyWeg}>
          {t("neu.einstellungen.verwaltung.passkey")}
        </Knopf>
      )}
      {!z.dies && (
        <Knopf zweit onKlick={sperrenFragen}>
          {t("neu.einstellungen.verwaltung.sperren")}
        </Knopf>
      )}
      {sperren && (
        <Rueckfrage
          titel={t("neu.einstellungen.verwaltung.sperrenTitel", { name: z.name })}
          knopf={t("neu.einstellungen.verwaltung.sperren")}
          onTun={() => verwaltungWiderrufen(z.kennung)}
          onFertig={() => {
            setSperren(false);
            onSchliessen();
            onGeaendert();
          }}
          onSchliessen={() => setSperren(false)}
        >
          <p>{t("neu.einstellungen.verwaltung.sperrenText")}</p>
        </Rueckfrage>
      )}
      {passwort && (
        <Passwortdialog
          frage={passwort}
          onClose={() => setPasswort(null)}
          onErledigt={async () => {
            setPasswort(null);
            onGeaendert();
          }}
        />
      )}
    </Blatt>
  );
}

/** `null` meint die Produktnummer, sonst der Bankzugang, zu dem die PIN gehört. */
type Geheimnis = { readonly id: string; readonly name: string } | null;

function Geheimnisse() {
  const { t } = useTranslation();
  const datum = useDatum();
  const geheimnisse = useFrisch(verwaltungGeheimnisse, "geheimnisse", { bereiche: ["fints"] });
  const zugaenge = useFrisch(() => bankzugangsseite(heute()), "zugaenge", { bereiche: ["fints"] });
  const [offen, setOffen] = useState<{ readonly was: Geheimnis } | null>(null);
  return (
    <Block titel={t("neu.einstellungen.geheimnis.titel")}>
      <Geladenes stand={geheimnisse.stand} onNochmal={geheimnisse.nochmal}>
        {({ produktnummerSeit, pins }) => {
          const seit = (was: Geheimnis) => (was === null ? produktnummerSeit : pins.find((p) => p.zugang === was.id)?.seit) ?? null;
          const stand = (was: Geheimnis) => {
            const s = seit(was);
            return s ? t("neu.einstellungen.geheimnis.seit", { datum: datum.mitJahr(s) }) : t("neu.einstellungen.geheimnis.fehlt");
          };
          const zeile = (was: Geheimnis) => (
            <Zeile key={was?.id ?? "produktnummer"} name={titel(was)} klein={stand(was)} weiter={t("neu.aendern")} onKlick={() => setOffen({ was })} />
          );
          const titel = (was: Geheimnis) => (was === null ? t("neu.einstellungen.geheimnis.produktnummer") : t("neu.einstellungen.geheimnis.pinFuer", { name: was.name }));
          return (
            <>
              <Liste>
                {zeile(null)}
                {/* Ohne Bankzugänge (oder wenn sie sich nicht holen lassen) geht die Produktnummer trotzdem. */}
                {(zugaenge.stand.wert ?? []).map((z) => zeile({ id: z.id, name: z.name }))}
              </Liste>
              {offen && (
                <GeheimnisBlatt was={offen.was} titel={titel(offen.was)} stand={stand(offen.was)} da={seit(offen.was) !== null} onGeaendert={geheimnisse.nochmal} onSchliessen={() => setOffen(null)} />
              )}
            </>
          );
        }}
      </Geladenes>
    </Block>
  );
}

function GeheimnisBlatt({ was, titel, stand, da, onGeaendert, onSchliessen }: { was: Geheimnis; titel: string; stand: string; da: boolean; onGeaendert: () => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [frage, setFrage] = useState<Passwortfrage | null>(null);
  const passwortText = t("neu.einstellungen.verwaltung.passwort");
  const eintragen = () =>
    setFrage({
      titel,
      text: passwortText,
      geheimnis: { feld: t(was === null ? "neu.einstellungen.geheimnis.produktnummer" : "neu.einstellungen.geheimnis.pin") },
      ausfuehren: async (p, wert) => void (await (was === null ? verwaltungProduktnummerSetzen(wert, p) : verwaltungPinSetzen(was.id, wert, p))),
    });
  const entfernen = () =>
    setFrage({
      titel: t("neu.einstellungen.geheimnis.entfernenTitel", { name: titel }),
      text: `${t(was === null ? "neu.einstellungen.geheimnis.ohneNummer" : "neu.einstellungen.geheimnis.ohnePin")} ${passwortText}`,
      geheimnis: {},
      ausfuehren: async (p) => void (await (was === null ? verwaltungProduktnummerLoeschen(p) : verwaltungPinLoeschen(was.id, p))),
    });
  return (
    <Blatt titel={titel} onSchliessen={onSchliessen}>
      <p>{t(was === null ? "neu.einstellungen.geheimnis.nummerText" : "neu.einstellungen.geheimnis.pinText")}</p>
      <p role="status">{stand}</p>
      <Knopf onKlick={eintragen}>{t(da ? "neu.einstellungen.geheimnis.ersetzen" : "neu.einstellungen.geheimnis.eintragen")}</Knopf>
      {da && (
        <Knopf zweit onKlick={entfernen}>
          {t("neu.einstellungen.geheimnis.entfernen")}
        </Knopf>
      )}
      {frage && (
        <Passwortdialog
          frage={frage}
          onClose={() => setFrage(null)}
          onErledigt={async () => {
            setFrage(null);
            onGeaendert();
          }}
        />
      )}
    </Blatt>
  );
}
