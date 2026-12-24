// Was mehrere Seiten des Vermögens gleich zeigen.

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { VERMOEGENSSPANNEN, type Abhaengigkeit, type Eintragsart, type Papier, type Vermoegensspanne } from "../../../../application";
import { useEinstellungen, useGeld, useProzent } from "../../bausteine/einstellungenKontext";
import { Wahlknoepfe } from "../bausteine/Bedienung";
import { Wahlfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag } from "../bausteine/Zahlen";
import { useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";

/** Konten und Depots wie überall, dazu, was jemand von Hand einträgt, und das Ziel der Vorsorge. */
export const HAENGT_AN: Abhaengigkeit = { ...HAENGT_AM_GELD, bereiche: [...(HAENGT_AM_GELD.bereiche ?? []), "vermoegen"] };

/** Welcher Eintrag; der Name steht schon da, bevor er geladen ist. */
export interface EintragAngabe {
  readonly art: Eintragsart;
  readonly id: string;
  readonly name: string;
}

/** Eine Antwort, in der `null` „gibt es nicht" heisst und nicht „hat nicht geklappt". */
export const alsAntwort = async <T,>(frage: Promise<T | null>): Promise<{ readonly da: T | null }> => ({ da: await frage });

/**
 * Wählen, wie weit zurück; je Monats- oder Jahresende eine Säule, die letzte ist heute. Antippen
 * wählt eine, und darunter steht, was zu ihr zu sagen ist.
 */
export function Spannenverlauf<S extends { readonly id: string }>({
  titel,
  laden,
  sache,
  cent,
  children,
}: {
  titel: string;
  /** Der älteste zuerst; die Kennung ist ein Monat oder ein Jahr. */
  laden: (spanne: Vermoegensspanne) => Promise<readonly S[]>;
  /** Wessen Verlauf. */
  sache: string;
  cent: (stufe: S) => number;
  children: (stufe: S, name: string) => ReactNode;
}) {
  const { t } = useTranslation();
  const [spanne, setSpanne] = useState<Vermoegensspanne>("6");
  const { stand, nochmal } = useFrisch(() => laden(spanne), `${sache} ${spanne}`, HAENGT_AN);
  return (
    <>
      <Wahlknoepfe name={t("neu.vermoegen.zeitraum")} wert={spanne} onWahl={setSpanne} optionen={VERMOEGENSSPANNEN.map((s) => ({ wert: s, text: t(`neu.vermoegen.spanne.${s}`) }))} />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(stufen) => (
          <Stufen key={spanne} titel={titel} stufen={stufen} cent={cent}>
            {children}
          </Stufen>
        )}
      </Geladenes>
    </>
  );
}

function Stufen<S extends { readonly id: string }>({ titel, stufen, cent, children }: { titel: string; stufen: readonly S[]; cent: (stufe: S) => number; children: (stufe: S, name: string) => ReactNode }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const letzte = stufen[stufen.length - 1];
  if (!letzte) return null;
  const jetzt = stufen.find((s) => s.id === gewaehlt) ?? letzte;
  const jahr = (id: string) => id.length === 4;
  const name = (id: string) => (id === letzte.id ? t("neu.vermoegen.heute") : jahr(id) ? t("neu.vermoegen.endeJahr", { jahr: id }) : t("neu.vermoegen.endeMonat", { monat: monat.mitJahr(id) }));
  const kurz = (id: string) => (jahr(id) ? id : stufen.length > 6 ? monat.kurz(id).slice(0, 1) : monat.kurz(id));
  return (
    <>
      <Block titel={titel}>
        <Saeulen name={titel} gewaehlt={jetzt.id} onWahl={setGewaehlt} saeulen={stufen.map((s) => ({ id: s.id, kurz: kurz(s.id), name: name(s.id), cent: cent(s) }))} />
      </Block>
      {children(jetzt, name(jetzt.id))}
    </>
  );
}

export function Papierliste({ papiere, genau = false }: { papiere: readonly Papier[]; /** Mit ISIN, Kurs und dem Ergebnis in Prozent. */ genau?: boolean }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const prozent = useProzent();
  const { locale } = useEinstellungen();
  const stueck = (p: Papier) => p.stueck !== undefined && t("neu.vermoegen.stueck", { anzahl: p.stueck.toLocaleString(locale, { maximumFractionDigits: 4 }) });
  // Ohne Währung: eine Anleihe notiert in Prozent, und die Bank sagt nicht, was sie meint.
  const kurs = (p: Papier) => p.kurs !== undefined && t("neu.vermoegen.kurs", { kurs: p.kurs.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 4 }) });
  const seitKauf = ({ seitKauf: cent, seitKaufAnteil: anteil }: Papier) => {
    if (cent === undefined) return undefined;
    const betrag = geld.formatMitSymbol(cent, { mitVorzeichen: true });
    if (!genau || anteil === undefined) return t("neu.vermoegen.seitKauf", { betrag });
    // Dasselbe Minus wie im Betrag davor.
    return t("neu.vermoegen.seitKaufMitAnteil", { betrag, anteil: `${anteil < 0 ? "−" : "+"}${prozent(Math.abs(anteil), 1)}` });
  };
  return (
    <Liste leer={t("neu.vermoegen.keinePapiere")}>
      {papiere.map((p) => (
        <Zeile
          key={p.id}
          name={p.name}
          klein={genau ? [stueck(p), kurs(p), p.isin].filter(Boolean).join(", ") : stueck(p)}
          wert={p.wert === undefined ? t("neu.vermoegen.keinWert") : <Betrag cent={p.wert} />}
          wertKlein={seitKauf(p)}
        />
      ))}
    </Liste>
  );
}

/** Ja oder nein: zählt es zur Vorsorge? */
export function Vorsorgefeld({ wert, onAendern }: { wert: boolean; onAendern: (zaehlt: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <Wahlfeld
      name={t("neu.vermoegen.vorsorge")}
      wert={wert ? "ja" : "nein"}
      onAendern={(w) => onAendern(w === "ja")}
      optionen={(["ja", "nein"] as const).map((w) => ({ wert: w, text: t(`neu.vermoegen.${w}`) }))}
    />
  );
}
