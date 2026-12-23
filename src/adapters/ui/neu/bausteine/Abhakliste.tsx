// Buchungen, die noch niemand angesehen hat, zum Abhaken: einzeln, oder alle, die dastehen.
//
// Jede Zeile schreibt für sich: wer eine Liste durchgeht, tippt schneller, als ein Server
// antwortet, und ein gesperrter Bildschirm schluckte jeden zweiten Tipp.

import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Kurzzeile } from "../../../../application";
import { buchungenAbhaken } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useBuchungsname, useKategoriewort } from "./Buchungszeile";
import { Knopf, Knopfreihe } from "./Knopf";
import { Liste, Zeile } from "./Liste";
import { Klage, useSchreiben } from "./Schreiben";
import { Betrag } from "./Zahlen";

type Abhaken = (ids: readonly string[]) => Promise<void>;
type Ansehzeile = Kurzzeile & { readonly kontoName?: string };

const RUHE_MS = 350;

/**
 * Rückt eine Liste nach, liegt unter dem Finger auf einmal etwas anderes, und der zweite Tipp
 * eines Doppeltipps gälte einer Sache, die niemand gesehen hat. Einen Augenblick lang gilt
 * deshalb keiner: `false`, solange die Kennungen in `liste` eben erst gewechselt haben.
 */
export function useNachruecken(liste: string): () => boolean {
  const vorher = useRef(liste);
  const seit = useRef(-Infinity);
  useLayoutEffect(() => {
    if (vorher.current !== liste) seit.current = performance.now();
    vorher.current = liste;
  }, [liste]);
  return () => performance.now() - seit.current >= RUHE_MS;
}

export function Abhakliste({ zeilen, treffer, onAnsehen }: { zeilen: readonly Ansehzeile[]; /** Wie viele es insgesamt sind. */ treffer: number; onAnsehen: (z: Ansehzeile) => void }) {
  const ids = zeilen.map((z) => z.id).join(" ");
  const giltTipp = useNachruecken(ids);
  // Geschrieben, aber noch zu sehen, bis die Liste neu da ist.
  const abgehakt = useRef(new Set<string>());
  useLayoutEffect(() => abgehakt.current.clear(), [ids]);
  const abhaken: Abhaken = async (welche) => {
    if (!giltTipp() || welche.every((id) => abgehakt.current.has(id))) return;
    await buchungenAbhaken(welche);
    for (const id of welche) abgehakt.current.add(id);
  };
  return (
    <>
      {treffer > 1 && <AlleAbhaken zeilen={zeilen} treffer={treffer} abhaken={abhaken} />}
      <Liste>
        {zeilen.map((z) => (
          <Buchung key={z.id} z={z} abhaken={abhaken} onAnsehen={() => onAnsehen(z)} />
        ))}
      </Liste>
    </>
  );
}

/** Hakt ab, was dasteht, und nichts, was niemand gesehen hat; der Rest rückt danach nach. */
function AlleAbhaken({ zeilen, treffer, abhaken }: { zeilen: readonly Ansehzeile[]; treffer: number; abhaken: Abhaken }) {
  const { t } = useTranslation();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const alle = zeilen.length >= treffer;
  return (
    <>
      <Knopf amOrt gesperrt={laeuft} onKlick={() => void schreiben(() => abhaken(zeilen.map((z) => z.id)))}>
        ✓ {alle ? t("neu.abhaken.alle") : t("neu.abhaken.diese", { anzahl: zeilen.length })}
      </Knopf>
      {!alle && <p className="n-leise">{t("neu.abhaken.rest", { count: treffer - zeilen.length })}</p>}
      <Klage fehler={fehler} />
    </>
  );
}

function Buchung({ z, abhaken, onAnsehen }: { z: Ansehzeile; abhaken: Abhaken; onAnsehen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const wort = useKategoriewort();
  const name = useBuchungsname();
  const { laeuft, fehler, schreiben } = useSchreiben();
  return (
    <Zeile
      name={<b>{name(z.name)}</b>}
      klein={z.kontoName ? `${datum.mitJahr(z.datum)}, ${z.kontoName}` : datum.ohneJahr(z.datum)}
      wert={<Betrag cent={z.betrag} vorzeichen />}
      aktionen={
        <>
          <Knopfreihe>
            <Knopf amOrt gesperrt={laeuft} onKlick={() => void schreiben(() => abhaken([z.id]))}>
              ✓ {wort(z)}
            </Knopf>
            {/* Das Blatt weiss, was die Zeile nicht weiss (Vertrag), und bietet eine Kategorie nur an, wo sie passt. */}
            <Knopf zweit onKlick={onAnsehen}>
              {t(z.umbuchung || z.aufgeteilt ? "neu.ansehen" : "neu.buchung.andere")}
            </Knopf>
          </Knopfreihe>
          <Klage fehler={fehler} />
        </>
      }
    />
  );
}
