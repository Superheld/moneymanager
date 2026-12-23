// „Zu erledigen": was auf eine Antwort wartet, über alle Konten.
//
// Eine Buchung hier zählt trotzdem schon in der Kategorie, die daneben steht; abhaken heisst
// „stimmt so". Jede Zeile schreibt für sich: wer eine Liste durchgeht, tippt schneller, als ein
// Server antwortet, und ein gesperrter Bildschirm schluckte jeden zweiten Tipp.

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AUFGABENSEITE_HOECHSTENS, betrifft, type Aufgabensicht, type Aufgabenzeile, type DoppelteAufgabe, type Kuendigungsaufgabe } from "../../../../application";
import { aufgaben, buchungenAbhaken, dublettenFreigeben } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { useBuchungsname, useKategoriewort } from "../bausteine/Buchungszeile";
import { HAENGT_AN_ALLEM, inSeiten, useFrisch } from "../bausteine/frisch";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Fehlgeschlagen, Laedt, Leer } from "../bausteine/Zustaende";
import { DoppelteBlatt } from "./DoppelteBlatt";

type Abhaken = (ids: readonly string[]) => Promise<void>;

/** Die Sicht als Liste, die seitenweise wächst: geblättert wird nur in den Buchungen. */
interface Seite {
  readonly treffer: number;
  readonly zeilen: readonly Aufgabenzeile[];
  readonly sicht: Aufgabensicht;
}

async function seiteHolen(seite: { ab: number; anzahl: number }): Promise<Seite> {
  const sicht = await aufgaben(seite, heute());
  return { treffer: sicht.buchungen.treffer, zeilen: sicht.buchungen.zeilen, sicht };
}

/**
 * Rückt die Liste nach, liegt unter dem Finger auf einmal eine andere Buchung, und der zweite
 * Tipp eines Doppeltipps hakte sie ungesehen ab. Einen Augenblick lang gilt deshalb keiner.
 */
const RUHE_MS = 350;

