// Ein Budget ändern: gefragt wird der Betrag, er gilt ab dem laufenden Monat, und die Monate
// davor behalten ihren. Alles andere steht hinter „Ändern", auch das Entfernen.
//
// **Die Art lässt sich nicht wechseln.** Ein monatliches Budget kostet in jedem Monat, was
// ausgegeben wurde, eines mit Übertrag seinen Betrag: ein Wechsel rechnete die Vergangenheit um,
// und eine Regel, die das verhindert, gibt es nicht (`core/budgets/CLAUDE.md`).

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Budgetbetrag, Budgetblatt } from "../../../../application";
import { budgetAendern, budgetBetragLoeschen, budgetLoeschen } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Formular, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Betrag } from "../bausteine/Zahlen";
import { heute, monatVersetzt, useMonat } from "../bausteine/zeit";

/** So weit zurück und so weit voraus lässt sich ein Monat wählen. */
const ZURUECK = 12;
const VORAUS = 3;

/** Das Feld „gilt ab": ein Monat, der jüngste zuerst; nie vor `nichtVor`. */
export function Monatsfeld({ wert, nichtVor, onAendern }: { wert: string; nichtVor?: string; onAendern: (monat: string) => void }) {
  const { t } = useTranslation();
  const monat = useMonat();
  let m = heute().slice(0, 7);
  for (let i = 0; i < VORAUS; i++) m = monatVersetzt(m, 1);
  const monate: string[] = [];
  for (let i = 0; i <= ZURUECK + VORAUS; i++, m = monatVersetzt(m, -1)) if (!nichtVor || m >= nichtVor) monate.push(m);
  if (!monate.includes(wert)) monate.push(wert);
  return <Wahlfeld name={t("neu.budgets.giltAb")} wert={wert} onAendern={onAendern} optionen={monate.map((x) => ({ wert: x, text: monat.mitJahr(x) }))} />;
}

/** Steht für „auf keinem Konto"; die Auswahl kennt nur Text. */
const KEINS = "";

