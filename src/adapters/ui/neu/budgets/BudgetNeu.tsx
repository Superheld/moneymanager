// Ein neues Budget: wofür und wie viel. Art, Konto und Beginn nimmt die App aus den bisherigen
// Ausgaben an und sagt es in einem Satz.
//
// Ein Budget hängt an einer Kategorie und heisst wie sie. Wer etwas schreibt, das es noch nicht
// gibt, legt die Kategorie mit an; auch das steht im Satz, bevor gespeichert wird.
//
// Es darf in der Vergangenheit beginnen und schon Angespartes mitbringen: so zieht ein Budget
// um, das es ausserhalb der App längst gibt.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Budgetidee, Budgetkategorie, Budgetwahl } from "../../../../application";
import { budgetannahme, budgetErstellen, budgetwahl } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { useNachladen } from "../../bausteine/useNachladen";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Formular, Textfeld, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Monatsfeld } from "../bausteine/Monatsfeld";
import { useKontoDazu } from "../fints/KontoDazu";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { Artfeld } from "./BudgetAendern";

type Art = Budgetidee["art"];

/** Ein Budget, das schon läuft, kann vor Jahren begonnen haben. */
const SEIT_WANN_ZURUECK = 36;

const schluessel = (name: string) => name.trim().toLocaleLowerCase("de");

export function BudgetNeu({
  idee,
  kategorieId,
  onSchliessen,
}: {
  /** Ein angenommener Vorschlag: seine Kategorie, Art und sein Betrag stehen schon da. */
  idee?: Budgetidee;
  /** Nur die Kategorie steht schon da; Art und Betrag nimmt die App wie sonst an. */
  kategorieId?: string;
  onSchliessen: () => void;
}) {
  const { t } = useTranslation();
  const dazu = useKontoDazu({ text: "neu.budgets.erstKonto", bleiben: true });
  const { stand, nochmal } = useFrisch(() => budgetwahl(heute()), "wahl", HAENGT_AM_GELD);
  return (
    <Blatt titel={t("neu.budgets.neu")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(wahl) =>
          wahl.konten.length === 0 ? (
            dazu.leer
          ) : (
            <Eingabe wahl={wahl} idee={idee} kategorieId={idee?.kategorieId ?? kategorieId} onFertig={onSchliessen} />
          )
        }
      </Geladenes>
      {dazu.blatt}
    </Blatt>
  );
}

function Eingabe({ wahl, idee, kategorieId, onFertig }: { wahl: Budgetwahl; idee?: Budgetidee; kategorieId?: string; onFertig: () => void }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const geld = useGeld();
  const dieser = heute().slice(0, 7);
  const [name, setName] = useState(() => wahl.kategorien.find((k) => k.id === kategorieId)?.name ?? "");
  const kategorie = name.trim() ? wahl.kategorien.find((k) => schluessel(k.name) === schluessel(name)) : undefined;
  const fragt = kategorie && !kategorie.hindernis ? kategorie.id : null;
  const annahme = useNachladen(fragt ? () => budgetannahme(fragt, heute()) : null, [fragt]);
  const gilt = fragt ? annahme.wert : null;
  const schnitt = idee && idee.kategorieId === fragt ? idee : gilt?.schnitt;
  const { werte, aendern } = useAnnahmen({
    cent: (schnitt?.betrag ?? null) as number | null,
    art: (schnitt?.art ?? "monatlich") as Art,
    kontoId: gilt?.kontoId ?? wahl.kontoId ?? wahl.konten[0].id,
    abMonat: dieser,
    angespart: null as number | null,
  });
  const hindernis = useHindernis(kategorie);
  const konto = wahl.konten.find((k) => k.id === werte.kontoId)?.name;
  const neu = name.trim() !== "" && !kategorie;
  const angespart = werte.art === "uebertrag" ? werte.angespart : null;

  const speichern = async () => {
    if (hindernis) return hindernis;
    if (!werte.cent) return t("neu.keinBetrag");
    // Sonst gälte eine Annahme, die niemand gelesen hat.
    if (fragt && annahme.laedt) return t("neu.budgets.gleich");
    await budgetErstellen({ wofuer: kategorie ? { kategorieId: kategorie.id } : { neu: name.trim() }, art: werte.art, betrag: werte.cent, kontoId: werte.kontoId, abMonat: werte.abMonat, ...(angespart ? { angespart } : {}) });
    onFertig();
  };

  const saetze = [
    [t(`neu.budgets.art.${werte.art}`), t("neu.budgets.vomKonto", { konto }), werte.abMonat !== dieser && t("neu.budgets.abMonat", { monat: monat.mitJahr(werte.abMonat) }), angespart && t("neu.budgets.mitAngespartem", { betrag: geld.formatMitSymbol(angespart) })].filter(Boolean).join(", "),
    neu && t("neu.budgets.neueKategorie", { name: name.trim() }),
    gilt?.dach && t("neu.budgets.nichtMehrIm", { name: gilt.dach }),
  ].filter(Boolean);
  return (
    <Formular
      satz={saetze.join(". ")}
      onSpeichern={speichern}
      annahmen={
        <>
          <Artfeld wert={werte.art} onAendern={(w) => aendern("art", w)} />
          <Monatsfeld name={t("neu.budgets.seitWann")} wert={werte.abMonat} zurueck={SEIT_WANN_ZURUECK} onAendern={(w) => aendern("abMonat", w)} />
          {werte.art === "uebertrag" && <Betragsfeld name={t("neu.budgets.schonAngespart")} cent={werte.angespart} onAendern={(c) => aendern("angespart", c)} />}
          <Wahlfeld name={t("neu.budgets.konto")} wert={werte.kontoId} onAendern={(w) => aendern("kontoId", w)} optionen={wahl.konten.map((k) => ({ wert: k.id, text: k.name }))} />
        </>
      }
    >
      <Textfeld
        name={t("neu.budgets.wofuer")}
        wert={name}
        onAendern={setName}
        pflicht
        hoechstens={60}
        platzhalter={t("neu.budgets.wofuerBeispiel")}
        vorschlaege={wahl.kategorien.filter((k) => !k.hindernis).map((k) => k.name)}
        hinweis={hindernis}
      />
      <Betragsfeld
        name={t(werte.art === "uebertrag" ? "neu.budgets.jeMonatDazu" : "neu.budgets.jeMonat")}
        cent={werte.cent}
        onAendern={(c) => aendern("cent", c)}
        pflicht
        hinweis={schnitt && werte.cent === schnitt.betrag ? t("neu.budgets.soVielBisher") : undefined}
      />
    </Formular>
  );
}

/** Warum es an dieser Kategorie nicht geht, als Satz. */
function useHindernis(k: Budgetkategorie | undefined): string | undefined {
  const { t } = useTranslation();
  const h = k?.hindernis;
  if (!k || !h) return undefined;
  if (h.art === "ruecklage") return t("neu.budgets.hindernis.ruecklage", { name: k.name, ruecklage: h.name });
  return t(`neu.budgets.hindernis.${h.art}`, { name: k.name });
}