export function Aufgaben() {
  const { t } = useTranslation();
  const liste = useSeitenweise<Aufgabenzeile, Seite>((seite) => inSeiten(seiteHolen, seite, AUFGABENSEITE_HOECHSTENS), {
    schluessel: "aufgaben",
    filter: [],
    anzahl: AUFGABENSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });
  const [offen, setOffen] = useState<Buchungswahl | null>(null);

  const s = liste.stand;
  const nachgerueckt = useRef(-Infinity);
  // Geschrieben, aber noch zu sehen, bis die Liste neu da ist.
  const abgehakt = useRef(new Set<string>());
  const erste = s?.zeilen.map((z) => z.id).join(" ");
  const vorher = useRef(erste);
  useLayoutEffect(() => {
    if (vorher.current !== undefined && vorher.current !== erste) nachgerueckt.current = performance.now();
    vorher.current = erste;
    abgehakt.current.clear();
  }, [erste]);
  const abhaken = async (ids: readonly string[]) => {
    if (performance.now() - nachgerueckt.current < RUHE_MS || ids.every((id) => abgehakt.current.has(id))) return;
    await buchungenAbhaken(ids);
    for (const id of ids) abgehakt.current.add(id);
  };
  return (
    <>
      {!s ? (
        liste.laedt ? (
          <Laedt />
        ) : (
          <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />
        )
      ) : s.sicht.anzahl === 0 ? (
        <Leer titel={t("neu.aufgaben.fertig")}>{t("neu.aufgaben.fertigText")}</Leer>
      ) : (
        <>
          {s.treffer > 0 && (
            <Block titel={t("neu.aufgaben.buchungen", { count: s.treffer })}>
              {s.treffer > 1 && <AlleAbhaken zeilen={s.zeilen} treffer={s.treffer} abhaken={abhaken} />}
              <Liste>
                {s.zeilen.map((z) => (
                  <Buchung key={z.id} z={z} abhaken={abhaken} onAnsehen={() => setOffen({ id: z.id, name: z.name })} />
                ))}
              </Liste>
              <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
            </Block>
          )}
          {s.sicht.kuendigungen.length > 0 && <Kuendigungen kuendigungen={s.sicht.kuendigungen} />}
          {s.sicht.doppelte.treffer > 0 && <Doppelte doppelte={s.sicht.doppelte} />}
        </>
      )}
      {offen && <BuchungBlatt buchung={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

/** Hakt ab, was dasteht, und nichts, was niemand gesehen hat; der Rest rückt danach nach. */
function AlleAbhaken({ zeilen, treffer, abhaken }: { zeilen: readonly Aufgabenzeile[]; treffer: number; abhaken: Abhaken }) {
  const { t } = useTranslation();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const alle = zeilen.length >= treffer;
  return (
    <>
      <Knopf gesperrt={laeuft} onKlick={() => void schreiben(() => abhaken(zeilen.map((z) => z.id)))}>
        ✓ {alle ? t("neu.aufgaben.alle") : t("neu.aufgaben.diese", { anzahl: zeilen.length })}
      </Knopf>
      {!alle && <p className="n-leise">{t("neu.aufgaben.rest", { count: treffer - zeilen.length })}</p>}
      <Klage fehler={fehler} />
    </>
  );
}

function Buchung({ z, abhaken, onAnsehen }: { z: Aufgabenzeile; abhaken: Abhaken; onAnsehen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const wort = useKategoriewort();
  const name = useBuchungsname();
  const { laeuft, fehler, schreiben } = useSchreiben();
  return (
    <Zeile
      name={<b>{name(z.name)}</b>}
      klein={`${datum.mitJahr(z.datum)}, ${z.kontoName}`}
      wert={<Betrag cent={z.betrag} vorzeichen />}
      aktionen={
        <>
          <Knopfreihe>
            <Knopf gesperrt={laeuft} onKlick={() => void schreiben(() => abhaken([z.id]))}>
              ✓ {wort(z)}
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

function Kuendigungen({ kuendigungen }: { kuendigungen: readonly Kuendigungsaufgabe[] }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const { altOeffnen } = useRahmen();
  return (
    <Block titel={t("neu.bereich.vertraege")}>
      <Liste>
        {kuendigungen.map((k) => (
          <Zeile
            key={k.vertragId}
            name={<b>{k.name}</b>}
            klein={t("neu.aufgaben.kuendigen")}
            wert={t("neu.aufgaben.bis", { datum: datum.mitJahr(k.kuendigenBis) })}
            onKlick={() => altOeffnen("vertraege")}
          />
        ))}
      </Liste>
    </Block>
  );
}

function Doppelte({ doppelte }: { doppelte: Aufgabensicht["doppelte"] }) {
  const { t } = useTranslation();
  const [offen, setOffen] = useState<DoppelteAufgabe | null>(null);
  const rest = doppelte.treffer - doppelte.paare.length;
  return (
    <Block titel={t("neu.aufgaben.doppelt")}>
      <p className="n-leise">{t("neu.aufgaben.doppeltText")}</p>
      <Liste>
        {doppelte.paare.map((p) => (
          <Paar key={p.zeilen.map((z) => z.id).join(" ")} p={p} onEntfernen={() => setOffen(p)} />
        ))}
      </Liste>
      {rest > 0 && <p className="n-leise">{t("neu.aufgaben.doppeltRest", { count: rest })}</p>}
      {offen && <DoppelteBlatt paar={offen} onSchliessen={() => setOffen(null)} />}
    </Block>
  );
}

function Paar({ p, onEntfernen }: { p: DoppelteAufgabe; onEntfernen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const name = useBuchungsname();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [a, b] = p.zeilen;
  return (
    <Zeile
      name={<b>{name(b.name || a.name)}</b>}
      klein={p.zeilen.map((z) => (
        <span className="n-eigene-zeile" key={z.id}>
          {datum.mitJahr(z.datum)}, {z.kontoName}
        </span>
      ))}
      wert={<Betrag cent={b.betrag} vorzeichen />}
      wertKlein={t("neu.aufgaben.zweimal")}
      aktionen={
        <>
          <Knopfreihe>
            <Knopf gesperrt={laeuft} onKlick={() => void schreiben(() => dublettenFreigeben(a.umsatzId, b.umsatzId))}>
              {t("neu.aufgaben.esSindZwei")}
            </Knopf>
            <Knopf zweit onKlick={onEntfernen}>
              {t("neu.aufgaben.eineEntfernen")}
            </Knopf>
          </Knopfreihe>
          <Klage fehler={fehler} />
        </>
      }
    />
  );
}

/** Die Zahl neben „Zu erledigen" in der Navigation und in „Mehr". Bei null steht nichts da. */
export function AufgabenMarke() {
  const { stand } = useFrisch(async () => (await aufgaben({ ab: 0, anzahl: 1 }, heute())).anzahl, "marke", HAENGT_AN_ALLEM);
  return stand.wert ? <span className="n-marke">{stand.wert}</span> : null;
}