export function BudgetAendern({ b, onSchliessen, onEntfernt }: { b: Budgetblatt; onSchliessen: () => void; onEntfernt: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const { werte, aendern } = useAnnahmen({ cent: b.betrag as number | null, abMonat: b.aenderbarAb, kontoId: b.kontoId ?? KEINS });
  const [falsch, setFalsch] = useState<Budgetbetrag | null>(null);
  const [entfernen, setEntfernen] = useState(false);
  const sammelt = b.art === "uebertrag";
  const konto = b.konten.find((k) => k.id === werte.kontoId)?.name;
  // Wer einen früheren Monat wählt, ändert nur bis zum nächsten Eintrag der Reihe.
  const danach = b.betraege.find((v) => v.abMonat > werte.abMonat);

  const speichern = async () => {
    if (!werte.cent) return t("neu.keinBetrag");
    const betrag = werte.cent !== b.betrag || werte.abMonat !== b.aenderbarAb ? { cent: werte.cent, abMonat: werte.abMonat } : undefined;
    const kontoId = werte.kontoId !== (b.kontoId ?? KEINS) ? werte.kontoId || null : undefined;
    if (betrag || kontoId !== undefined) await budgetAendern(b.id, { ...(betrag ? { betrag } : {}), ...(kontoId !== undefined ? { kontoId } : {}) });
    onSchliessen();
  };

  return (
    <Blatt titel={t("neu.budgets.aendern", { name: b.name })} onSchliessen={onSchliessen}>
      <Formular
        satz={[t(`neu.budgets.art.${b.art}`), konto && t("neu.budgets.vomKonto", { konto }), t("neu.budgets.abMonat", { monat: monat.mitJahr(werte.abMonat) })].filter(Boolean).join(", ")}
        onSpeichern={speichern}
        annahmen={
          <>
            <Wahlfeld
              name={t("neu.budgets.konto")}
              wert={werte.kontoId}
              onAendern={(w) => aendern("kontoId", w)}
              optionen={[...b.konten.map((k) => ({ wert: k.id, text: k.name })), ...(sammelt || !b.kontoId ? [{ wert: KEINS, text: t("neu.budgets.keinKonto") }] : [])]}
            />
            <Monatsfeld wert={werte.abMonat} nichtVor={sammelt ? b.beginn : undefined} onAendern={(w) => aendern("abMonat", w)} />
            {danach && <p className="n-leise">{t("neu.budgets.dannWieder", { monat: monat.mitJahr(danach.abMonat), betrag: geld.formatMitSymbol(danach.betrag) })}</p>}
            <p className="n-leise">{t(`neu.budgets.artFest.${b.art}`)}</p>
            {b.betraege.length > 1 && (
              <Block titel={t("neu.budgets.betraege")}>
                <Liste>
                  {[...b.betraege].reverse().map((v) => (
                    <Zeile
                      key={v.abMonat}
                      name={t("neu.budgets.abMonat", { monat: monat.mitJahr(v.abMonat) })}
                      wert={<Betrag cent={v.betrag} />}
                      weiter={t("neu.entfernen")}
                      onKlick={() => setFalsch(v)}
                    />
                  ))}
                </Liste>
              </Block>
            )}
            <Knopf zweit onKlick={() => setEntfernen(true)}>
              {t("neu.budgets.entfernen")}
            </Knopf>
          </>
        }
      >
        <Betragsfeld name={t(sammelt ? "neu.budgets.jeMonatDazu" : "neu.budgets.jeMonat")} cent={werte.cent} onAendern={(c) => aendern("cent", c)} pflicht />
      </Formular>
      {falsch && (
        <Rueckfrage titel={t("neu.budgets.betragEntfernen")} knopf={t("neu.entfernen")} onTun={() => budgetBetragLoeschen(b.id, falsch.abMonat)} onFertig={() => setFalsch(null)} onSchliessen={() => setFalsch(null)}>
          <BetragFolge betraege={b.betraege} weg={falsch} />
        </Rueckfrage>
      )}
      {entfernen && (
        <Rueckfrage titel={t("neu.budgets.wirklich", { name: b.name })} knopf={t("neu.budgets.entfernen")} onTun={() => budgetLoeschen(b.id)} onFertig={onEntfernt} onSchliessen={() => setEntfernen(false)}>
          <p>{t("neu.budgets.folge.betraege")}</p>
          {sammelt && b.offen > 0 && <p>{t("neu.budgets.folge.angespart", { betrag: geld.formatMitSymbol(b.offen) })}</p>}
          <p>{b.dach ? t("neu.budgets.folge.dach", { name: b.dach }) : t("neu.budgets.folge.buchungen")}</p>
        </Rueckfrage>
      )}
    </Blatt>
  );
}

/** Was gilt, wenn dieser Eintrag weg ist: der davor, oder bis zum nächsten gar nichts. */
function BetragFolge({ betraege, weg }: { betraege: readonly Budgetbetrag[]; weg: Budgetbetrag }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const i = betraege.findIndex((v) => v.abMonat === weg.abMonat);
  const davor = betraege[i - 1];
  const naechster = betraege[i + 1];
  return (
    <p>
      {davor
        ? t("neu.budgets.folge.davor", { monat: monat.mitJahr(weg.abMonat), statt: geld.formatMitSymbol(weg.betrag), betrag: geld.formatMitSymbol(davor.betrag) })
        : naechster && t("neu.budgets.folge.erster", { monat: monat.mitJahr(naechster.abMonat) })}
    </p>
  );
}

function Rueckfrage({ titel, knopf, children, onTun, onFertig, onSchliessen }: { titel: string; knopf: string; children: ReactNode; onTun: () => Promise<unknown>; onFertig: () => void; onSchliessen: () => void }) {
  const { laeuft, fehler, schreiben } = useSchreiben();
  return (
    <Blatt titel={titel} onSchliessen={onSchliessen}>
      {children}
      <Klage fehler={fehler} />
      <Knopf gesperrt={laeuft} onKlick={async () => void ((await schreiben(onTun)) && onFertig())}>
        {knopf}
      </Knopf>
    </Blatt>
  );
}
