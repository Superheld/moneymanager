// Eine Buchung ansehen und sagen, wofür sie war. Von jeder Buchungszeile aus zu öffnen.
//
// Noch nicht angesehen: die Frage „Wofür war das?" mit den naheliegenden Kategorien, ein Tipp
// ordnet zu und hakt ab. Angesehen: was die Buchung ist; ein Tipp auf die Kategorie ändert sie, der
// Stift den Rest, und was selten vorkommt, steht hinter dem einen Aufklapper (`BuchungMehr`).
// Die Kategorie schreibt `kategorieSetzen`, das nur Kennung und Kategorie nimmt: das Blatt kann
// seit Minuten offen sein und schickt deshalb nie die Buchung zurück.
//
// **Keine Kategorienknöpfe, wo eine Kategorie schadet:** eine Umbuchung verschiebt eigenes
// Geld, eine aufgeteilte trägt ihre Kategorien an den Teilen, und eine Vertragszahlung zählt
// über den Vertrag.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Buchungsblatt } from "../../../../application";
import { buchungenAbhaken, buchungsblatt, kategorienliste, kategorieSetzen } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useNachladen } from "../../bausteine/useNachladen";
import { Aufklapper, Hinweis, Wahlknoepfe } from "./Bedienung";
import { Blatt } from "./Blatt";
import { BuchungAendern } from "./BuchungAendern";
import { BuchungMehr } from "./BuchungMehr";
import { Buchungszeile, useBuchungsname, useKategoriewort } from "./Buchungszeile";
import { DoppelteBlatt } from "./DoppelteBlatt";
import { HAENGT_AN_ALLEM, useFrisch } from "./frisch";
import { Kategorienblatt, naheliegende } from "./Kategorienwahl";
import { Knopf } from "./Knopf";
import { Block, Liste, Zeile } from "./Liste";
import { useRahmen } from "./rahmenKontext";
import { Klage, useSchreiben } from "./Schreiben";
import { Betrag, GrosseZahl } from "./Zahlen";
import { Geladenes, Laedt } from "./Zustaende";
import { heute } from "./zeit";

/** Welche Buchung; der Name steht schon da, bevor sie geladen ist. */
export interface Buchungswahl {
  readonly id: string;
  readonly name: string;
}

const MEHR = "mehr";

export function BuchungBlatt({
  buchung,
  ausBudget,
  ausVertrag,
  onSchliessen,
}: {
  buchung: Buchungswahl;
  /** Von diesem Budget aus geöffnet: sein Blatt liegt schon darunter und geht nicht noch einmal auf. */
  ausBudget?: string;
  /** Ebenso von diesem Vertrag aus. */
  ausVertrag?: string;
  onSchliessen: () => void;
}) {
  const { t } = useTranslation();
  const name = useBuchungsname();
  const [gewaehlt, setGewaehlt] = useState(buchung);
  // `null` heisst „gibt es nicht mehr" und ist eine Antwort, kein Fehler.
  const { stand, nochmal } = useFrisch(async () => ({ blatt: await buchungsblatt(gewaehlt.id, heute()) }), gewaehlt.id, HAENGT_AN_ALLEM);
  const b = stand.wert?.blatt;
  const fest = !!b && (!!b.umbuchung || !!b.aufgeteilt || !!b.vertrag);
  const fragt = !!b?.ansehen && !fest;

  const [alle, setAlle] = useState(false);
  const [offen, setOffen] = useState<"aendern" | "doppelt" | null>(null);
  const [versuch, setVersuch] = useState(0);
  const braucht = fragt || alle;
  const kategorien = useNachladen(braucht ? kategorienliste : null, [braucht, versuch]);
  const zuordnung = useSchreiben();

  // Nach dem Schreiben stehen die Knöpfe noch da, bis das Blatt neu geholt ist. So lange gilt
  // kein weiterer Tipp: der zweite eines Doppeltipps schriebe sonst noch einmal.
  const [geschrieben, setGeschrieben] = useState<Buchungsblatt | null>(null);
  const gesperrt = zuordnung.laeuft || (!!b && geschrieben === b);

  const zuordnen = async (kategorieId: string | null) => {
    if (!b || gesperrt) return;
    if (await zuordnung.schreiben(() => kategorieSetzen([b.id], kategorieId))) {
      setGeschrieben(b);
      setAlle(false);
    }
  };

  return (
    <Blatt
      titel={name(b?.name ?? gewaehlt.name)}
      stelle={gewaehlt.id}
      onSchliessen={onSchliessen}
      onBearbeiten={b ? () => setOffen("aendern") : undefined}
    >
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ blatt }) =>
          blatt ? (
            <>
              <Inhalt b={blatt} ausBudget={ausBudget} ausVertrag={ausVertrag} onKategorie={fest || fragt ? undefined : () => setAlle(true)} />
              {blatt.doppelt && <Hinweis onKlick={() => setOffen("doppelt")}>{t("neu.buchung.doppelt")}</Hinweis>}
              {!alle && <Klage fehler={zuordnung.fehler} />}
              {/* Erst wenn alle da sind: ein Knopf, der nachträglich dazwischenrutscht, schiebt den unter dem Finger weg. */}
              {fragt && kategorien.laedt && <Laedt />}
              {fragt && !kategorien.laedt && (
                <Block titel={t("neu.buchung.wofuer")}>
                  <Wahlknoepfe
                    name={t("neu.buchung.wofuer")}
                    wert=""
                    gesperrt={gesperrt}
                    onWahl={(w: string) => (w === MEHR ? setAlle(true) : void zuordnen(w))}
                    optionen={[
                      ...naheliegende(blatt, kategorien.wert ?? [], blatt.geplanteKategorien ?? []).map((k) => ({ wert: k.id, text: k.id === blatt.kategorieId ? `✓ ${k.name}` : k.name })),
                      { wert: MEHR, text: t("neu.buchung.andere") },
                    ]}
                  />
                </Block>
              )}
              {fest && blatt.ansehen && (
                <Knopf gesperrt={zuordnung.laeuft} onKlick={() => void zuordnung.schreiben(() => buchungenAbhaken([blatt.id]))}>
                  ✓ {t("neu.buchung.abhaken")}
                </Knopf>
              )}
              {blatt.weitere.length > 0 && (
                <Block titel={t("neu.buchung.weitere")}>
                  <Liste>
                    {blatt.weitere.map((w) => (
                      <Buchungszeile key={w.id} zeile={w} mitJahr onKlick={() => setGewaehlt({ id: w.id, name: w.name })} />
                    ))}
                  </Liste>
                </Block>
              )}
              {/* Je Buchung ein eigener: eine andere im selben Blatt beginnt zugeklappt. */}
              <Aufklapper key={blatt.id} text={t("neu.buchung.mehr")}>
                <BuchungMehr id={blatt.id} name={blatt.name} onWechseln={setGewaehlt} onEntfernt={onSchliessen} />
              </Aufklapper>
            </>
          ) : (
            <p>{t("neu.buchung.weg")}</p>
          )
        }
      </Geladenes>
      {alle && b && (
        <Kategorienblatt
          kategorien={kategorien}
          onNochmal={() => setVersuch(versuch + 1)}
          gewaehlt={b.kategorieId}
          betrag={b.betrag}
          schreiben={zuordnung}
          onWahl={(k) => void zuordnen(k)}
          onSchliessen={() => setAlle(false)}
        />
      )}
      {offen === "aendern" && b && <BuchungAendern id={b.id} onSchliessen={() => setOffen(null)} />}
      {offen === "doppelt" && b && <DoppelteBlatt ids={[b.id]} onSchliessen={() => setOffen(null)} onEntfernt={(id) => id === b.id && onSchliessen()} />}
    </Blatt>
  );
}

