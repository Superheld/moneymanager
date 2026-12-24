// Ein Abruf bei einem Bankzugang: PIN, wenn nötig eine TAN, und was dabei herauskam. Der Zeitraum
// ist eine Annahme: alles seit dem letzten Abruf, beim ersten Mal, was die Bank noch hergibt.
//
// Derselbe Aufruf in jeder Betriebsart (`bankAbrufen`): in der Desktop-App läuft er hier, mit
// dem Server als Auftrag dort. Neu laden muss danach niemand, der Abruf meldet seine Änderung.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AbrufBefund, Abrufergebnis, Bankzugangszeile, DepotBefund } from "../../../../application";
import { bankAbrufen, bankzugaenge } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Formular, Textfeld, Wahlfeld } from "../bausteine/Formular";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Betrag } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { keineBank, PinFeld, TanBlatt, Unterwegs, useBankfrage } from "./Bankfrage";

const EIGENER = "eigener";
const STUFEN = ["30", "90", "180", "360"];

export function Abruf({ z, pinVorher, onUnterwegs }: { z: Bankzugangszeile; /** Eben beim Anmelden getippt: dann fragt hier niemand noch einmal. */ pinVorher?: string; onUnterwegs?: (an: boolean) => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const bank = useBankfrage();
  const [pin, setPin] = useState(pinVorher ?? "");
  const [fragtPin, setFragtPin] = useState(pinVorher === undefined);
  const [zeitraum, setZeitraum] = useState("");
  const [tage, setTage] = useState("");
  const [ergebnis, setErgebnis] = useState<Abrufergebnis | null>(null);
  if (ergebnis) return <Ergebnis e={ergebnis} />;

  const grund = keineBank(z.kannTaeglich);
  if (grund) return <p>{t(grund)}</p>;

  const gewuenscht = zeitraum === "" ? undefined : Number(zeitraum === EIGENER ? tage : zeitraum);
  const vorgabe = z.abgerufenBis
    ? t("neu.bank.seit", { datum: datum.mitJahr(z.abgerufenBis) })
    : z.verbindungen.some((v) => v.abgerufenBis)
      ? t("neu.bank.seitLetztem")
      : z.vorhaltTage
        ? t("neu.bank.allesWasDa", { count: z.vorhaltTage })
        : t("neu.bank.letzteTage", { count: 30 });

  const abrufen = async () => {
    if (gewuenscht !== undefined && !(Number.isInteger(gewuenscht) && gewuenscht > 0)) return t("neu.ganzeZahl");
    onUnterwegs?.(true);
    const { ergebnis: e, absage } = await bank.fuehren(pin, async (fragen, sauber) => {
      // Frisch geholt: der letzte Abruf hat die Parameter der Bank am Zugang fortgeschrieben.
      const zugang = (await bankzugaenge()).find((x) => x.id === z.id);
      if (!zugang) throw new Error(t("fehler.bankzugang.unbekannt"));
      return gesaeubert(await bankAbrufen(zugang, pin, fragen, heute(), gewuenscht), sauber);
    });
    if (absage !== undefined) {
      onUnterwegs?.(false);
      setFragtPin(true);
      return absage;
    }
    setPin("");
    setErgebnis(e!);
  };

  return (
    <>
      <Formular
        knopf={t(bank.laeuft ? "neu.bank.laeuft" : "neu.bank.jetztAbrufen")}
        onSpeichern={abrufen}
        satz={gewuenscht ? t("neu.bank.letzteTage", { count: gewuenscht }) : vorgabe}
        annahmen={
          <>
            <Wahlfeld
              name={t("neu.bank.zeitraum")}
              wert={zeitraum}
              onAendern={setZeitraum}
              optionen={[{ wert: "", text: vorgabe }, ...STUFEN.map((n) => ({ wert: n, text: t("neu.bank.letzteTage", { count: Number(n) }) })), { wert: EIGENER, text: t("neu.bank.eigener") }]}
            />
            {zeitraum === EIGENER && <Textfeld name={t("neu.bank.wieVieleTage")} wert={tage} onAendern={setTage} nurZiffern pflicht hoechstens={4} />}
            {/* Kein Fehler: die Bank liefert dann weniger, und ohne den Satz läse sich das wie alles. */}
            {!!z.vorhaltTage && !!gewuenscht && gewuenscht > z.vorhaltTage && <p className="n-leise">{t("neu.bank.nurSoWeit", { count: z.vorhaltTage })}</p>}
          </>
        }
      >
        {fragtPin && <PinFeld wert={pin} onAendern={setPin} ueberFints={z.kannTaeglich} />}
        {bank.laeuft && <Unterwegs />}
      </Formular>
      {bank.frage && <TanBlatt frage={bank.frage} onFertig={bank.schliessen} />}
    </>
  );
}

/** Texte der Bank stehen im Ergebnis je Konto; auch dort hat eine PIN nichts verloren. */
function gesaeubert(e: Abrufergebnis, sauber: (text: string) => string): Abrufergebnis {
  return {
    konten: e.konten.map((k) => ({ ...k, ...(k.fehler ? { fehler: sauber(k.fehler) } : {}), ...(k.warnungen ? { warnungen: k.warnungen.map(sauber) } : {}) })),
    depots: e.depots.map((d) => ({ ...d, ...(d.fehler ? { fehler: sauber(d.fehler) } : {}) })),
  };
}

function Ergebnis({ e }: { e: Abrufergebnis }) {
  const { t } = useTranslation();
  const { oeffnen } = useRahmen();
  const neu = e.konten.reduce((n, k) => n + (k.ergebnis?.neu ?? 0), 0);
  const gescheitert = [...e.konten, ...e.depots].some((x) => x.fehler);
  if (e.konten.length + e.depots.length === 0) return <p>{t("neu.bank.nichtsVerbunden")}</p>;
  return (
    <Block titel={neu > 0 ? t("neu.bank.neue", { count: neu }) : t(gescheitert ? "neu.bank.nichtAlles" : "neu.bank.nichtsNeues")}>
      <Liste>
        {e.konten.map((k) => (
          <Kontozeile key={k.zahlungskontoId} k={k} />
        ))}
        {e.depots.map((d) => (
          <Depotzeile key={d.schluessel} d={d} />
        ))}
      </Liste>
      {neu > 0 && <Knopf onKlick={() => oeffnen("aufgaben")}>{t("neu.ansehen")}</Knopf>}
    </Block>
  );
}

function Kontozeile({ k }: { k: AbrufBefund }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const zusatz = [
    k.ergebnis?.ergaenzt ? t("neu.bank.ergaenzt", { count: k.ergebnis.ergaenzt }) : null,
    k.speicherzeitraumErreicht ? t("neu.bank.nurSoWeit", { count: k.speicherzeitraumErreicht }) : null,
    ...(k.warnungen ?? []),
  ].filter((x): x is string => x !== null);
  return (
    <Zeile
      name={<b>{k.bezeichnung}</b>}
      klein={
        <>
          {k.fehler ? <span className="n-falsch n-eigene-zeile">{k.fehler}</span> : <span className="n-eigene-zeile">{t("neu.konten.vonBis", { von: datum.mitJahr(k.von), bis: datum.mitJahr(k.bis) })}</span>}
          {zusatz.map((x, i) => (
            <span className="n-eigene-zeile" key={i}>
              {x}
            </span>
          ))}
        </>
      }
      wert={k.fehler ? undefined : t("neu.bank.anzahlNeu", { count: k.ergebnis?.neu ?? 0 })}
      wertKlein={k.bankSaldo != null ? <Betrag cent={k.bankSaldo} /> : undefined}
    />
  );
}

function Depotzeile({ d }: { d: DepotBefund }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const u = d.uebernahme;
  return (
    <Zeile
      name={<b>{d.bezeichnung}</b>}
      klein={d.fehler ? <span className="n-falsch">{d.fehler}</span> : u ? t("neu.wertVom", { datum: datum.mitJahr(u.stichtag) }) : t("neu.bank.depotLeer")}
      wert={u && !u.ohneGesamtwert && u.gesamtwert !== undefined ? <Betrag cent={u.gesamtwert} /> : undefined}
    />
  );
}
