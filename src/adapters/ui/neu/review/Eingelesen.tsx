// Was eine Datei brachte und noch nicht verbucht ist: je Zeile „stimmt so" (verbucht sie), eine
// andere Kategorie (setzt sie und verbucht), oder weglegen. Anders als eine Buchung von der Bank
// zählt hier noch nichts: eine Datei kann alt sein oder sich mit dem Abruf überschneiden.
//
// Für viele Zeilen auf einmal steht statt eines Kästchens je Zeile die Suche: was sie findet,
// bekommt zusammen eine Kategorie oder wird zusammen weggelegt, und der Knopf nennt die Zahl.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { betrifft, ENTWURFSSEITE_HOECHSTENS, type Entwurfsauswahl, type Entwurfsseite, type Entwurfszeile, type Inboxstatus } from "../../../../application";
import type { Umsatz } from "../../../../application/import";
import { entwuerfe, entwuerfeVerbuchen, entwuerfeWeglegen, entwuerfeZuordnen, entwurfZurueckholen, inboxRestVerwerfen, inboxVerbuchen, kategorienliste, weggelegte } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useNachladen } from "../../bausteine/useNachladen";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { useNachruecken } from "../bausteine/Abhakliste";
import { Aufklapper, Sachwahl, Wahlknoepfe } from "../bausteine/Bedienung";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { Textfeld } from "../bausteine/Formular";
import { HAENGT_AN_ALLEM, inSeiten } from "../bausteine/frisch";
import { Kategorienblatt } from "../bausteine/Kategorienwahl";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag } from "../bausteine/Zahlen";
import { Fehlgeschlagen, Laedt } from "../bausteine/Zustaende";

const ALLE = "alle";
const STATUS = ["alle", "offen", "fertig"] as const satisfies readonly Inboxstatus[];
const SUCHPAUSE_MS = 300;

/** Wofür gerade eine Kategorie gewählt wird: eine Zeile, oder alles, was die Suche gefunden hat. */
interface Wahl {
  readonly auswahl: Entwurfsauswahl;
  readonly betrag: number;
  readonly gewaehlt?: string;
  readonly verbuchen: boolean;
}

