// Was an einer Rücklage seltener wechselt, je ein kleines Blatt: ihre Kategorie, Ziel oder fester
// Betrag, und das Ausbuchen einer von früher. Jedes sagt, was sich an früheren Monaten ändert.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ruecklagenplan, type Ruecklageblatt, type Ruecklagenform, type Ruecklagenformular } from "../../../../application";
import { altruecklageAusbuchen, buchungswahl, ruecklageFormAendern, ruecklageKategorieAendern, ruecklagenformular } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { Betragsfeld, Datumfeld, Formular, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Zielmonatsfeld } from "../bausteine/Monatsfeld";
import { heute, monatVersetzt, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";

/** Steht für „keine"; die Auswahl kennt nur Text. */
const KEINE = "";

interface Angaben {
  readonly b: Ruecklageblatt;
  readonly onFertig: () => void;
  readonly onSchliessen: () => void;
}

export function KategorieAendern({ b, onFertig, onSchliessen }: Angaben) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(ruecklagenformular, "formular", HAENGT_AM_GELD);
  return (
    <Blatt titel={t("neu.ruecklagen.kategorieFrage")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ kategorien }) => <Kategorieformular b={b} kategorien={kategorien} onFertig={onFertig} />}
      </Geladenes>
    </Blatt>
  );
}

function Kategorieformular({ b, kategorien, onFertig }: { b: Ruecklageblatt; kategorien: Ruecklagenformular["kategorien"]; onFertig: () => void }) {
  const { t } = useTranslation();
  const bisher = b.kategorieId ?? KEINE;
  const [id, setId] = useState(bisher);
  const gewaehlt = kategorien.find((k) => k.id === id);
  // Die eigene steht nicht zur Wahl, wenn dort inzwischen etwas anderes vorgeht.
  const alle = bisher && !kategorien.some((k) => k.id === bisher) ? [{ id: bisher, name: b.kategorie ?? "" }, ...kategorien] : kategorien;
  const speichern = async () => {
    if (id !== bisher) await ruecklageKategorieAendern(b.id, id || null, heute());
    onFertig();
  };
  return (
    <Formular onSpeichern={speichern}>
      <Wahlfeld
        name={t("neu.ruecklagen.kategorie")}
        wert={id}
        onAendern={setId}
        optionen={[{ wert: KEINE, text: t("neu.ruecklagen.keineKategorie") }, ...alle.map((k) => ({ wert: k.id, text: k.name }))]}
      />
      {id !== bisher && gewaehlt?.schon && <p className="n-leise">{t("neu.ruecklagen.schonBelegt", { name: gewaehlt.name, namen: gewaehlt.schon.join(", ") })}</p>}
      {id !== bisher && <p className="n-leise">{t(bisher ? "neu.ruecklagen.kategorieAnders" : "neu.ruecklagen.kategorieAbHeute")}</p>}
    </Formular>
  );
}

/** Vom Ziel zum festen Betrag oder umgekehrt. Es gilt seit dem Beginn, deshalb steht da, was heute anders wäre. */
export function FormAendern({ b, onFertig, onSchliessen }: Angaben) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const zumZiel = !b.ziel;
  const [cent, setCent] = useState<number | null>(null);
  const [bis, setBis] = useState(monatVersetzt(heute().slice(0, 7), 1));
  const form: Ruecklagenform = zumZiel ? { ziel: cent ?? 0, bis } : { jeMonat: cent ?? 0 };
  const plan = ruecklagenplan({ form, seit: b.beginn, angespart: b.angespart, ausgegeben: b.ausgegeben }, heute());
  const vorher = b.stand - b.imMinus;
  const speichern = async () => {
    if (!cent) return t("neu.keinBetrag");
    await ruecklageFormAendern(b.id, form, heute());
    onFertig();
  };
  return (
    <Blatt titel={t(zumZiel ? "neu.ruecklagen.bisZumZiel" : "neu.ruecklagen.festerBetrag")} onSchliessen={onSchliessen}>
      <Formular satz={zumZiel && plan ? t("neu.ruecklagen.betragJeMonat", { betrag: geld.formatMitSymbol(plan.jeMonat) }) : undefined} onSpeichern={speichern}>
        <Betragsfeld name={t(zumZiel ? "neu.ruecklagen.ziel" : "neu.ruecklagen.jeMonat")} cent={cent} onAendern={setCent} pflicht />
        {zumZiel && <Zielmonatsfeld name={t("neu.ruecklagen.bisWann")} wert={bis} onAendern={setBis} />}
        <p className="n-leise">
          {plan && !b.beginnt
            ? t("neu.ruecklagen.neuGerechnet", { monat: monat.mitJahr(b.beginn), betrag: geld.formatMitSymbol(plan.heute), statt: geld.formatMitSymbol(vorher) })
            : t("neu.ruecklagen.seitBeginn", { monat: monat.mitJahr(b.beginn) })}
        </p>
      </Formular>
    </Blatt>
  );
}

