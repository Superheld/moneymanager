// Die Kategorien zur Wahl: die wenigen naheliegenden als Knöpfe, die ganze Liste als Blatt.
//
// **Was eine Umschichtung bezeichnet, steht nicht zur Wahl.** Die Kategorie bestimmt, ob eine
// Buchung als Ausgabe zählt; eine solche machte aus ihr eine Umbuchung ohne zweites Konto, und
// das Geld fehlte in jeder Rechnung. Umgebucht wird mit dem Konto, nicht über die Kategorie.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Buchungsblatt, Cent, Kategorie } from "../../../../application";
import type { Nachgeladen } from "../../bausteine/useNachladen";
import { Blatt } from "./Blatt";
import { Textfeld } from "./Formular";
import { Liste, Zeile } from "./Liste";
import { Klage, type Schreiben } from "./Schreiben";
import { Geladenes } from "./Zustaende";

const waehlbar = (k: Kategorie) => k.defaultCharakter !== "Umschichtung";

/** Mehr Knöpfe wären wieder eine Liste. */
const NAHELIEGEND = 4;

/**
 * Was am ehesten passt, das Beste zuerst: der Vorschlag der App, was andere Buchungen vom
 * selben Empfänger tragen, dann die Kategorien der monatlichen Budgets (`budgetiert`): dorthin
 * geht das meiste.
 */
export function naheliegende(
  blatt: Pick<Buchungsblatt, "kategorieId" | "weitere">,
  kategorien: readonly Kategorie[],
  budgetiert: readonly string[],
): Kategorie[] {
  const offen = kategorien.filter(waehlbar);
  const eigene = offen.find((k) => k.id === blatt.kategorieId);
  const vomSelben = blatt.weitere.flatMap((w) => {
    // Eine Zeile nennt nur den Namen; steht er zweimal im Baum, ist nicht zu sagen, wer gemeint ist.
    const gleichnamig = w.kategorie ? offen.filter((k) => k.name === w.kategorie) : [];
    return gleichnamig.length === 1 ? gleichnamig : [];
  });
  const mitBudget = budgetiert.flatMap((id) => offen.filter((k) => k.id === id));
  return [...new Set([...(eigene ? [eigene] : []), ...vomSelben, ...mitBudget])].slice(0, NAHELIEGEND);
}

/** Der Baum als flache Reihe: jede oberste, darunter ihre Unterkategorien; was zum Betrag passt, zuerst. */
function reihe(kategorien: readonly Kategorie[], suche: string, betrag: Cent): { k: Kategorie; tiefe: number }[] {
  const offen = kategorien.filter(waehlbar);
  const ids = new Set(offen.map((k) => k.id));
  const q = suche.trim().toLocaleLowerCase();
  const trifft = (k: Kategorie) => k.name.toLocaleLowerCase().includes(q);
  const ast = (k: Kategorie, tiefe: number, eltern: boolean): { k: Kategorie; tiefe: number }[] => {
    const selbst = eltern || trifft(k);
    const kinder = offen.filter((c) => c.elternId === k.id).flatMap((c) => ast(c, tiefe + 1, selbst));
    return selbst || kinder.length > 0 ? [{ k, tiefe }, ...kinder] : [];
  };
  const art = betrag < 0 ? "Aufwand" : "Ertrag";
  const oben = offen.filter((k) => !k.elternId || !ids.has(k.elternId));
  return [...oben.filter((k) => k.defaultCharakter === art), ...oben.filter((k) => k.defaultCharakter !== art)].flatMap((k) => ast(k, 0, false));
}

export function Kategorienblatt({
  kategorien,
  onNochmal,
  gewaehlt,
  betrag,
  schreiben,
  onWahl,
  onSchliessen,
}: {
  kategorien: Nachgeladen<readonly Kategorie[]>;
  onNochmal: () => void;
  gewaehlt?: string;
  betrag: Cent;
  schreiben: Schreiben;
  /** `null`: ausdrücklich keine. */
  onWahl: (kategorieId: string | null) => void;
  onSchliessen: () => void;
}) {
  const { t } = useTranslation();
  const [suche, setSuche] = useState("");
  return (
    <Blatt titel={t("neu.buchung.wofuer")} onSchliessen={onSchliessen}>
      <Klage fehler={schreiben.fehler} />
      <Geladenes stand={kategorien} onNochmal={onNochmal}>
        {(liste) => (
          <>
            <Textfeld name={t("neu.suchen")} wert={suche} onAendern={setSuche} />
            <Liste>
              {reihe(liste, suche, betrag).map(({ k, tiefe }) => (
                <Zeile key={k.id} name={k.name} tiefe={tiefe} weiter={k.id === gewaehlt ? "✓" : undefined} onKlick={() => onWahl(k.id)} />
              ))}
              {!suche.trim() && <Zeile name={t("neu.buchung.ohneKategorie")} weiter={gewaehlt ? undefined : "✓"} onKlick={() => onWahl(null)} />}
            </Liste>
          </>
        )}
      </Geladenes>
    </Blatt>
  );
}