export function Eingelesen() {
  const { t } = useTranslation();
  const [kontoId, setKontoId] = useState(ALLE);
  const [status, setStatus] = useState<Inboxstatus>("alle");
  const [eingabe, setEingabe] = useState("");
  const [suche, setSuche] = useState("");
  useEffect(() => {
    const uhr = setTimeout(() => setSuche(eingabe.trim()), SUCHPAUSE_MS);
    return () => clearTimeout(uhr);
  }, [eingabe]);
  const filter = { kontoId, status, suche };
  const filtert = kontoId !== ALLE || status !== "alle" || suche !== "";

  const liste = useSeitenweise<Entwurfszeile, Entwurfsseite>((seite) => inSeiten((s) => entwuerfe(filter, s), seite, ENTWURFSSEITE_HOECHSTENS), {
    schluessel: "entwuerfe",
    filter: [kontoId, status, suche],
    anzahl: ENTWURFSSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });

  const [wahl, setWahl] = useState<Wahl | null>(null);
  const [versuch, setVersuch] = useState(0);
  const kategorien = useNachladen(wahl ? kategorienliste : null, [wahl !== null, versuch]);
  const zuordnen = useSchreiben();
  const stapel = useSchreiben();
  const [fragt, setFragt] = useState<"rest" | "gefundene" | null>(null);

  const s = liste.stand;
  if (!s) return liste.laedt ? <Laedt /> : <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />;
  const gesamt = s.offen + s.fertig;
  if (gesamt === 0 && s.weggelegt === 0) return null;

  return (
    <>
      {gesamt > 0 && (
        <Block titel={t("neu.eingelesen.titel", { count: gesamt })}>
          <p className="n-leise">{t("neu.eingelesen.text")}</p>
          {s.fertig > 0 && (
            <Knopf amOrt gesperrt={stapel.laeuft} onKlick={() => void stapel.schreiben(inboxVerbuchen)}>
              ✓ {s.offen === 0 ? t("neu.eingelesen.alle", { count: s.fertig }) : t("neu.eingelesen.alleMit", { count: s.fertig })}
            </Knopf>
          )}
          <Klage fehler={stapel.fehler} />
          <Aufklapper text={filtert ? t("neu.eingelesen.gefunden", { count: s.treffer }) : t("neu.konten.filtern")}>
            <Textfeld name={t("neu.suchen")} wert={eingabe} onAendern={setEingabe} />
            <Wahlknoepfe name={t("neu.eingelesen.filtername")} wert={status} onWahl={setStatus} optionen={STATUS.map((x) => ({ wert: x, text: t(`neu.eingelesen.status.${x}`) }))} />
            {(s.konten.length > 1 || kontoId !== ALLE) && (
              <Sachwahl name={t("neu.konten.waehlen")} wert={kontoId} onWahl={setKontoId} immerListe optionen={[{ wert: ALLE, text: t("neu.eingelesen.alleKonten") }, ...s.konten.map((k) => ({ wert: k.id, text: k.name }))]} />
            )}
            {filtert && s.treffer > 0 && (
              <Knopfreihe>
                <Knopf zweit onKlick={() => setWahl({ auswahl: { filter }, betrag: s.zeilen[0]?.betrag ?? -1, verbuchen: false })}>
                  {t("neu.eingelesen.kategorieFuer", { count: s.treffer })}
                </Knopf>
                {s.weglegbar.treffer > 0 && (
                  <Knopf zweit onKlick={() => setFragt("gefundene")}>
                    {t("neu.eingelesen.weglegenViele", { count: s.weglegbar.treffer })}
                  </Knopf>
                )}
              </Knopfreihe>
            )}
            {!filtert && s.weglegbar.offen > 0 && (
              <Knopf zweit onKlick={() => setFragt("rest")}>
                {t("neu.eingelesen.restWeglegen", { count: s.weglegbar.offen })}
              </Knopf>
            )}
          </Aufklapper>
          <Zeilen zeilen={s.zeilen} onAndere={(z) => setWahl({ auswahl: { ids: [z.id] }, betrag: z.betrag, gewaehlt: z.kategorieId, verbuchen: true })} />
          <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
        </Block>
      )}
      {s.weggelegt > 0 && (
        <Aufklapper text={t("neu.eingelesen.weggelegt", { count: s.weggelegt })}>
          <Weggelegte />
        </Aufklapper>
      )}
      {wahl && (
        <Kategorienblatt
          kategorien={kategorien}
          onNochmal={() => setVersuch(versuch + 1)}
          gewaehlt={wahl.gewaehlt}
          betrag={wahl.betrag}
          schreiben={zuordnen}
          onWahl={async (k) => {
            // Ohne Kategorie wird nichts verbucht: die Zeile wartet dann weiter auf eine.
            if (await zuordnen.schreiben(() => entwuerfeZuordnen(wahl.auswahl, k, { verbuchen: wahl.verbuchen && k !== null }))) setWahl(null);
          }}
          onSchliessen={() => setWahl(null)}
        />
      )}
      {fragt && (
        <Rueckfrage
          titel={t("neu.eingelesen.weglegenTitel", { count: fragt === "rest" ? s.weglegbar.offen : s.weglegbar.treffer })}
          knopf={t("neu.eingelesen.weglegen")}
          onTun={() => (fragt === "rest" ? inboxRestVerwerfen(filter) : entwuerfeWeglegen({ filter }))}
          onFertig={() => setFragt(null)}
          onSchliessen={() => setFragt(null)}
        >
          <p>{t("neu.eingelesen.weglegenText")}</p>
        </Rueckfrage>
      )}
    </>
  );
}

function Zeilen({ zeilen, onAndere }: { zeilen: readonly Entwurfszeile[]; onAndere: (z: Entwurfszeile) => void }) {
  const { t } = useTranslation();
  const giltTipp = useNachruecken(zeilen.map((z) => z.id).join(" "));
  return (
    <Liste leer={t("neu.eingelesen.nichtsGefunden")}>
      {zeilen.map((z) => (
        <Entwurf key={z.id} z={z} giltTipp={giltTipp} onAndere={() => onAndere(z)} />
      ))}
    </Liste>
  );
}

