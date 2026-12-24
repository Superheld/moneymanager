// Eine Banksitzung führen: die PIN, die Rückfrage der Bank, und was danach davon übrig bleibt.
//
// **PIN und TAN leben nur hier im Speicher, solange die Sitzung läuft.** Sie stehen in keiner
// Meldung: eine Bank wiederholt manchmal, was man ihr schickte, und ihr Text käme sonst mit der
// PIN darin auf den Bildschirm. Der Server schwärzt sein Protokoll genauso (`abrufauftraege.ts`).
//
// **Wer das Blatt schliesst, beantwortet keine Frage mehr**: eine offene gilt als abgebrochen und
// jede spätere auch. Sonst wartete die Sitzung für immer auf jemanden, der weg ist.

import { Field } from "@base-ui/react/field";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TanFrager } from "../../../../application";
import { serverBetrieb, vorschauBetrieb } from "../../../dienstzugang";
import { fintsEinsatzbereit } from "../../../fints";
import { fehlerNachricht } from "../../bausteine/einstellungenKontext";
import { useTanFrage, type TanFrage } from "../../bausteine/tanFrage";
import { useAngefasst } from "../bausteine/angefasst";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Textfeld } from "../bausteine/Formular";

type Sauber = (text: string) => string;

export interface Bankfrage {
  readonly laeuft: boolean;
  /** Die offene Rückfrage; `TanBlatt` zeigt sie. */
  readonly frage: TanFrage | null;
  readonly schliessen: () => void;
  /**
   * Führt eine Sitzung. `ergebnis` ist, was `tun` geliefert hat (seine Texte gehen durch `sauber`),
   * `absage` der Satz, warum es nicht ging. Nie beides.
   */
  readonly fuehren: <T>(pin: string, tun: (fragen: TanFrager, sauber: Sauber) => Promise<T>) => Promise<{ readonly ergebnis: T; readonly absage?: undefined } | { readonly absage: string; readonly ergebnis?: undefined }>;
}

export function useBankfrage(): Bankfrage {
  const { t } = useTranslation();
  const { tanFrage, tanFrageSchliessen, frageTan } = useTanFrage();
  const [laeuft, setLaeuft] = useState(false);
  const offen = useRef(tanFrage);
  offen.current = tanFrage;
  const weg = useRef(false);
  useEffect(() => {
    weg.current = false;
    return () => {
      weg.current = true;
      offen.current?.antworten(undefined);
    };
  }, []);
  return {
    laeuft,
    frage: tanFrage,
    schliessen: tanFrageSchliessen,
    fuehren: async (pin, tun) => {
      const geheim = [pin];
      const sauber: Sauber = (text) => geheim.reduce((s, g) => (g ? s.split(g).join("***") : s), text);
      const fragen: TanFrager = async (h, zurueckgezogen) => {
        if (weg.current) return undefined;
        const tan = await frageTan(h, zurueckgezogen);
        if (tan) geheim.push(tan);
        return tan;
      };
      setLaeuft(true);
      try {
        return { ergebnis: await tun(fragen, sauber) };
      } catch (e) {
        return { absage: sauber(fehlerNachricht(t, e)) };
      } finally {
        setLaeuft(false);
      }
    },
  };
}

/**
 * Steht im Formular, solange die Bank gefragt wird. Es gilt dann als angefasst, auch ohne getippte
 * PIN: ein Klick in die linke Spalte fragt erst, statt den Abruf still abzubrechen.
 */
export function Unterwegs() {
  const { t } = useTranslation();
  const angefasst = useAngefasst();
  useEffect(angefasst, []);
  return (
    <p className="n-leise" role="status">
      {t("neu.bank.laeuftText")}
    </p>
  );
}

/** Warum hier gerade keine Bank zu erreichen ist, als Schlüssel; sonst `null`. */
export function keineBank(ueberFints: boolean): string | null {
  if (vorschauBetrieb()) return "neu.bank.vorschau";
  // Mit dem Server steht die Nummer in seiner Verwaltung; fehlt sie dort, sagt er es selbst.
  return ueberFints && !fintsEinsatzbereit && !serverBetrieb() ? "neu.bank.ohneNummer" : null;
}

/** Die Rückfrage der Bank: eine TAN eintippen, oder in der Banking-App freigeben und warten. */
export function TanBlatt({ frage, onFertig }: { frage: TanFrage; onFertig: () => void }) {
  const { t } = useTranslation();
  const [tan, setTan] = useState("");
  const { bild, text, decoupled } = frage.herausforderung;
  const bildUrl = useMemo(() => (bild ? URL.createObjectURL(new Blob([bild.daten as BlobPart], { type: bild.mimeType })) : null), [bild]);
  useEffect(
    () => () => {
      if (bildUrl) URL.revokeObjectURL(bildUrl);
    },
    [bildUrl],
  );
  // Fragt die Bank gleich noch einmal, gilt die vorige TAN nicht mehr.
  useEffect(() => setTan(""), [frage]);
  const antworten = (wert: string | undefined) => {
    frage.antworten(wert);
    onFertig();
  };
  return (
    <Blatt titel={t("neu.bank.fragt")} onSchliessen={() => antworten(undefined)}>
      {decoupled && <p>{t("neu.bank.freigeben")}</p>}
      {text && <p>{text}</p>}
      {bildUrl && <img className="n-tanbild" alt={t("neu.bank.tanBild")} src={bildUrl} />}
      {decoupled ? (
        <p className="n-leise" role="status">
          {t("neu.bank.wartet")}
        </p>
      ) : (
        <Formular knopf={t("neu.bank.bestaetigen")} onSpeichern={() => antworten(tan.trim())}>
          <Textfeld name={t("neu.bank.tan")} wert={tan} onAendern={setTan} pflicht />
        </Formular>
      )}
    </Blatt>
  );
}

/** Ein Geheimnis eintippen: verdeckt, und der Browser soll es sich nicht merken. */
export function Geheimfeld({ name, wert, onAendern, pflicht = false, hinweis }: { name: string; wert: string; onAendern: (wert: string) => void; pflicht?: boolean; hinweis?: string }) {
  const { t } = useTranslation();
  const angefasst = useAngefasst();
  return (
    <Field.Root className="n-feld" validate={(w) => (pflicht && !String(w ?? "").trim() ? t("neu.fehlt") : null)}>
      <Field.Label className="n-feld-name">{name}</Field.Label>
      <Field.Control
        type="password"
        autoComplete="off"
        value={wert}
        aria-required={pflicht || undefined}
        onValueChange={(w) => {
          angefasst();
          onAendern(String(w));
        }}
      />
      {hinweis && <Field.Description className="n-leise">{hinweis}</Field.Description>}
      <Field.Error className="n-falsch" />
    </Field.Root>
  );
}

/** Die PIN. Mit dem Server ist sie freiwillig: leer heisst „die dort hinterlegte". */
export function PinFeld({ wert, onAendern, ueberFints = true }: { wert: string; onAendern: (wert: string) => void; ueberFints?: boolean }) {
  const { t } = useTranslation();
  const amServer = serverBetrieb();
  return <Geheimfeld name={t(ueberFints ? "neu.bank.pin" : "neu.bank.feldPasswort")} wert={wert} onAendern={onAendern} pflicht={!amServer} hinweis={t(amServer ? "neu.bank.pinServer" : "neu.bank.pinHinweis")} />;
}
