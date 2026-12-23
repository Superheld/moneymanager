// Budgets, Stand: was diesen Monat noch da ist und was sich angesammelt hat, die beiden Arten
// getrennt; darunter, wofür sich nach den bisherigen Ausgaben ein weiteres lohnt.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Abhaengigkeit, Budgetidee, Budgetsstand, Monatsbudget, Sammelbudget } from "../../../../application";
import { budgetsstand, budgetvorschlagVerwerfen, uebertragvorschlagVerwerfen } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { useNachruecken } from "../bausteine/Abhakliste";
import { Aufklapper } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { BalkenZeile, Block, Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Betrag, Karte, Karten } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { BudgetBlatt, type BudgetAngabe } from "./BudgetBlatt";
import { BudgetNeu } from "./BudgetNeu";
import { Sammelwert } from "./teile";

/** Dazu die Einstellungen: dort steht, welcher Vorschlag abgelehnt ist. */
const HAENGT_AN: Abhaengigkeit = { ...HAENGT_AM_GELD, bereiche: [...(HAENGT_AM_GELD.bereiche ?? []), "einstellungen"] };

/** Mehr Vorschläge auf einmal wären eine Liste, die abzuarbeiten ist. */
const IDEEN = 2;

export function BudgetsStand() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => budgetsstand(heute()), "stand", HAENGT_AN);
  const [offen, setOffen] = useState<BudgetAngabe | null>(null);
  const [neu, setNeu] = useState<{ idee?: Budgetidee } | null>(null);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(s) => (
          <>
            {s.monatlich.length + s.sammelnd.length === 0 ? <Leer titel={t("neu.budgets.leer")}>{t("neu.budgets.leerText")}</Leer> : <Budgets s={s} onOeffnen={setOffen} />}
            <Ideen ideen={s.ideen} onJa={(idee) => setNeu({ idee })} />
            <Knopf onKlick={() => setNeu({})}>{t("neu.budgets.neu")}</Knopf>
          </>
        )}
      </Geladenes>
      {offen && <BudgetBlatt budget={offen} onSchliessen={() => setOffen(null)} />}
      {neu && <BudgetNeu idee={neu.idee} onSchliessen={() => setNeu(null)} />}
    </>
  );
}

function Budgets({ s, onOeffnen }: { s: Budgetsstand; onOeffnen: (b: BudgetAngabe) => void }) {
  const { t } = useTranslation();
  return (
    <>
      <Karten>
        <Karte name={t("neu.budgets.summeOffen")} wert={<Betrag cent={s.offen} />} />
        <Karte name={t("neu.budgets.summeAngespart")} wert={<Betrag cent={s.angespart} />} />
      </Karten>
      {s.monatlich.length > 0 && (
        <Block titel={t("neu.budgets.monatlich")}>
          <Liste>
            {s.monatlich.map((b) => (
              <Monatszeile key={b.id} b={b} onKlick={() => onOeffnen(b)} />
            ))}
          </Liste>
        </Block>
      )}
      {s.sammelnd.length > 0 && (
        <Block titel={t("neu.budgets.uebertrag")}>
          <Liste>
            {s.sammelnd.map((b) => (
              <Sammelzeile key={b.id} b={b} onKlick={() => onOeffnen(b)} />
            ))}
          </Liste>
        </Block>
      )}
    </>
  );
}

function Monatszeile({ b, onKlick }: { b: Monatsbudget; onKlick: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  if (b.beginnt) return <Zeile name={b.name} tiefe={b.tiefe} klein={t("neu.budgets.beginnt", { monat: monat.mitJahr(b.beginnt) })} onKlick={onKlick} />;
  const ueber = b.verbraucht > b.betrag;
  return (
    <BalkenZeile
      name={b.name}
      tiefe={b.tiefe}
      wert={<Betrag cent={ueber ? b.verbraucht - b.betrag : b.offen} />}
      wertZusatz={t(ueber ? "neu.budgets.drueber" : "neu.budgets.offen")}
      ueber={ueber}
      anteil={b.verbraucht / b.betrag}
      klein={t("neu.budgets.verbraucht", { verbraucht: geld.formatMitSymbol(b.verbraucht), betrag: geld.formatMitSymbol(b.betrag) })}
      onKlick={onKlick}
    />
  );
}

function Sammelzeile({ b, onKlick }: { b: Sammelbudget; onKlick: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  return (
    <Zeile
      name={b.name}
      klein={b.beginnt ? t("neu.budgets.beginnt", { monat: monat.mitJahr(b.beginnt) }) : t("neu.budgets.kommtDazu", { betrag: geld.formatMitSymbol(b.jeMonat) })}
      wert={b.beginnt ? undefined : <Sammelwert b={b} />}
      wertKlein={b.beginnt ? undefined : t(b.imMinus > 0 ? "neu.budgets.imMinus" : "neu.budgets.angespart")}
      onKlick={onKlick}
    />
  );
}

function Ideen({ ideen, onJa }: { ideen: readonly Budgetidee[]; onJa: (i: Budgetidee) => void }) {
  const { t } = useTranslation();
  // Nach einem Nein rückt der nächste Vorschlag an dieselbe Stelle.
  const giltTipp = useNachruecken(ideen.map((i) => i.kategorieId).join(" "));
  const karte = (i: Budgetidee) => <Idee key={i.kategorieId} idee={i} giltTipp={giltTipp} onJa={() => onJa(i)} />;
  const weitere = ideen.slice(IDEEN);
  return (
    <>
      {ideen.slice(0, IDEEN).map(karte)}
      {weitere.length > 0 && <Aufklapper text={t("neu.budgets.weitereIdeen", { count: weitere.length })}>{weitere.map(karte)}</Aufklapper>}
    </>
  );
}

function Idee({ idee, giltTipp, onJa }: { idee: Budgetidee; giltTipp: () => boolean; onJa: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [abgelehnt, setAbgelehnt] = useState(false);
  const nein = async () => {
    if (!giltTipp() || abgelehnt) return;
    // Je Art ein eigener Merkzettel, wie bisher.
    if (await schreiben(() => (idee.art === "monatlich" ? budgetvorschlagVerwerfen : uebertragvorschlagVerwerfen)(idee.kategorieId))) setAbgelehnt(true);
  };
  return (
    <section className="n-vorschlag">
      <div>
        <b>{t("neu.budgets.idee", { name: idee.name })}</b>
        <p className="n-leise">{t(idee.art === "monatlich" ? "neu.budgets.ideeMonatlich" : "neu.budgets.ideeUebertrag", { betrag: geld.formatMitSymbol(idee.betrag) })}</p>
      </div>
      <Knopfreihe>
        <Knopf gesperrt={laeuft || abgelehnt} onKlick={() => giltTipp() && onJa()}>
          {t("neu.ja")}
        </Knopf>
        <Knopf zweit amOrt gesperrt={laeuft || abgelehnt} onKlick={() => void nein()}>
          {t("neu.nein")}
        </Knopf>
      </Knopfreihe>
      <Klage fehler={fehler} />
    </section>
  );
}
