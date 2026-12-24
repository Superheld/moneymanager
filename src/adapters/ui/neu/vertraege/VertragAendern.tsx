// Einen Vertrag ändern: gefragt wird der Betrag, alles andere steht hinter „Ändern". Geschickt
// wird nur, was jemand geändert hat.
//
// **Beenden ist nicht Löschen.** Ein beendeter Vertrag behält seine Buchungen und wird danach
// nicht mehr geplant; Löschen ist für einen, den es nie gab.
//
// Ob es eine Ausgabe oder eine Einnahme ist, lässt sich nicht wechseln: mit der Richtung passte
// keine der bisherigen Buchungen mehr dazu.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vertragsaenderung, Vertragsblatt } from "../../../../application";
import { vertragAendern, vertragLoeschen } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Datumfeld, Formular, Textfeld, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { Kategoriefeld, KEINE, kuendigungGeaendert, Kuendigungsfelder, Turnusfeld, wahlHolen, type Kuendigungswerte, type Wahl } from "./felder";
import { useKontosatz, type Turnus } from "./teile";

export function VertragAendern({ v, onSchliessen, onEntfernt }: { v: Vertragsblatt; onSchliessen: () => void; onEntfernt: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(wahlHolen, "wahl", HAENGT_AM_GELD);
  return (
    <Blatt titel={t("neu.vertraege.aendern", { name: v.name })} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(wahl) => <Eingabe v={v} wahl={wahl} onSchliessen={onSchliessen} onEntfernt={onEntfernt} />}
      </Geladenes>
    </Blatt>
  );
}

const text = (monate: number | undefined) => (monate === undefined ? "" : String(monate));

