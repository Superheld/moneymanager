// Ein Konto von der Bank holen, in einem Blatt und drei Schritten: anmelden, die gemeldeten Konten
// übernehmen, Buchungen abrufen. Die PIN bleibt dafür im Speicher dieses Blatts und ist mit ihm weg.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Bankzugang, Bankzugangspruefung } from "../../../../application";
import { bankzugaenge, bankzugangLoeschen, bankzugangPruefen, bankzugangsseite, serverBetrieb } from "../../../dienstzugang";
import { bankenliste, type Bankeintrag } from "../../../fints/bankenliste";
import { HANSEATIC_BASIS_URL } from "../../../hanseatic";
import { useExperimente } from "../../bausteine/einstellungenKontext";
import { useNachladen } from "../../bausteine/useNachladen";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Textfeld, Wahlfeld } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Liste, Schalterzeile } from "../bausteine/Liste";
import { heute } from "../bausteine/zeit";
import { Geladenes, Laedt } from "../bausteine/Zustaende";
import { Abruf } from "./Abruf";
import { Geheimfeld, keineBank, PinFeld, TanBlatt, Unterwegs, useBankfrage } from "./Bankfrage";
import { BankSuche } from "./BankSuche";
import { KontenUebernehmen } from "./KontenUebernehmen";

type Schritt = { readonly was: "anmelden" } | { readonly was: "konten"; readonly pruefung: Bankzugangspruefung } | { readonly was: "abrufen" } | { readonly was: "nichts" };

export function BankzugangNeu({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [id] = useState(() => crypto.randomUUID());
  const [pin, setPin] = useState("");
  const [schritt, setSchritt] = useState<Schritt>({ was: "anmelden" });
  return (
    <Blatt titel={t(schritt.was === "konten" ? "neu.bank.kontenDerBank" : schritt.was === "abrufen" ? "neu.bank.abrufen" : "neu.bank.anlegen")} stelle={schritt.was} onSchliessen={onSchliessen}>
      {schritt.was === "anmelden" && <Anmelden id={id} pin={pin} setPin={setPin} onAngemeldet={(pruefung) => setSchritt({ was: "konten", pruefung })} />}
      {schritt.was === "konten" && <KontenUebernehmen zugangId={id} pruefung={schritt.pruefung} onFertig={(ids) => setSchritt({ was: ids.length > 0 ? "abrufen" : "nichts" })} />}
      {schritt.was === "abrufen" && <Abrufen zugangId={id} pin={pin} />}
      {schritt.was === "nichts" && <p>{t("neu.bank.nichtsUebernommen")}</p>}
    </Blatt>
  );
}

function Abrufen({ zugangId, pin }: { zugangId: string; pin: string }) {
  const { t } = useTranslation();
  const [unterwegs, setUnterwegs] = useState(false);
  const { stand, nochmal } = useFrisch(() => bankzugangsseite(heute()), zugangId, { bereiche: ["fints", "konten"] });
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {(zugaenge) => {
        const z = zugaenge.find((x) => x.id === zugangId);
        return z ? (
          <>
            {!unterwegs && <p>{t("neu.bank.uebernommen", { count: z.konten.length })}</p>}
            <Abruf z={z} pinVorher={pin} onUnterwegs={setUnterwegs} />
          </>
        ) : (
          <p>{t("fehler.bankzugang.unbekannt")}</p>
        );
      }}
    </Geladenes>
  );
}

