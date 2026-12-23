// Die Angaben zur Vorsorge: anlegen und ändern.
//
// Beim Anlegen wird alles gefragt, was niemand sonst weiss, auch die Rendite: eine
// vorbelegte läse sich als Empfehlung. Den Namen vergibt die App, es gibt nur ein Ziel. Und
// was monatlich dazukommt, fragt sie nicht, das steht in den Verträgen.
//
// Beim Ändern zeigt jedes Feld, was in dem Monat galt, ab dem die Änderung gelten soll, bis
// jemand es anfasst. Geschickt wird nur, was danach anders ist.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vorsorgeangaben, Vorsorgeueberblick } from "../../../../application";
import { vorsorgeAendern, vorsorgeAnnahmeLoeschen, vorsorgezielFestlegen, vorsorgezielLoeschen } from "../../../dienstzugang";
import { useGeld, useProzent } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Formular, Prozentfeld, Textfeld, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Monatsfeld } from "../bausteine/Monatsfeld";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { heute, useMonat } from "../bausteine/zeit";

/** Weiter voraus ist ein Jahr ein Tippfehler. */
const JAHRE_VORAUS = 80;

interface Werte {
  readonly wunsch: number | null;
  readonly rente: number | null;
  readonly jahr: string;
  readonly monat: string;
  readonly jahre: string;
  readonly renditeBp: number | null;
}

type Aendern = <K extends keyof Werte>(feld: K, wert: Werte[K]) => void;

/** Unlesbares wird NaN; der Satz dazu kommt vom Speichern (`annahmenPruefen`). */
const eingabe = (w: Werte) => ({
  zielMonat: `${w.jahr.trim()}-${w.monat}`,
  wunschMonatlich: w.wunsch ?? Number.NaN,
  renteMonatlich: w.rente ?? 0,
  entnahmeJahre: w.jahre.trim() ? Number(w.jahre) : Number.NaN,
  renditeBp: w.renditeBp ?? Number.NaN,
});

/** Der Satz, warum das Jahr nicht geht. */
function useJahrpruefung(): (jahr: string) => string | undefined {
  const { t } = useTranslation();
  const von = Number(heute().slice(0, 4));
  const bis = von + JAHRE_VORAUS;
  return (jahr) => (/^\d{4}$/.test(jahr.trim()) && Number(jahr) >= von && Number(jahr) <= bis ? undefined : t("neu.vorsorge.jahrGeht", { von, bis }));
}

function Wunschfeld({ werte, aendern }: { werte: Werte; aendern: Aendern }) {
  const { t } = useTranslation();
  return <Betragsfeld name={t("neu.vorsorge.wasWillstDu")} cent={werte.wunsch} onAendern={(c) => aendern("wunsch", c)} pflicht hinweis={t("neu.vorsorge.heutigesGeld")} />;
}

function Felder({ werte, aendern, mitMonat = false }: { werte: Werte; aendern: Aendern; /** Beim Anlegen ist er eine Annahme und steht hinter „Ändern". */ mitMonat?: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      <Betragsfeld name={t("neu.vorsorge.renteFeld")} cent={werte.rente} onAendern={(c) => aendern("rente", c)} hinweis={t("neu.vorsorge.renteLeer")} />
      <Textfeld name={t("neu.vorsorge.jahrFeld")} wert={werte.jahr} onAendern={(w) => aendern("jahr", w)} nurZiffern hoechstens={4} pflicht />
      {mitMonat && <Zielmonat werte={werte} aendern={aendern} />}
      <Textfeld name={t("neu.vorsorge.jahreFeld")} wert={werte.jahre} onAendern={(w) => aendern("jahre", w)} nurZiffern hoechstens={2} pflicht />
      <Prozentfeld name={t("neu.vorsorge.renditeFeld")} bp={werte.renditeBp} onAendern={(bp) => aendern("renditeBp", bp)} hinweis={t("neu.vorsorge.renditeHinweis")} pflicht />
    </>
  );
}

function Zielmonat({ werte, aendern }: { werte: Werte; aendern: Aendern }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const monate = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
  return <Wahlfeld name={t("neu.vorsorge.monatFeld")} wert={werte.monat} onAendern={(w) => aendern("monat", w)} optionen={monate.map((m) => ({ wert: m, text: monat.name(`2000-${m}`) }))} />;
}

