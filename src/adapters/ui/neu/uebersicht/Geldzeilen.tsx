// Was zuletzt gebucht wurde und was noch kommt, als Zeilen der Übersicht.
//
// Geplantes steht in einer Liste mit gestricheltem Rand und ohne Fläche, wie überall in der App;
// was daran besonders ist (überfällig, vorgemerkt, schon gebucht), steht als Wort dabei.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { betrifft, KOMMT_SEITE_HOECHSTENS, type Geldzeile, type Kommtmonat, type KommtNochSeite, type Kommtzeile, type Uebersichtsstand } from "../../../../application";
import { kommtNoch } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { Blatt } from "../bausteine/Blatt";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { HAENGT_AN_ALLEM, inSeiten } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Fehlgeschlagen, Laedt } from "../bausteine/Zustaende";

export function Zuletztliste({ zeilen, onWahl }: { zeilen: readonly Geldzeile[]; onWahl: (b: Buchungswahl) => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const dieses = heute().slice(0, 4);
  return (
    <Liste dicht leer={t("neu.uebersicht.nichtsGebucht")}>
      {zeilen.map((z) => (
        // Auf einem lange ruhenden Bestand folgt das Jahr nicht aus der Liste.
        <Bewegung key={z.id} z={z} wann={z.datum.startsWith(dieses) ? datum.ohneJahr(z.datum) : datum.mitJahr(z.datum)} onKlick={() => onWahl(z)} />
      ))}
    </Liste>
  );
}

function Bewegung({ z, wann, onKlick }: { z: Geldzeile; wann: React.ReactNode; onKlick?: () => void }) {
  const { t } = useTranslation();
  const name = useBuchungsname();
  return (
    <Zeile
      // Einzeilig: der Name dient dem Wiedererkennen, ganz steht er im Blatt der Buchung.
      name={<span className="n-einzeilig">{name(z.name)}</span>}
      klein={
        <>
          {wann} {z.nach === undefined ? z.kontoName : t("neu.uebersicht.vonNach", { von: z.kontoName, nach: z.nach })}
        </>
      }
      // Eine Umbuchung trägt kein Vorzeichen: es geht nichts weg und kommt nichts dazu.
      wert={<Betrag cent={z.betrag} vorzeichen={z.nach === undefined} />}
      {...(onKlick ? { onKlick } : {})}
    />
  );
}

function Kommend({ z, onWahl }: { z: Kommtzeile; onWahl: (b: Buchungswahl) => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const { buchungId } = z;
  return (
    <Bewegung
      z={z}
      wann={
        z.ueberfaelligSeit ? (
          <span className="n-falsch">{t("neu.uebersicht.ueberfaellig", { datum: datum.mitJahr(z.ueberfaelligSeit) })},</span>
        ) : (
          <>
            {datum.ohneJahr(z.datum)}
            {z.vorgemerkt && ` ${t("neu.uebersicht.vorgemerkt")},`}
            {buchungId && ` ${t("neu.uebersicht.schonGebucht")},`}
          </>
        )
      }
      // Hinter einem geplanten Posten steht noch keine Buchung, die man ansehen könnte.
      onKlick={buchungId ? () => onWahl({ id: buchungId, name: z.name }) : undefined}
    />
  );
}

/** „Abgänge −240,00 €", darunter die Eingänge. */
function useSummen() {
  const { t } = useTranslation();
  return (m: Kommtmonat) => ({
    name: (
      <span>
        {t("neu.uebersicht.abgaenge")} <Betrag cent={m.abgaenge} />
      </span>
    ),
    klein: (
      <>
        {t("neu.uebersicht.eingaenge")} <Betrag cent={m.eingaenge} vorzeichen />
        {m.umbuchungen > 0 && `, ${t("neu.uebersicht.ohneUmbuchungen")}`}
      </>
    ),
  });
}

/** Die nächsten Zeilen bis zum Monatsende, darunter die Summe über alle und der Weg zur ganzen Liste. */
export function KommtBlock({ kommt, onWahl }: { kommt: Uebersichtsstand["kommt"]; onWahl: (b: Buchungswahl) => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const summen = useSummen();
  const [alle, setAlle] = useState(false);
  const bis = datum.ohneJahr(kommt.bis);
  return (
    <Block titel={t("neu.uebersicht.kommt", { datum: bis })}>
      <Liste dicht geplant>
        {kommt.anzahl === 0 && <Zeile name={t("neu.uebersicht.kommtNichts", { datum: bis })} />}
        {kommt.zeilen.map((z) => (
          <Kommend key={z.id} z={z} onWahl={onWahl} />
        ))}
        {kommt.anzahl > 0 ? (
          <Zeile {...summen(kommt)} weiter={t("neu.uebersicht.alleAnsehen")} onKlick={() => setAlle(true)} />
        ) : (
          kommt.danach > 0 && <Zeile name={t("neu.uebersicht.danach")} weiter={t("neu.uebersicht.alleAnsehen")} onKlick={() => setAlle(true)} />
        )}
      </Liste>
      {alle && <AlleBlatt onSchliessen={() => setAlle(false)} />}
    </Block>
  );
}

/** Alles, was bis zum Ende des nächsten Monats noch kommt. */
function AlleBlatt({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const monat = useMonat();
  const summen = useSummen();
  const [offen, setOffen] = useState<Buchungswahl | null>(null);
  const liste = useSeitenweise<Kommtzeile, KommtNochSeite>((seite) => inSeiten((s) => kommtNoch(s, heute()), seite, KOMMT_SEITE_HOECHSTENS), {
    schluessel: "kommt",
    filter: [],
    anzahl: KOMMT_SEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });
  const s = liste.stand;
  return (
    <Blatt titel={t("neu.uebersicht.kommtTitel")} onSchliessen={onSchliessen}>
      <p className="n-leise">{t("neu.uebersicht.kommtText")}</p>
      {s ? (
        <>
          {s.monate.map((m, i) => {
            const zeilen = i === 0 ? s.zeilen.slice(0, m.anzahl) : s.zeilen.slice(s.monate[0].anzahl);
            // Der nächste Monat beginnt erst, wenn seine erste Zeile geladen ist.
            if (i > 0 && zeilen.length === 0 && s.zeilen.length < s.treffer) return null;
            const titel = i === 0 ? t("neu.uebersicht.bis", { datum: datum.ohneJahr(m.bis) }) : monat.mitJahr(m.bis.slice(0, 7));
            return (
              <Block key={m.bis} titel={titel}>
                <Liste dicht geplant leer={t("neu.uebersicht.monatNichts")}>
                  {m.anzahl > 0 && <Zeile {...summen(m)} />}
                  {zeilen.map((z) => (
                    <Kommend key={z.id} z={z} onWahl={setOffen} />
                  ))}
                </Liste>
              </Block>
            );
          })}
          <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
        </>
      ) : liste.laedt ? (
        <Laedt />
      ) : (
        <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />
      )}
      {offen && <BuchungBlatt buchung={offen} onSchliessen={() => setOffen(null)} />}
    </Blatt>
  );
}