function Anmelden({ id, pin, setPin, onAngemeldet }: { id: string; pin: string; setPin: (pin: string) => void; onAngemeldet: (p: Bankzugangspruefung) => void }) {
  const { t } = useTranslation();
  const banken = useNachladen(bankenliste, []);
  const bank = useBankfrage();
  // Der zweite Weg ist ein Versuch, an die Desktop-App gebunden, und steht nur da, wo er
  // eingeschaltet ist.
  const zweiterWeg = useExperimente().hanseatic && !serverBetrieb();
  const [art, setArt] = useState<Bankzugang["art"]>("fints");
  const fints = art === "fints";
  const [eingabe, setEingabe] = useState("");
  const [gewaehlt, setGewaehlt] = useState<Bankeintrag | null>(null);
  const [blz, setBlz] = useState("");
  const [url, setUrl] = useState("");
  const [benutzer, setBenutzer] = useState("");
  const [kundenId, setKundenId] = useState("");
  const [token, setToken] = useState("");
  const [taeglich, setTaeglich] = useState(false);
  // Nimmt jemand die Bank wieder heraus, gehen ihre Angaben mit: sonst meldete er sich dort an.
  const bankWaehlen = (b: Bankeintrag | null) => {
    setGewaehlt(b);
    setBlz(b?.blz ?? "");
    setUrl(b?.url ?? "");
  };

  if (banken.laedt) return <Laedt />;
  const liste = banken.wert ?? [];
  const grund = keineBank(fints);

  const anmelden = async () => {
    if (grund) return t(grund);
    // Unverschlüsselt meldet sich niemand bei einer Bank an, auch nicht aus Versehen.
    if (fints && !(blz.trim() && url.trim().startsWith("https://"))) return t("neu.bank.bankFehlt");
    const name = fints ? (gewaehlt?.name ?? blz.trim()) : t("neu.bank.wegHanseatic");
    const { ergebnis, absage } = await bank.fuehren(pin, async (fragen, sauber) => {
      const zugang: Bankzugang = {
        id,
        // Zwei Zugänge bei derselben Bank hiessen sonst gleich.
        bezeichnung: (await bankzugaenge()).some((z) => z.bezeichnung === name && z.id !== id) ? `${name} …${benutzer.trim().slice(-2)}` : name,
        art,
        url: fints ? url.trim() : HANSEATIC_BASIS_URL,
        blz: fints ? blz.trim() : "",
        benutzer: benutzer.trim(),
        ...(fints && kundenId.trim() ? { kundenId: kundenId.trim() } : {}),
        ...(!fints ? { token: token.trim() } : {}),
        ...(fints && taeglich ? { taeglicherAbruf: true } : {}),
      };
      try {
        const p = await bankzugangPruefen(zugang, pin, fragen);
        return { ...p, hinweise: p.hinweise.map(sauber), bankNachrichten: p.bankNachrichten.map(sauber) };
      } catch (e) {
        // Der Server legt einen neuen Zugang ab, bevor er sich anmeldet, und überschreibt ihn beim
        // nächsten Versuch nicht: ein vertippter Anmeldename bliebe für immer der falsche.
        if (serverBetrieb()) await bankzugangLoeschen(id).catch(() => undefined);
        throw e;
      }
    });
    if (absage !== undefined) return absage;
    onAngemeldet(ergebnis!);
  };

  const angaben = (
    <>
      <Textfeld name={t("neu.bank.blz")} wert={blz} onAendern={setBlz} />
      <Textfeld name={t("neu.bank.adresse")} wert={url} onAendern={setUrl} platzhalter="https://" />
      <Textfeld name={t("neu.bank.kundenId")} wert={kundenId} onAendern={setKundenId} hinweis={t("neu.bank.kundenIdHinweis")} />
    </>
  );

  return (
    <>
      <Formular
        knopf={t(bank.laeuft ? "neu.bank.laeuft" : "neu.bank.anmelden")}
        onSpeichern={anmelden}
        satz={fints && liste.length > 0 ? (gewaehlt ? t("neu.bank.blzSatz", { blz }) : t("neu.bank.bankSelbst")) : undefined}
        annahmen={fints && liste.length > 0 ? angaben : undefined}
      >
        {grund && <p className="n-falsch">{t(grund)}</p>}
        {zweiterWeg && (
          <Wahlfeld
            name={t("neu.bank.weg")}
            wert={art}
            onAendern={(w) => setArt(w as Bankzugang["art"])}
            optionen={[
              { wert: "fints", text: t("neu.bank.wegFints") },
              { wert: "hanseatic", text: t("neu.bank.wegHanseatic") },
            ]}
          />
        )}
        {fints && liste.length > 0 && <BankSuche banken={liste} eingabe={eingabe} onEingabe={setEingabe} gewaehlt={gewaehlt} onWahl={bankWaehlen} />}
        {fints && liste.length === 0 && angaben}
        {!fints && <p className="n-leise">{t("neu.bank.hanseaticHinweis")}</p>}
        <Textfeld name={t("neu.bank.benutzer")} wert={benutzer} onAendern={setBenutzer} pflicht hinweis={t("neu.bank.benutzerHinweis")} />
        {!fints && <Geheimfeld name={t("neu.bank.feldToken")} wert={token} onAendern={setToken} pflicht hinweis={t("neu.bank.tokenHinweis")} />}
        <PinFeld wert={pin} onAendern={setPin} ueberFints={fints} />
        {/* Nur der Server ruft von selbst ab. Aus, bis jemand ja sagt: die PIN allein ist keine Zustimmung. */}
        {serverBetrieb() && fints && (
          <Liste>
            <Schalterzeile name={t("neu.einstellungen.taeglichAbrufen")} klein={t("neu.einstellungen.taeglichPasst")} an={taeglich} onSchalten={setTaeglich} />
          </Liste>
        )}
        {bank.laeuft && <Unterwegs />}
      </Formular>
      {bank.frage && <TanBlatt frage={bank.frage} onFertig={bank.schliessen} />}
    </>
  );
}