export function VorsorgeNeu({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const pruefen = useJahrpruefung();
  const { werte, aendern } = useAnnahmen<Werte>({ wunsch: null, rente: null, jahr: "", monat: "01", jahre: "", renditeBp: null });
  const speichern = async () => {
    const klage = pruefen(werte.jahr);
    if (klage) return klage;
    await vorsorgezielFestlegen({ bezeichnung: t("neu.vorsorge.name"), ...eingabe(werte) }, heute());
    onSchliessen();
  };
  return (
    <Blatt titel={t("neu.vorsorge.neu")} onSchliessen={onSchliessen}>
      <Formular satz={t("neu.vorsorge.abMonat", { monat: monat.name(`2000-${werte.monat}`) })} annahmen={<Zielmonat werte={werte} aendern={aendern} />} onSpeichern={speichern}>
        <Wunschfeld werte={werte} aendern={aendern} />
        <Felder werte={werte} aendern={aendern} />
      </Formular>
    </Blatt>
  );
}

const werteAus = (a: Vorsorgeangaben): Werte => ({
  wunsch: a.wunschMonatlich,
  rente: a.renteMonatlich,
  jahr: a.zielMonat.slice(0, 4),
  monat: a.zielMonat.slice(5),
  jahre: String(a.entnahmeMonate / 12),
  renditeBp: a.renditeBp,
});

export function VorsorgeAendern({ v, onSchliessen, onEntfernt }: { v: Vorsorgeueberblick; onSchliessen: () => void; onEntfernt: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const prozent = useProzent();
  const monat = useMonat();
  const pruefen = useJahrpruefung();
  const [abMonat, setAbMonat] = useState(() => heute().slice(0, 7));
  const gilt = werteAus([...v.annahmen].reverse().find((a) => a.abMonat <= abMonat) ?? v.annahme);
  const { werte, aendern } = useAnnahmen<Werte>(gilt);
  const [falsch, setFalsch] = useState<Vorsorgeangaben | null>(null);
  const [entfernen, setEntfernen] = useState(false);
  // Wer einen früheren Monat wählt, ändert nur bis zum nächsten Eintrag der Reihe.
  const danach = v.annahmen.find((a) => a.abMonat > abMonat);

  const speichern = async () => {
    if (!werte.wunsch) return t("neu.keinBetrag");
    if (werte.jahr !== gilt.jahr) {
      const klage = pruefen(werte.jahr);
      if (klage) return klage;
    }
    const [neu, bisher] = [eingabe(werte), eingabe(gilt)];
    const anders = Object.fromEntries((Object.keys(neu) as (keyof typeof neu)[]).filter((f) => neu[f] !== bisher[f]).map((f) => [f, neu[f]]));
    if (Object.keys(anders).length > 0) await vorsorgeAendern(v.zielId, { abMonat, ...anders });
    onSchliessen();
  };

  const satz = t("neu.vorsorge.satz", {
    ab: /^\d{4}$/.test(werte.jahr) ? monat.mitJahr(`${werte.jahr}-${werte.monat}`) : werte.jahr,
    count: Number(werte.jahre) || 0,
    rente: geld.formatMitSymbol(werte.rente ?? 0),
    rendite: prozent((werte.renditeBp ?? 0) / 10000, 2),
    monat: monat.mitJahr(abMonat),
  });

  return (
    <Blatt titel={t("neu.vorsorge.aendern")} onSchliessen={onSchliessen}>
      <Formular
        satz={satz}
        onSpeichern={speichern}
        annahmen={
          <>
            <Felder werte={werte} aendern={aendern} mitMonat />
            <Monatsfeld name={t("neu.vorsorge.giltAb")} wert={abMonat} nichtVor={v.annahmen[0]?.abMonat} onAendern={setAbMonat} />
            {danach && <p className="n-leise">{t("neu.vorsorge.dannWieder", { monat: monat.mitJahr(danach.abMonat) })}</p>}
            {v.annahmen.length > 1 && (
              <Block titel={t("neu.vorsorge.bisher")}>
                <Liste>
                  {[...v.annahmen].reverse().map((a) => {
                    const inhalt = {
                      name: t("neu.vorsorge.abMonat", { monat: monat.mitJahr(a.abMonat) }),
                      klein: t("neu.vorsorge.eintrag", { wunsch: geld.formatMitSymbol(a.wunschMonatlich), rente: geld.formatMitSymbol(a.renteMonatlich), rendite: prozent(a.renditeBp / 10000, 2) }),
                    };
                    return a.bleibt ? <Zeile key={a.abMonat} {...inhalt} /> : <Zeile key={a.abMonat} {...inhalt} weiter={t("neu.entfernen")} onKlick={() => setFalsch(a)} />;
                  })}
                </Liste>
              </Block>
            )}
            <Knopf zweit onKlick={() => setEntfernen(true)}>
              {t("neu.vorsorge.entfernen")}
            </Knopf>
          </>
        }
      >
        <Wunschfeld werte={werte} aendern={aendern} />
      </Formular>
      {falsch && (
        <Rueckfrage
          titel={t("neu.vorsorge.eintragEntfernen")}
          knopf={t("neu.entfernen")}
          onTun={() => vorsorgeAnnahmeLoeschen(v.zielId, falsch.abMonat, heute())}
          onFertig={() => setFalsch(null)}
          onSchliessen={() => setFalsch(null)}
        >
          <EintragFolge annahmen={v.annahmen} weg={falsch} />
        </Rueckfrage>
      )}
      {entfernen && (
        <Rueckfrage titel={t("neu.vorsorge.wirklich")} knopf={t("neu.vorsorge.entfernen")} onTun={() => vorsorgezielLoeschen()} onFertig={onEntfernt} onSchliessen={() => setEntfernen(false)}>
          <p>{t("neu.vorsorge.folge.alles")}</p>
        </Rueckfrage>
      )}
    </Blatt>
  );
}

/** Was gilt, wenn dieser Eintrag weg ist: der davor, oder bis zum nächsten gar nichts. */
function EintragFolge({ annahmen, weg }: { annahmen: readonly Vorsorgeangaben[]; weg: Vorsorgeangaben }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const i = annahmen.findIndex((a) => a.abMonat === weg.abMonat);
  const davor = annahmen[i - 1];
  const naechster = annahmen[i + 1];
  return (
    <p>
      {davor
        ? t("neu.vorsorge.folge.davor", { monat: monat.mitJahr(weg.abMonat), seit: monat.mitJahr(davor.abMonat) })
        : naechster && t("neu.vorsorge.folge.erster", { monat: monat.mitJahr(naechster.abMonat) })}
    </p>
  );
}
