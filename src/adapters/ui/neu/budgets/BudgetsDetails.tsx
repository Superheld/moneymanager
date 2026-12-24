// Budgets, Details: ein Jahr Monat für Monat zum Antippen, darunter der gewählte Monat, die beiden
// Arten getrennt, und beim laufenden, was dafür auf den Konten sein muss.
//
// Vergangene Monate und der laufende zeigen, was gebucht ist, kommende, was geplant ist.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Budgetbedarf, Budgetdetails, Budgetjahr, Budgetjahresmonat, Monatsbudget, Sammelbudget } from "../../../../application";
import { budgetbedarf, budgetdetails, budgetjahr } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Blaettern } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { BalkenZeile, Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag, Karte, Karten } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { BudgetBlatt, type BudgetAngabe } from "./BudgetBlatt";
import { Sammelwert, useAusgegeben } from "./teile";

type Oeffnen = (b: BudgetAngabe) => void;

export function BudgetsDetails() {
  const [offen, setOffen] = useState<BudgetAngabe | null>(null);
  return (
    <>
      <Jahr onOeffnen={setOffen} />
      {offen && <BudgetBlatt budget={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Jahr({ onOeffnen }: { onOeffnen: Oeffnen }) {
  const { t } = useTranslation();
  const dieser = heute().slice(0, 7);
  const dieses = Number(dieser.slice(0, 4));
  const [monat, setMonat] = useState(dieser);
  const jahr = Number(monat.slice(0, 4));
  const { stand, nochmal } = useFrisch(() => budgetjahr(jahr, heute()), String(jahr), HAENGT_AM_GELD);
  const j = stand.wert;
  const zu = (n: number) => setMonat(n === dieses ? dieser : `${n}-01`);
  if (j?.leer) return <Leer titel={t("neu.budgets.leer")}>{t("neu.budgets.leerText")}</Leer>;
  return (
    <>
      <Blaettern
        text={t("neu.budgets.jahr", { jahr })}
        // Solange ein Jahr geholt wird, geht nur der Weg zurück ins laufende.
        onZurueck={j?.davor || jahr > dieses ? () => zu(jahr - 1) : undefined}
        onWeiter={j?.danach || jahr < dieses ? () => zu(jahr + 1) : undefined}
      />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(x) => <Monate j={x} monat={monat} onMonat={setMonat} onOeffnen={onOeffnen} />}
      </Geladenes>
    </>
  );
}

function Monate({ j, monat, onMonat, onOeffnen }: { j: Budgetjahr; monat: string; onMonat: (monat: string) => void; onOeffnen: Oeffnen }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const name = useMonat();
  const { stand, nochmal } = useFrisch(() => budgetdetails(monat, heute()), monat, HAENGT_AM_GELD);
  const m = j.monate.find((x) => x.monat === monat);
  if (!m) return null;
  return (
    <>
      <Karten>
        <Karte name={t("neu.budgets.imJahr")} wert={<Betrag cent={j.summe} />} />
        <Karte name={t("neu.budgets.imSchnitt")} wert={<Betrag cent={j.schnitt} />} />
      </Karten>
      <Saeulen
        name={t("neu.budgets.jeMonatImJahr", { jahr: j.jahr, symbol: geld.symbol })}
        teile={[t("neu.budgets.uebertrag"), t("neu.budgets.monatlich")]}
        saeulen={j.monate.map((x) => ({
          id: x.monat,
          kurz: name.name(x.monat).charAt(0),
          name: name.name(x.monat),
          cent: x.summe,
          davon: [x.dazu, x.verbraucht],
          kommt: x.kommt,
        }))}
        gewaehlt={monat}
        onWahl={onMonat}
      />
      <Block titel={t("neu.budgets.monatssumme", { monat: name.name(monat), betrag: geld.formatMitSymbol(m.summe) })}>
        <Geladenes stand={stand} onNochmal={nochmal}>
          {(d) => <Monat m={m} d={d} onOeffnen={onOeffnen} />}
        </Geladenes>
      </Block>
      {monat === heute().slice(0, 7) && <AufKonten />}
    </>
  );
}

function Monat({ m, d, onOeffnen }: { m: Budgetjahresmonat; d: Budgetdetails; onOeffnen: Oeffnen }) {
  const { t } = useTranslation();
  const geld = useGeld();
  if (d.monatlich.length + d.sammelnd.length === 0) return <Liste leer={t("neu.budgets.monatNichts")} />;
  const betraege = { verbraucht: geld.formatMitSymbol(m.verbraucht), betrag: geld.formatMitSymbol(m.betrag) };
  // Was noch kommt, ist nur ein Betrag: verbraucht und angespart gibt es dort noch nicht.
  const geplant = (b: BudgetAngabe, cent: number, tiefe = 0) => <Zeile key={b.id} name={b.name} tiefe={tiefe} wert={<Betrag cent={cent} />} onKlick={() => onOeffnen(b)} />;
  return (
    <>
      {d.monatlich.length > 0 && (
        <>
          <h3 className="n-unter">{t(m.kommt ? "neu.budgets.monatlichPlan" : "neu.budgets.monatlichSumme", betraege)}</h3>
          <Liste geplant={m.kommt}>
            {d.monatlich.map((b) => (m.kommt ? geplant(b, b.betrag, b.tiefe) : <Monatszeile key={b.id} b={b} onKlick={() => onOeffnen(b)} />))}
          </Liste>
        </>
      )}
      {d.sammelnd.length > 0 && (
        <>
          <h3 className="n-unter">{t("neu.budgets.uebertragSumme", { betrag: geld.formatMitSymbol(m.dazu) })}</h3>
          <Liste geplant={m.kommt}>
            {d.sammelnd.map((b) => (m.kommt ? geplant(b, b.jeMonat) : <Sammelzeile key={b.id} b={b} onKlick={() => onOeffnen(b)} />))}
          </Liste>
        </>
      )}
    </>
  );
}

function Monatszeile({ b, onKlick }: { b: Monatsbudget; onKlick: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const ueber = b.verbraucht > b.betrag;
  const betrag = geld.formatMitSymbol(b.betrag);
  return (
    <BalkenZeile
      name={b.name}
      tiefe={b.tiefe}
      wert={<Betrag cent={b.verbraucht} />}
      ueber={ueber}
      anteil={b.verbraucht / b.betrag}
      klein={ueber ? t("neu.budgets.vonDrueber", { betrag, ueber: geld.formatMitSymbol(b.verbraucht - b.betrag) }) : t("neu.budgets.von", { betrag })}
      onKlick={onKlick}
    />
  );
}

function Sammelzeile({ b, onKlick }: { b: Sammelbudget; onKlick: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const ausgegeben = useAusgegeben();
  return (
    <Zeile
      name={b.name}
      klein={`${t("neu.budgets.blatt.dazu", { betrag: geld.formatMitSymbol(b.jeMonat) })}, ${ausgegeben(b.ausgegeben)}`}
      wert={<Sammelwert b={b} />}
      wertKlein={t(b.imMinus > 0 ? "neu.budgets.imMinus" : "neu.budgets.angespart")}
      onKlick={onKlick}
    />
  );
}

/** Angespartes und noch Offenes je Konto, neben dem Kontostand. Gilt für heute. */
function AufKonten() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => budgetbedarf(heute()), "bedarf", HAENGT_AM_GELD);
  return (
    <Block titel={t("neu.budgets.aufKonten")}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(x) => (
          <Liste>
            {x.konten.map((k) => (
              <Kontozeile key={k.kontoId} k={k} />
            ))}
            {x.ohneKonto > 0 && <Zeile name={t("neu.budgets.keinKonto")} klein={t("neu.budgets.keinKontoText")} wert={<Betrag cent={x.ohneKonto} />} />}
          </Liste>
        )}
      </Geladenes>
    </Block>
  );
}

function Kontozeile({ k }: { k: Budgetbedarf }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const mit = (schluessel: string, cent: number) => t(`neu.budgets.${schluessel}`, { betrag: geld.formatMitSymbol(cent) });
  const klein = [
    mit("kontostand", k.stand),
    k.ruecklagen > 0 && mit("fuerRuecklagen", k.ruecklagen),
    k.kommtNoch > 0 && mit("kommenNoch", k.kommtNoch),
  ].filter(Boolean);
  return (
    <Zeile
      name={k.name}
      klein={klein.join(", ")}
      wert={<Betrag cent={k.summe} />}
      wertKlein={k.fehlt > 0 && <span className="n-falsch">{mit("esFehlen", k.fehlt)}</span>}
    />
  );
}