/** Nur für eine von früher: das Geld ist ausgegeben. Mit Ziel beginnt sie danach von vorn, sonst ist sie erledigt. */
export function Ausbuchen({ b, onFertig, onSchliessen }: Angaben) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => buchungswahl(b.id), b.id, HAENGT_AM_GELD);
  return (
    <Blatt titel={t("neu.ruecklagen.ausbuchen.titel", { name: b.name })} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(wahl) => <Ausbuchformular b={b} wahl={wahl} onFertig={onFertig} />}
      </Geladenes>
    </Blatt>
  );
}

function Ausbuchformular({ b, wahl, onFertig }: { b: Ruecklageblatt; wahl: Awaited<ReturnType<typeof buchungswahl>>; onFertig: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const benannt = useBuchungsname();
  const [buchungId, setBuchungId] = useState(KEINE);
  const buchung = wahl.find((x) => x.id === buchungId);
  const { werte, aendern } = useAnnahmen({ am: buchung?.datum ?? heute(), ziel: b.ziel?.betrag ?? null });
  const [betrag, setBetrag] = useState<number | null>(null);
  const speichern = async () => {
    if (!werte.am) return t("neu.fehlt");
    if ((!buchung && !betrag) || (b.ziel && !werte.ziel)) return t("neu.keinBetrag");
    await altruecklageAusbuchen(b.id, {
      datum: werte.am,
      ...(buchung ? { buchungId: buchung.id } : betrag ? { betrag } : {}),
      ...(b.ziel && werte.ziel ? { ziel: werte.ziel } : {}),
    });
    onFertig();
  };
  return (
    <Formular
      knopf={t("neu.ruecklagen.ausbuchen.knopf")}
      satz={t("neu.ruecklagen.abschluss.zum", { datum: werte.am ? datum.mitJahr(werte.am) : "" })}
      annahmen={<Datumfeld name={t("neu.ruecklagen.abschluss.tag")} wert={werte.am} onAendern={(d) => aendern("am", d)} />}
      onSpeichern={speichern}
    >
      <Wahlfeld
        name={t("neu.ruecklagen.ausbuchen.buchung")}
        wert={buchungId}
        onAendern={setBuchungId}
        optionen={[
          { wert: KEINE, text: t("neu.ruecklagen.ausbuchen.keine") },
          ...wahl.map((x) => ({ wert: x.id, text: `${datum.mitJahr(x.datum)} ${benannt(x.bezeichnung)}, ${geld.formatMitSymbol(Math.abs(x.betrag))}` })),
        ]}
      />
      {buchung ? <p className="n-leise">{t("neu.ruecklagen.ausbuchen.buchungFolge")}</p> : <Betragsfeld name={t("neu.ruecklagen.ausbuchen.betrag")} cent={betrag} onAendern={setBetrag} pflicht />}
      {b.ziel && <Betragsfeld name={t("neu.ruecklagen.abschluss.neuesZiel")} cent={werte.ziel} onAendern={(c) => aendern("ziel", c)} pflicht />}
      <p className="n-leise">{t(b.ziel ? "neu.ruecklagen.ausbuchen.vonVorn" : "neu.ruecklagen.ausbuchen.erledigt")}</p>
    </Formular>
  );
}
