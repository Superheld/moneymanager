// Eine neue Rücklage: wofür, und entweder ein Ziel mit dem Monat, in dem es da sein soll, oder ein
// fester Betrag je Monat. Was daraus folgt, steht im Satz darunter, bevor gespeichert wird.
//
// Sie darf in der Vergangenheit beginnen und schon Angespartes mitbringen: so zieht eine
// Rücklage um, die es ausserhalb der App längst gibt.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ruecklagenplan, type Ruecklagenform, type Ruecklagenformular } from "../../../../application";
import { ruecklageErstellen, ruecklagenformular } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Aufklapper, Wahlknoepfe } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Formular, Textfeld, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Liste, Zeile } from "../bausteine/Liste";
import { Monatsfeld, Zielmonatsfeld } from "../bausteine/Monatsfeld";
import { useRahmen } from "../bausteine/rahmenKontext";
import { heute, monatVersetzt, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { alsSatz } from "./teile";

/** Eine Rücklage, die schon läuft, kann vor Jahren begonnen haben. */
const SEIT_WANN_ZURUECK = 36;
/** Steht für „auf keinem Konto" und „keine Kategorie"; die Auswahl kennt nur Text. */
const KEINS = "";

const inEinemJahr = (monat: string) => {
  let m = monat;
  for (let i = 0; i < 12; i++) m = monatVersetzt(m, 1);
  return m;
};

export function RuecklageNeu({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(ruecklagenformular, "formular", HAENGT_AM_GELD);
  return (
    <Blatt titel={t("neu.ruecklagen.neu")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(wahl) => <Eingabe wahl={wahl} onFertig={onSchliessen} />}
      </Geladenes>
    </Blatt>
  );
}

function Eingabe({ wahl, onFertig }: { wahl: Ruecklagenformular; onFertig: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const { altOeffnen } = useRahmen();
  const dieser = heute().slice(0, 7);
  const [name, setName] = useState("");
  const [art, setArt] = useState<"ziel" | "fest">("ziel");
  const { werte, aendern } = useAnnahmen({
    ziel: null as number | null,
    bis: inEinemJahr(dieser),
    jeMonat: null as number | null,
    seit: dieser,
    angespart: null as number | null,
    kontoId: wahl.kontoId ?? KEINS,
    kategorieId: KEINS,
  });
  const form: Ruecklagenform = art === "ziel" ? { ziel: werte.ziel ?? 0, bis: werte.bis } : { jeMonat: werte.jeMonat ?? 0 };
  const angespart = werte.angespart ?? undefined;
  const plan = ruecklagenplan({ form, seit: werte.seit, angespart }, heute());
  const konto = wahl.konten.find((k) => k.id === werte.kontoId)?.name;
  const kategorie = wahl.kategorien.find((k) => k.id === werte.kategorieId);

  const speichern = async () => {
    if (!(art === "ziel" ? werte.ziel : werte.jeMonat)) return t("neu.keinBetrag");
    await ruecklageErstellen({
      name: name.trim(),
      form,
      seit: werte.seit,
      ...(angespart ? { angespart } : {}),
      ...(werte.kontoId ? { kontoId: werte.kontoId } : {}),
      ...(kategorie ? { kategorieId: kategorie.id } : {}),
    });
    onFertig();
  };

  const saetze = [
    alsSatz([
      art === "ziel" && plan && t("neu.ruecklagen.betragJeMonat", { betrag: geld.formatMitSymbol(plan.jeMonat) }),
      konto ? t("neu.ruecklagen.aufKonto", { konto }) : t("neu.ruecklagen.aufKeinem"),
      werte.seit !== dieser && t("neu.ruecklagen.abMonat", { monat: monat.mitJahr(werte.seit) }),
      kategorie && t("neu.ruecklagen.mitKategorie", { name: kategorie.name }),
    ]),
    plan && plan.heute > 0 && t("neu.ruecklagen.heuteDa", { betrag: geld.formatMitSymbol(plan.heute) }),
  ].filter(Boolean);
  return (
    <>
      <Formular
        satz={saetze.join(". ")}
        onSpeichern={speichern}
        annahmen={
          <>
            <Monatsfeld name={t("neu.ruecklagen.seitWann")} wert={werte.seit} zurueck={SEIT_WANN_ZURUECK} onAendern={(w) => aendern("seit", w)} />
            <Betragsfeld name={t("neu.ruecklagen.schonAngespart")} cent={werte.angespart} onAendern={(c) => aendern("angespart", c)} hinweis={t("neu.ruecklagen.schonAngespartHinweis")} />
            <Kontofeld wert={werte.kontoId} konten={wahl.konten} onAendern={(w) => aendern("kontoId", w)} />
            <Wahlfeld
              name={t("neu.ruecklagen.kategorieFrage")}
              wert={werte.kategorieId}
              onAendern={(w) => aendern("kategorieId", w)}
              optionen={[{ wert: KEINS, text: t("neu.ruecklagen.keineKategorie") }, ...wahl.kategorien.map((k) => ({ wert: k.id, text: k.name }))]}
            />
            {kategorie?.schon && <p className="n-leise">{t("neu.ruecklagen.schonBelegt", { name: kategorie.name, namen: kategorie.schon.join(", ") })}</p>}
          </>
        }
      >
        <Textfeld name={t("neu.ruecklagen.wofuer")} wert={name} onAendern={setName} pflicht hoechstens={60} platzhalter={t("neu.ruecklagen.wofuerBeispiel")} />
        <Wahlknoepfe
          name={t("neu.ruecklagen.wie")}
          wert={art}
          onWahl={setArt}
          optionen={[
            { wert: "ziel", text: t("neu.ruecklagen.bisZumZiel") },
            { wert: "fest", text: t("neu.ruecklagen.festerBetrag") },
          ]}
        />
        {art === "ziel" ? (
          <>
            <Betragsfeld name={t("neu.ruecklagen.ziel")} cent={werte.ziel} onAendern={(c) => aendern("ziel", c)} pflicht />
            <Zielmonatsfeld name={t("neu.ruecklagen.bisWann")} wert={werte.bis} onAendern={(w) => aendern("bis", w)} />
          </>
        ) : (
          <Betragsfeld name={t("neu.ruecklagen.jeMonat")} cent={werte.jeMonat} onAendern={(c) => aendern("jeMonat", c)} pflicht />
        )}
      </Formular>
      <Aufklapper text={t("neu.ruecklagen.ersatz")}>
        <Liste>
          <Zeile name={t("neu.buchung.inDerAlten")} klein={t("neu.ruecklagen.ersatzKlein")} weiter={t("neu.oeffnen")} onKlick={() => altOeffnen("ruecklagen")} />
        </Liste>
      </Aufklapper>
    </>
  );
}

/** Wo das Geld liegt; auf keinem Konto geht auch. */
export function Kontofeld({ wert, konten, onAendern }: { wert: string; konten: Ruecklagenformular["konten"]; onAendern: (id: string) => void }) {
  const { t } = useTranslation();
  return (
    <Wahlfeld
      name={t("neu.ruecklagen.konto")}
      wert={wert}
      onAendern={onAendern}
      optionen={[...konten.map((k) => ({ wert: k.id, text: k.name })), { wert: KEINS, text: t("neu.ruecklagen.keinKonto") }]}
    />
  );
}