function Eingabe({ v, wahl, onSchliessen, onEntfernt }: { v: Vertragsblatt; wahl: Wahl; onSchliessen: () => void; onEntfernt: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const kontosatz = useKontosatz();
  // Ohne Betrag gibt es auch keinen Turnus, keinen Tag und kein Konto: dann geht alles mit.
  const alles = v.betrag === undefined;
  const vorher = {
    cent: (v.betrag ?? null) as number | null,
    name: v.name,
    rhythmus: (v.rhythmus ?? "monatlich") as Turnus,
    naechste: v.angaben.termin ?? (alles ? heute() : ""),
    kontoId: v.konto?.id ?? (alles ? (wahl.kontoId ?? KEINE) : KEINE),
    nachKontoId: v.nachKonto?.id ?? KEINE,
    kategorieId: v.kategorie?.id ?? KEINE,
    inhaberId: v.angaben.inhaberId ?? KEINE,
  };
  const { werte, aendern } = useAnnahmen(vorher);
  const vorherK: Kuendigungswerte = {
    seit: v.angaben.seit,
    mindestMonate: text(v.angaben.mindestMonate),
    fristMonate: text(v.angaben.fristMonate),
    verlaengerungMonate: text(v.angaben.verlaengerungMonate),
  };
  const kuendigung = useAnnahmen(vorherK);
  const [offen, setOffen] = useState<"beenden" | "loeschen" | null>(null);
  const weiter = useSchreiben();
  // Ein stillgelegtes Konto steht nicht mehr zur Wahl, das eingetragene schon.
  const konten = [...wahl.konten, ...[v.konto, v.nachKonto].flatMap((k) => (k && !wahl.konten.some((x) => x.id === k.id) ? [k] : []))];
  // Nach dem, was eingetragen IST: fiele der Eintrag mit der Wahl weg, setzte die Auswahl sich zurück.
  const optionen = (bisher: string) => [...(bisher ? [] : [{ wert: KEINE, text: t("neu.vertraege.ohneKonto") }]), ...konten.map((k) => ({ wert: k.id, text: k.name }))];
  const konto = (id: string) => konten.find((k) => k.id === id)?.name;

  const speichern = async () => {
    if (!werte.cent) return t("neu.keinBetrag");
    const anders = (feld: keyof typeof vorher) => alles || werte[feld] !== vorher[feld];
    const k = kuendigungGeaendert(vorherK, kuendigung.werte);
    const a: Vertragsaenderung = {
      ...(werte.name !== vorher.name ? { name: werte.name } : {}),
      ...(anders("cent") ? { betrag: Math.abs(werte.cent) } : {}),
      // Der neue Turnus zählt von dem Tag an, der daneben steht.
      ...(anders("rhythmus") || anders("naechste") ? { rhythmus: werte.rhythmus, ...(werte.naechste ? { naechste: werte.naechste } : {}) } : {}),
      ...(anders("kontoId") && werte.kontoId ? { kontoId: werte.kontoId } : {}),
      ...(werte.nachKontoId !== vorher.nachKontoId ? { nachKontoId: werte.nachKontoId } : {}),
      ...(werte.kategorieId !== vorher.kategorieId ? { kategorieId: werte.kategorieId || null } : {}),
      ...(werte.inhaberId !== vorher.inhaberId ? { inhaberId: werte.inhaberId || null } : {}),
      ...(k ? { kuendigung: k } : {}),
    };
    if (Object.keys(a).length > 0) await vertragAendern(v.id, a, heute());
    onSchliessen();
  };

  return (
    <>
      <Formular
        satz={[t(`neu.vertraege.turnus.${werte.rhythmus}`), kontosatz(v.art, konto(werte.kontoId), konto(werte.nachKontoId)), v.ende && t(v.beendet ? "neu.vertraege.endete" : "neu.vertraege.endet", { datum: datum.mitJahr(v.ende) })]
          .filter(Boolean)
          .join(", ")}
        onSpeichern={speichern}
        annahmen={
          <>
            <Textfeld name={t("neu.vertraege.name")} wert={werte.name} onAendern={(w) => aendern("name", w)} pflicht hoechstens={60} />
            <Turnusfeld wert={werte.rhythmus} onAendern={(w) => aendern("rhythmus", w)} />
            <Datumfeld name={t("neu.vertraege.naechste")} wert={werte.naechste} onAendern={(w) => aendern("naechste", w)} />
            <Wahlfeld name={t("neu.vertraege.konto")} wert={werte.kontoId} onAendern={(w) => aendern("kontoId", w)} optionen={optionen(vorher.kontoId)} />
            {v.art === "umbuchung" && <Wahlfeld name={t("neu.vertraege.nachKonto")} wert={werte.nachKontoId} onAendern={(w) => aendern("nachKontoId", w)} optionen={optionen(vorher.nachKontoId)} />}
            <Kategoriefeld art={v.art} wert={werte.kategorieId} kategorien={wahl.kategorien} onAendern={(w) => aendern("kategorieId", w)} />
            {wahl.personen.length > 0 && (
              <Wahlfeld
                name={t("neu.vertraege.inhaber")}
                wert={werte.inhaberId}
                onAendern={(w) => aendern("inhaberId", w)}
                optionen={[{ wert: KEINE, text: t("neu.vertraege.ohneInhaber") }, ...wahl.personen.map((p) => ({ wert: p.id, text: p.name }))]}
              />
            )}
            {v.art !== "umbuchung" && <Kuendigungsfelder werte={kuendigung.werte} aendern={kuendigung.aendern} />}
            {v.ende ? (
              <>
                <Knopf zweit gesperrt={weiter.laeuft} onKlick={async () => void ((await weiter.schreiben(() => vertragAendern(v.id, { ende: null }, heute()))) && onSchliessen())}>
                  {t("neu.vertraege.dochWeiter")}
                </Knopf>
                <Klage fehler={weiter.fehler} />
              </>
            ) : (
              <Knopf zweit onKlick={() => setOffen("beenden")}>
                {t("neu.vertraege.beenden")}
              </Knopf>
            )}
            <Knopf zweit onKlick={() => setOffen("loeschen")}>
              {t("neu.vertraege.loeschen")}
            </Knopf>
          </>
        }
      >
        <Betragsfeld name={t("neu.vertraege.betrag")} cent={werte.cent} onAendern={(c) => aendern("cent", c)} pflicht />
      </Formular>
      {offen === "beenden" && <VertragBeenden v={v} onFertig={onSchliessen} onSchliessen={() => setOffen(null)} />}
      {offen === "loeschen" && (
        <Rueckfrage titel={t("neu.vertraege.wirklich", { name: v.name })} knopf={t("neu.vertraege.loeschen")} onTun={() => vertragLoeschen(v.id)} onFertig={onEntfernt} onSchliessen={() => setOffen(null)}>
          <p>{t("neu.vertraege.folge")}</p>
          <p>{t("neu.vertraege.lieberBeenden")}</p>
        </Rueckfrage>
      )}
    </>
  );
}

/** Beenden: zu welchem Tag. Vorgeschlagen wird der nächste Termin, sonst heute. */
export function VertragBeenden({ v, onFertig, onSchliessen }: { v: Vertragsblatt; onFertig: () => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [ende, setEnde] = useState(v.kuendigung?.endeDatum ?? heute());
  const speichern = async () => {
    if (!ende) return t("neu.fehlt");
    await vertragAendern(v.id, { ende }, heute());
    onFertig();
  };
  return (
    <Blatt titel={t("neu.vertraege.beendenTitel", { name: v.name })} onSchliessen={onSchliessen}>
      <Formular satz={t("neu.vertraege.beendenText")} onSpeichern={speichern}>
        <Datumfeld name={t("neu.vertraege.letzterTag")} wert={ende} onAendern={setEnde} />
      </Formular>
    </Blatt>
  );
}
