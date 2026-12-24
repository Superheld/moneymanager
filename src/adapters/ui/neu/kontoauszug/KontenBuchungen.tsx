// Konten, Buchungen: ein Konto, ein Monat, neueste zuerst. Suche und Filter laufen über den
// ganzen Monat am Ort der Daten; der Stand am Anfang und am Ende gehört dem Monat und nicht
// dem Filter. Wer sucht, sucht in allen Monaten: dann steht jedes Jahr dabei und kein Stand mehr
// da, und wer das Feld leert, ist wieder in seinem Monat. Ganz unten, zugeklappt, wie es in den nächsten Wochen weitergeht.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { betrifft, MONATSSEITE_HOECHSTENS, type Kontoausblick, type Kontofunde, type Kontomonat, type Kurzzeile, type Monatsfilter } from "../../../../application";
import { kontomonat, kontostand, kontosuche, kontowochen } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useDatum, useEinstellungen } from "../../bausteine/einstellungenKontext";
import { useNachladen } from "../../bausteine/useNachladen";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { Aufklapper, Blaettern, Wahlknoepfe } from "../bausteine/Bedienung";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { Buchungszeile } from "../bausteine/Buchungszeile";
import { useForm, zweispaltig } from "../bausteine/form";
import { Textfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD, inSeiten, useFrisch } from "../bausteine/frisch";
import { BalkenZeile, Block, Liste } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag } from "../bausteine/Zahlen";
import { heute, monatVersetzt, useMonat } from "../bausteine/zeit";
import { Fehlgeschlagen, Geladenes, Laedt, Leer } from "../bausteine/Zustaende";
import { useKontoDazu } from "../fints/KontoDazu";
import { Kontowahl, useKontenliste } from "./Kontowahl";

const ARTEN = ["alle", "ausgaben", "einnahmen", "umbuchung"] as const satisfies readonly Monatsfilter["art"][];

/** So lange nach dem letzten Buchstaben wird gesucht: jede Frage geht über die Leitung. */
const SUCHPAUSE_MS = 300;

export function KontenBuchungen() {
  const { t } = useTranslation();
  const { angabe } = useRahmen();
  const nebeneinander = zweispaltig(useForm());
  const { konten, merken } = useKontenliste();
  const dazu = useKontoDazu();
  const [versuch, setVersuch] = useState(0);
  // Nur wenn der Stand die Liste nicht schon gebracht hat (`Kontowahl.tsx`).
  const eigene = useNachladen(konten ? null : () => kontostand(angabe ?? null, heute()), [konten === null, versuch]);
  useEffect(() => {
    if (eigene.wert) merken(eigene.wert.konten);
  }, [eigene.wert]);
  if (!konten) return eigene.laedt || eigene.wert ? <Laedt /> : <Fehlgeschlagen onNochmal={() => setVersuch(versuch + 1)} />;
  const konto = konten.find((k) => k.id === angabe) ?? konten[0];
  if (!konto) {
    // In zwei Spalten steht der Knopf schon links.
    if (nebeneinander) return <Leer titel={t("neu.konten.keineBuchungen")} />;
    return (
      <>
        {dazu.leer}
        {dazu.blatt}
      </>
    );
  }
  return (
    <>
      {/* In zwei Spalten wählt man links; hier steht dann, wessen Buchungen es sind. */}
      {nebeneinander ? <Block titel={t("neu.konten.buchungenAuf", { konto: konto.name })} /> : <Kontowahl konten={konten} wert={konto.id} immerListe />}
      <Monat kontoId={konto.id} />
      <Aufklapper text={t("neu.konten.wochen")}>
        <Wochen kontoId={konto.id} />
      </Aufklapper>
    </>
  );
}

