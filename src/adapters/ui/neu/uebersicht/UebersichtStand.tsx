// Übersicht, Stand: was ist frei, was ist zu tun, was ist zuletzt passiert, was kommt noch.
// Danach Budgets und Konten. Von hier aus geht es in die Konten und zu den Aufgaben. Gerechnet wird nichts, `uebersichtsstand` bringt jede Zahl.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { EinrichtungsschrittId, Standbudget, Standkonto } from "../../../../application";
import { uebersichtsstand } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Hinweis } from "../bausteine/Bedienung";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { HAENGT_AN_ALLEM, useFrisch } from "../bausteine/frisch";
import { BalkenZeile, Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen, type BereichId } from "../bausteine/rahmenKontext";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { BudgetBlatt } from "../budgets/BudgetBlatt";
import { Freigabehinweis } from "../fints/Freigabehinweis";
import { useKontoDazu } from "../fints/KontoDazu";
import { KommtBlock, Zuletztliste } from "./Geldzeilen";

/** Wo man sagt, was der App noch fehlt. */
const FEHLT_IN: Readonly<Record<EinrichtungsschrittId, BereichId>> = {
  konto: "konten",
  buchungen: "konten",
  kategorien: "aufgaben",
  vertraege: "vertraege",
  budgets: "budgets",
  ruecklagen: "ruecklagen",
};

export function UebersichtStand() {
  const { t } = useTranslation();
  const datum = useDatum();
  const { oeffnen } = useRahmen();
  const dazu = useKontoDazu({ titel: "neu.uebersicht.leer", text: "neu.uebersicht.leerText" });
  const { stand, nochmal } = useFrisch(() => uebersichtsstand(heute()), "stand", HAENGT_AN_ALLEM);
  const [budget, setBudget] = useState<Standbudget | null>(null);
  const [offen, setOffen] = useState<Buchungswahl | null>(null);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(s) =>
          s.konten.length === 0 ? (
            dazu.leer
          ) : (
            <>
              <GrosseZahl
                ueber={t("neu.freiBis", { datum: datum.ohneJahr(s.bis) })}
                wert={<Betrag cent={s.frei} />}
                unter={t(s.frei < 0 ? "neu.uebersicht.verplant" : "neu.uebersicht.nichtVerplant")}
              />
              <Freigabehinweis />
              {s.aufgaben > 0 && <Hinweis onKlick={() => oeffnen("aufgaben")}>{t("neu.uebersicht.aufgaben", { count: s.aufgaben })}</Hinweis>}
              {s.fehlt && <Hinweis onKlick={() => oeffnen(FEHLT_IN[s.fehlt!])}>{t("neu.uebersicht.fehlt.titel", { was: t(`neu.uebersicht.fehlt.${s.fehlt}`) })}</Hinweis>}
              <Block titel={t("neu.uebersicht.zuletzt")}>
                <Zuletztliste zeilen={s.zuletzt} onWahl={setOffen} />
              </Block>
              <KommtBlock kommt={s.kommt} onWahl={setOffen} />
              <Block titel={t("neu.bereich.budgets")}>
                <Liste leer={t("neu.uebersicht.keineBudgets")}>
                  {s.budgets.map((b) => (
                    <Budgetzeile key={b.id} b={b} onKlick={() => setBudget(b)} />
                  ))}
                </Liste>
              </Block>
              <Block titel={t("neu.bereich.konten")}>
                <Liste>
                  {s.konten.map((k) => (
                    <Kontozeile key={k.id} k={k} onKlick={() => oeffnen("konten", { seite: "stand", angabe: k.id })} />
                  ))}
                </Liste>
              </Block>
              {budget && <BudgetBlatt budget={budget} onSchliessen={() => setBudget(null)} />}
              {offen && <BuchungBlatt buchung={offen} onSchliessen={() => setOffen(null)} />}
            </>
          )
        }
      </Geladenes>
      {dazu.blatt}
    </>
  );
}

function Kontozeile({ k, onKlick }: { k: Standkonto; onKlick: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  if (k.depot) return <Zeile name={k.name} klein={t("neu.wertVom", { datum: datum.mitJahr(k.depot.stichtag) })} wert={<Betrag cent={k.depot.wert} />} onKlick={onKlick} />;
  // Auf einem Konto, das nicht für den Alltag da ist und an dem nichts hängt, wiederholte
  // „davon frei" nur den Stand, und mit der grossen Zahl oben hat es nichts zu tun. Ebenso im
  // Minus: von einer Schuld ist nichts frei.
  const frei = k.frei !== k.stand || (k.liquide && k.stand > 0);
  return (
    <Zeile
      name={k.name}
      wert={<Betrag cent={k.stand} />}
      wertKlein={
        frei && (
          <>
            {t("neu.uebersicht.davonFrei")} <Betrag cent={k.frei} />
          </>
        )
      }
      onKlick={onKlick}
    />
  );
}

function Budgetzeile({ b, onKlick }: { b: Standbudget; onKlick: () => void }) {
  const { t } = useTranslation();
  const drueber = b.verbraucht > b.betrag;
  return (
    <BalkenZeile
      name={b.name}
      tiefe={b.tiefe}
      onKlick={onKlick}
      wert={<Betrag cent={drueber ? b.verbraucht - b.betrag : b.offen} />}
      wertZusatz={t(drueber ? "neu.uebersicht.drueber" : "neu.uebersicht.offen")}
      ueber={drueber}
      anteil={b.betrag > 0 ? b.verbraucht / b.betrag : drueber ? 1 : 0}
      klein={
        <>
          <Betrag cent={b.verbraucht} /> {t("neu.uebersicht.von")} <Betrag cent={b.betrag} /> {t("neu.uebersicht.verbraucht")}
        </>
      }
    />
  );
}