function Inhalt({ b, ausBudget, ausVertrag, onKategorie }: { b: Buchungsblatt; ausBudget?: string; ausVertrag?: string; /** Fehlt, wo eine Kategorie schadet oder gerade danach gefragt wird. */ onKategorie?: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const wort = useKategoriewort();
  const { BudgetBlatt, VertragBlatt } = useRahmen();
  const [budget, setBudget] = useState<Buchungsblatt["budgets"][number] | null>(null);
  const [vertrag, setVertrag] = useState<Buchungsblatt["vertrag"] | null>(null);
  return (
    <>
      <GrosseZahl wert={<Betrag cent={b.betrag} vorzeichen />} unter={`${datum.mitJahr(b.datum)}, ${b.kontoName}`} />
      <Liste>
        {b.gegenkonto ? (
          <Zeile name={t(b.betrag < 0 ? "neu.buchung.nach" : "neu.buchung.von")} wert={b.gegenkonto.name} />
        ) : b.teile ? (
          <Zeile
            name={t("neu.buchung.aufgeteiltIn")}
            posten={b.teile.map((x, i) => ({ id: String(i), name: x.kategorie ?? t("neu.buchung.ohneKategorie"), zusatz: x.notiz && <span className="n-leise">{x.notiz}</span>, wert: <Betrag cent={x.betrag} /> }))}
          />
        ) : (
          <Zeile name={t("neu.buchung.kategorie")} wert={wort(b)} {...(onKategorie ? { onKlick: onKategorie } : {})} />
        )}
        {b.budgets.map((x) => (
          <Zeile
            key={x.id}
            name={t("neu.buchung.budget")}
            klein={x.name}
            wert={<Betrag cent={x.offen} />}
            wertKlein={t(x.art === "uebertrag" ? "neu.buchung.angespart" : "neu.buchung.nochOffen")}
            {...(BudgetBlatt && x.id !== ausBudget ? { onKlick: () => setBudget(x) } : {})}
          />
        ))}
        {b.vertrag && <Zeile name={t("neu.buchung.vertrag")} wert={b.vertrag.name} {...(VertragBlatt && b.vertrag.id !== ausVertrag ? { onKlick: () => setVertrag(b.vertrag) } : {})} />}
      </Liste>
      {budget && BudgetBlatt && <BudgetBlatt budget={budget} onSchliessen={() => setBudget(null)} />}
      {vertrag && VertragBlatt && <VertragBlatt vertrag={vertrag} onSchliessen={() => setVertrag(null)} />}
    </>
  );
}
