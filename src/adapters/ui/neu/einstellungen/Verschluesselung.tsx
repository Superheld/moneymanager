// Die Passphrase ändern, den Wiederherstellungscode ansehen, einen neuen Schlüssel erzeugen. Nur
// in der Desktop-App.
//
// **Der Code steht hinter der Passphrase**, obwohl die App gerade offen ist: die Zeitsperre
// schützt gegen jemanden am entsperrten Rechner, und läge der Code einen Tipp entfernt, wäre sie
// umsonst.
//
// **Jede Sache hat ihr eigenes Blatt, und was darin steht, lebt nur mit ihm.** Schliesst es, sind
// Passphrase und Code weg. Deshalb hält auch die Seite darunter nichts davon: sie bleibt stehen,
// wenn jemand weitergeht.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MINDESTLAENGE } from "../../../../application/zugang";
import { zugangCodeZeigen, zugangPassphraseWechseln, zugangSchluesselWechseln } from "../../../dienstzugang";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Geheimfeld } from "../bausteine/Formular";
import { Liste, Zeile } from "../bausteine/Liste";

const SACHEN = ["aendern", "code", "schluessel"] as const;

export function Verschluesselung({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [offen, setOffen] = useState<(typeof SACHEN)[number] | null>(null);
  // Solange der Bestand neu verschlüsselt wird, bleibt das Blatt stehen: der neue Code kommt erst
  // mit der Antwort.
  const [haelt, setHaelt] = useState(false);
  const zu = () => !haelt && setOffen(null);
  return (
    <Blatt titel={t("neu.einstellungen.passphrase")} onSchliessen={() => !haelt && onSchliessen()}>
      <Liste>
        {SACHEN.map((s) => (
          <Zeile key={s} name={t(`neu.einstellungen.zugang.${s}`)} klein={t(`neu.einstellungen.zugang.${s}Klein`)} weiter={t("neu.oeffnen")} onKlick={() => setOffen(s)} />
        ))}
      </Liste>
      {offen === "aendern" && <PassphraseAendern onSchliessen={zu} />}
      {offen === "code" && <CodeAnsehen onSchliessen={zu} />}
      {offen === "schluessel" && <NeuerSchluessel onLaeuft={setHaelt} onSchliessen={zu} />}
    </Blatt>
  );
}

function PassphraseAendern({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [alte, setAlte] = useState("");
  const [neue, setNeue] = useState("");
  const [wiederholung, setWiederholung] = useState("");
  const [fertig, setFertig] = useState(false);

  const aendern = async () => {
    // Vor dem Aufruf: ein Vertipper in der neuen fiele sonst erst beim nächsten Entsperren auf,
    // und dann öffnete den Bestand nur noch der Wiederherstellungscode.
    if (neue !== wiederholung) return t("neu.einstellungen.zugang.ungleich");
    const ergebnis = await zugangPassphraseWechseln(alte, neue).catch(() => null);
    if (ergebnis === null) return t("neu.einstellungen.zugang.fehler");
    if (ergebnis.art === "alteFalsch") return t("neu.einstellungen.zugang.alteFalsch");
    if (ergebnis.art !== "fertig") {
      if (ergebnis.befund.taugt) return t("neu.einstellungen.zugang.fehler");
      return ergebnis.befund.grund === "zuKurz" ? t("neu.einstellungen.zugang.zuKurz", { mindestens: MINDESTLAENGE }) : t("neu.einstellungen.zugang.nurLeerzeichen");
    }
    // Vor dem Satz und nicht erst mit dem Blatt: es bleibt offen, bis jemand es schliesst.
    setAlte("");
    setNeue("");
    setWiederholung("");
    setFertig(true);
  };

  return (
    <Blatt titel={t("neu.einstellungen.zugang.aendern")} onSchliessen={onSchliessen}>
      {fertig ? (
        <p role="status">{t("neu.einstellungen.zugang.geaendert")}</p>
      ) : (
        <Formular knopf={t("neu.einstellungen.zugang.aendern")} onSpeichern={aendern}>
          <Geheimfeld name={t("neu.einstellungen.zugang.alte")} wert={alte} onAendern={setAlte} />
          <Geheimfeld name={t("neu.einstellungen.zugang.neue")} hinweis={t("neu.einstellungen.zugang.laenge", { mindestens: MINDESTLAENGE })} wert={neue} onAendern={setNeue} />
          <Geheimfeld name={t("neu.einstellungen.zugang.nochEinmal")} wert={wiederholung} onAendern={setWiederholung} />
        </Formular>
      )}
    </Blatt>
  );
}

function CodeAnsehen({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [passphrase, setPassphrase] = useState("");
  const [code, setCode] = useState<string | null>(null);

  const zeigen = async () => {
    let ergebnis: string | null;
    try {
      ergebnis = await zugangCodeZeigen(passphrase);
    } catch {
      return t("neu.einstellungen.zugang.fehler");
    }
    if (ergebnis === null) return t("neu.einstellungen.zugang.falsch");
    setPassphrase("");
    setCode(ergebnis);
  };

  return (
    <Blatt titel={t("neu.einstellungen.zugang.code")} onSchliessen={onSchliessen}>
      <p>{t("neu.einstellungen.zugang.codeText")}</p>
      {code ? (
        <pre className="n-code">{code}</pre>
      ) : (
        <Formular knopf={t("neu.einstellungen.zugang.codeKnopf")} onSpeichern={zeigen}>
          <Geheimfeld name={t("neu.einstellungen.zugang.feld")} wert={passphrase} onAendern={setPassphrase} />
        </Formular>
      )}
    </Blatt>
  );
}

function NeuerSchluessel({ onLaeuft, onSchliessen }: { onLaeuft: (laeuft: boolean) => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [passphrase, setPassphrase] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [neu, setNeu] = useState<{ code: string; umgestellt: number; uebrig: number } | null>(null);
  const laufen = (l: boolean) => {
    setLaeuft(l);
    onLaeuft(l);
  };

  const wechseln = async () => {
    laufen(true);
    try {
      const e = await zugangSchluesselWechseln(passphrase);
      if (e === null) return t("neu.einstellungen.zugang.falsch");
      setPassphrase("");
      setNeu({ code: e.wiederherstellungscode, umgestellt: e.sicherungenUmgestellt, uebrig: e.sicherungenUebrig });
    } catch {
      // Rust hat den Bestand dann mit dem bisherigen Schlüssel wieder geöffnet; der alte Code
      // gilt weiter. Mehr als „hat nicht geklappt" weiss die Oberfläche nicht.
      return t("neu.einstellungen.zugang.fehler");
    } finally {
      laufen(false);
    }
  };

  return (
    <Blatt titel={t("neu.einstellungen.zugang.schluessel")} onSchliessen={onSchliessen}>
      {neu ? (
        <>
          <p role="status">{t("neu.einstellungen.zugang.schluesselFertig")}</p>
          <pre className="n-code">{neu.code}</pre>
          {neu.umgestellt > 0 && <p className="n-leise">{t("neu.einstellungen.zugang.umgestellt", { count: neu.umgestellt })}</p>}
          {neu.uebrig > 0 && <p className="n-falsch">{t("neu.einstellungen.zugang.uebrig", { count: neu.uebrig })}</p>}
        </>
      ) : (
        <>
          <p>{t("neu.einstellungen.zugang.schluesselText")}</p>
          <Formular knopf={t("neu.einstellungen.zugang.schluessel")} onSpeichern={wechseln}>
            <Geheimfeld name={t("neu.einstellungen.zugang.feld")} wert={passphrase} onAendern={setPassphrase} />
          </Formular>
          {laeuft && (
            <p className="n-leise" role="status">
              {t("neu.einstellungen.zugang.schluesselLaeuft")}
            </p>
          )}
        </>
      )}
    </Blatt>
  );
}