function Monat({ kontoId }: { kontoId: string }) {
  const { t } = useTranslation();
  const { waehrung, locale } = useEinstellungen();
  const monatsname = useMonat();
  const dieser = heute().slice(0, 7);
  const [monat, setMonat] = useState(dieser);
  const [art, setArt] = useState<Monatsfilter["art"]>("alle");
  const [eingabe, setEingabe] = useState("");
  const [suche, setSuche] = useState("");
  useEffect(() => {
    const uhr = setTimeout(() => setSuche(eingabe.trim()), SUCHPAUSE_MS);
    return () => clearTimeout(uhr);
  }, [eingabe]);

  const sucht = suche !== "";
  // Auch beim Suchen, damit der Monat gleich wieder dasteht, wenn das Feld leer ist.
  const schluessel = `${kontoId} ${monat}`;
  const holen = (seite: { ab: number; anzahl: number }) => kontomonat(kontoId, monat, { suche: "", art, waehrung, locale }, seite, heute());
  const liste = useSeitenweise<Kurzzeile, Kontomonat>((seite) => inSeiten(holen, seite, MONATSSEITE_HOECHSTENS), {
    schluessel,
    filter: [art],
    anzahl: MONATSSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, { buchungen: { konten: [kontoId], ab: "zeile" }, bereiche: ["konten", "kategorien"] })) void liste.neuLaden();
  });

  const [offen, setOffen] = useState<Buchungswahl | null>(null);
  // Im Bild direkt nach einem Wechsel steht hier noch die Antwort zum vorigen Konto.
  const s = liste.stand && `${liste.stand.kontoId} ${liste.stand.monat}` === schluessel ? liste.stand : null;
  return (
    <>
      <Blaettern
        // Beim Suchen bleibt die Zeile stehen: verschwände sie, spränge das Feld unter dem Finger weg.
        text={sucht ? t("neu.konten.alleMonate") : monatsname.mitJahr(monat)}
        // Solange der Monat lädt, bleibt der Weg weiter zurück offen: wer drei Monate zurück will, wartet nicht dreimal.
        onZurueck={!sucht && (!s || s.davor) ? () => setMonat(monatVersetzt(monat, -1)) : undefined}
        onWeiter={!sucht && (s ? s.danach : monat < dieser) ? () => setMonat(monatVersetzt(monat, 1)) : undefined}
      />
      {!sucht && s && (
        <p className="n-leise n-mitte">
          <Betrag cent={s.anfang} /> {t("neu.konten.amAnfang")}, <Betrag cent={s.ende} /> {t(s.laufend ? "neu.konten.heute" : "neu.konten.amEnde")}
        </p>
      )}
      <Aufklapper text={art !== "alle" || sucht ? t("neu.konten.gefiltert", { was: [art !== "alle" && t(`neu.konten.art.${art}`), suche && `„${suche}“`].filter(Boolean).join(", ") }) : t("neu.konten.filtern")}>
        <Textfeld name={t("neu.suchen")} wert={eingabe} onAendern={setEingabe} />
        <Wahlknoepfe name={t("neu.konten.filtername")} wert={art} onWahl={setArt} optionen={ARTEN.map((a) => ({ wert: a, text: t(`neu.konten.art.${a}`) }))} />
      </Aufklapper>
      {sucht ? (
        <Funde kontoId={kontoId} suche={suche} art={art} onOeffnen={setOffen} />
      ) : s ? (
        <>
          <Liste leer={t(art !== "alle" && s.gebucht > 0 ? "neu.konten.nichtsGefunden" : "neu.konten.keineBuchungen")}>
            {s.zeilen.map((z) => (
              <Buchungszeile key={z.id} zeile={z} onKlick={() => setOffen({ id: z.id, name: z.name })} />
            ))}
          </Liste>
          <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
        </>
      ) : liste.laedt || liste.stand ? (
        <Laedt />
      ) : (
        <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />
      )}
      {offen && <BuchungBlatt buchung={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

/** Was in allen Monaten zur Suche passt. */
function Funde({ kontoId, suche, art, onOeffnen }: { kontoId: string; suche: string; art: Monatsfilter["art"]; onOeffnen: (b: Buchungswahl) => void }) {
  const { t } = useTranslation();
  const { waehrung, locale } = useEinstellungen();
  const liste = useSeitenweise<Kurzzeile, Kontofunde>((seite) => inSeiten((x) => kontosuche(kontoId, { suche, art, waehrung, locale }, x), seite, MONATSSEITE_HOECHSTENS), {
    schluessel: kontoId,
    filter: [art, suche],
    anzahl: MONATSSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, { buchungen: { konten: [kontoId], ab: "zeile" }, bereiche: ["konten", "kategorien"] })) void liste.neuLaden();
  });
  const s = liste.stand?.kontoId === kontoId ? liste.stand : null;
  if (!s) return liste.laedt || liste.stand ? <Laedt /> : <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />;
  return (
    <>
      {s.treffer > 0 && <p className="n-leise n-mitte">{t("neu.konten.gefunden", { count: s.treffer })}</p>}
      <Liste leer={t("neu.konten.nirgendsGefunden")}>
        {s.zeilen.map((z) => (
          <Buchungszeile key={z.id} zeile={z} mitJahr onKlick={() => onOeffnen({ id: z.id, name: z.name })} />
        ))}
      </Liste>
      <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
    </>
  );
}

/** Erst gezeichnet, wenn jemand aufklappt; vorher wird nichts geholt. */
function Wochen({ kontoId }: { kontoId: string }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(async () => ({ ausblick: await kontowochen(kontoId, heute()) }), kontoId, HAENGT_AM_GELD);
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {({ ausblick }) => (ausblick ? <Ausblick a={ausblick} /> : <p className="n-leise">{t("neu.konten.keineWochen")}</p>)}
    </Geladenes>
  );
}

function Ausblick({ a }: { a: Kontoausblick }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const hoechster = Math.max(1, ...a.wochen.map((w) => w.stand.erwartet));
  return (
    <>
      <p className="n-leise">{t("neu.konten.wochenText")}</p>
      <Liste>
        {a.wochen.map((w) => {
          const { tiefstand, tiefstandAm } = w.erwartet;
          return (
            <BalkenZeile
              key={w.von}
              name={t("neu.konten.vonBis", { von: datum.ohneJahr(w.von), bis: datum.ohneJahr(w.bis) })}
              wert={<Betrag cent={w.stand.erwartet} />}
              anteil={w.stand.erwartet / hoechster}
              ueber={w.stand.erwartet < 0}
              klein={
                <>
                  {tiefstand < 0 && (
                    <span className="n-falsch n-eigene-zeile">
                      {t("neu.konten.imMinus", { datum: datum.ohneJahr(tiefstandAm) })} <Betrag cent={tiefstand} />
                    </span>
                  )}
                  {w.posten.map((p, i) => (
                    <span className="n-eigene-zeile" key={i}>
                      {p.bezeichnung} <Betrag cent={p.betrag} vorzeichen />
                    </span>
                  ))}
                </>
              }
            />
          );
        })}
      </Liste>
    </>
  );
}