function Entwurf({ z, giltTipp, onAndere }: { z: Entwurfszeile; giltTipp: () => boolean; onAndere: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const name = useBuchungsname();
  const { laeuft, fehler, schreiben } = useSchreiben();
  // Rückt die Liste nach, liegt unter dem Finger auf einmal eine andere Zeile (`useNachruecken`).
  const tun = (was: () => Promise<unknown>) => giltTipp() && void schreiben(was);
  const v = z.verdacht;
  return (
    <Zeile
      name={<b>{name(z.name)}</b>}
      klein={
        <>
          <span className="n-eigene-zeile">
            {datum.mitJahr(z.datum)}, {z.kontoName}
          </span>
          {z.zweck && <span className="n-eigene-zeile">{z.zweck}</span>}
          {z.vonDerBank && <span className="n-eigene-zeile">{t("neu.eingelesen.auchBank")}</span>}
          {v && (
            <span className="n-falsch n-eigene-zeile">
              {[t(v.sicher ? "neu.eingelesen.schonDa" : "neu.eingelesen.vielleichtDa", { datum: datum.mitJahr(v.datum) }), v.konto && t("neu.eingelesen.aufKonto", { konto: v.konto }), v.stand && t(`neu.eingelesen.stand.${v.stand}`)].filter(Boolean).join(", ")}
            </span>
          )}
        </>
      }
      wert={<Betrag cent={z.betrag} vorzeichen />}
      aktionen={
        <>
          <Knopfreihe>
            {z.fertig && (
              <Knopf amOrt gesperrt={laeuft} onKlick={() => tun(() => entwuerfeVerbuchen([z.id]))}>
                ✓ {z.umbuchung ? t("neu.buchung.umbuchung") : (z.kategorie ?? t("neu.buchung.ohneKategorie"))}
              </Knopf>
            )}
            {!z.umbuchung && (
              <Knopf zweit={z.fertig} onKlick={onAndere}>
                {t(z.fertig ? "neu.buchung.andere" : "neu.buchung.wofuer")}
              </Knopf>
            )}
            {!z.vonDerBank && (
              <Knopf zweit amOrt gesperrt={laeuft} onKlick={() => tun(() => entwuerfeWeglegen({ ids: [z.id] }))}>
                {t("neu.eingelesen.weglegen")}
              </Knopf>
            )}
          </Knopfreihe>
          <Klage fehler={fehler} />
        </>
      }
    />
  );
}

/** Der Rückweg, erst geholt, wenn jemand aufklappt. */
function Weggelegte() {
  const { t } = useTranslation();
  const liste = useSeitenweise<Umsatz, Awaited<ReturnType<typeof weggelegte>>>((seite) => weggelegte(seite), { schluessel: "weggelegt", filter: [], anzahl: ENTWURFSSEITE_HOECHSTENS, zeilenId: (u) => u.id });
  useAenderung((m) => {
    if (betrifft(m, { bereiche: ["import"] })) void liste.neuLaden();
  });
  const s = liste.stand;
  if (!s) return liste.laedt ? <Laedt /> : <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />;
  return (
    <>
      <p className="n-leise">{t("neu.eingelesen.weglegenText")}</p>
      <Liste>
        {s.zeilen.map((u) => (
          <Weggelegt key={u.id} u={u} />
        ))}
      </Liste>
      <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
    </>
  );
}

function Weggelegt({ u }: { u: Umsatz }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const name = useBuchungsname();
  const { laeuft, fehler, schreiben } = useSchreiben();
  return (
    <Zeile
      name={name(u.gegenpartei)}
      klein={datum.mitJahr(u.buchungstag)}
      wert={<Betrag cent={u.betrag} vorzeichen />}
      aktionen={
        <>
          <Knopfreihe>
            <Knopf zweit amOrt gesperrt={laeuft} onKlick={() => void schreiben(() => entwurfZurueckholen(u.id))}>
              {t("neu.eingelesen.zurueckholen")}
            </Knopf>
          </Knopfreihe>
          <Klage fehler={fehler} />
        </>
      }
    />
  );
}
