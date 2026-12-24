// Was man mit einer Buchung selten tut, hinter dem einen Aufklapper ihres Blatts: aufteilen,
// umbuchen, einem Vertrag oder einer Rücklage geben, merken, nachsehen, woher sie kommt und was
// geändert wurde, löschen. Geholt wird es erst beim Aufklappen.
//
// Eine Zeile je Sache; was dazu zu wählen oder zu lesen ist, steht in einem eigenen Blatt.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Buchungsbearbeitung, Buchungsstand, Buchungsverlauf } from "../../../../application";
import {
  buchungEntfernen,
  buchungsaenderungenZuruecknehmen,
  buchungsbearbeitung,
  buchungsverlauf,
  dublettenFreigabeAufheben,
  pruefmarkerSetzen,
  ruecklageZuordnen,
  umbuchungLoesen,
  vertragZuordnenVonHand,
  vertragZuordnungZuruecksetzen,
} from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import type { Buchungswahl } from "./BuchungBlatt";
import { BuchungAufteilen } from "./BuchungAufteilen";
import { BuchungUmbuchen } from "./BuchungUmbuchen";
import { Blatt } from "./Blatt";
import { useBuchungsname } from "./Buchungszeile";
import { HAENGT_AN_ALLEM, useFrisch } from "./frisch";
import { Knopf } from "./Knopf";
import { Block, Liste, Schalterzeile, Zeile } from "./Liste";
import { Rueckfrage } from "./Rueckfrage";
import { Klage, useSchreiben } from "./Schreiben";
import { tagVon } from "./zeit";
import { Geladenes } from "./Zustaende";

type Ruecklage = Buchungsbearbeitung["ruecklagen"][number];
type Offen = "aufteilen" | "umbuchen" | "loesen" | "vertrag" | "beleg" | "verlauf" | "entfernen" | { readonly ruecklage: string } | null;

export function BuchungMehr({ id, name, onWechseln, onEntfernt }: { id: string; name: string; /** Eine andere Buchung im selben Blatt zeigen. */ onWechseln: (b: Buchungswahl) => void; onEntfernt: () => void }) {
  const { t } = useTranslation();
  // `null` heisst „gibt es nicht mehr" und ist eine Antwort, kein Fehler.
  const { stand, nochmal } = useFrisch(async () => ({ b: await buchungsbearbeitung(id) }), id, HAENGT_AN_ALLEM);
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {({ b }) => (b ? <Zeilen b={b} name={name} onWechseln={onWechseln} onEntfernt={onEntfernt} /> : <p>{t("neu.buchung.weg")}</p>)}
    </Geladenes>
  );
}

function Zeilen({ b, name, onWechseln, onEntfernt }: { b: Buchungsbearbeitung; name: string; onWechseln: (b: Buchungswahl) => void; onEntfernt: () => void }) {
  const { t } = useTranslation();
  const benannt = useBuchungsname();
  const [offen, setOffen] = useState<Offen>(null);
  const { laeuft, fehler, schreiben } = useSchreiben();
  const zu = () => setOffen(null);
  const gegen = b.gegenbuchung;
  const v = b.vertrag;
  const nichtDoppelt = b.nichtDoppelt;
  const ruecklage = typeof offen === "object" && offen ? b.ruecklagen.find((w) => w.kategorieId === offen.ruecklage) : undefined;
  return (
    <>
      <Klage fehler={fehler} />
      {b.einordnung.map((e, i) => (
        <p className="n-leise" key={i}>
          {t(`neu.buchung.zaehltWeil.${zaehltWeil(e)}`, { name: e.budgetName ?? e.vertragsname })}
        </p>
      ))}
      <Liste>
        {!gegen && <Zeile name={t(b.teile ? "neu.buchung.aufteilungAendern" : "neu.buchung.aufteilen")} klein={t("neu.buchung.aufteilenKlein")} onKlick={() => setOffen("aufteilen")} />}
        {/* Eine Umbuchung trägt keine Teile: die Aufteilung geht vorher weg. */}
        {!gegen && !b.teile && <Zeile name={t("neu.buchung.nurUmbuchung")} klein={t("neu.buchung.nurUmbuchungKlein")} onKlick={() => setOffen("umbuchen")} />}
        {gegen && <Zeile name={t("neu.buchung.zurAnderen")} klein={gegen.konto} onKlick={() => onWechseln({ id: gegen.id, name: gegen.name })} />}
        {gegen && <Zeile name={t("neu.buchung.loesen")} klein={t("neu.buchung.loesenKlein")} onKlick={() => setOffen("loesen")} />}
        {v && (
          <Zeile
            name={t("neu.buchung.vertrag")}
            klein={v.vonHand ? t("neu.buchung.vonDir") : v.gewaehlt && t("neu.buchung.vonDerApp")}
            wert={v.gewaehlt?.name ?? t("neu.buchung.keiner")}
            onKlick={() => setOffen("vertrag")}
          />
        )}
        {b.ruecklagen.map((w) => (
          <Zeile
            key={w.kategorieId}
            name={t("neu.buchung.ruecklage")}
            klein={w.wartet ? t("neu.buchung.ruecklageWartet") : b.ruecklagen.length > 1 && w.kategorie}
            wert={ruecklagenwort(w) ?? t(w.wartet ? "neu.buchung.offen" : w.gewaehlt === null || w.ruecklagen.length === 0 ? "neu.buchung.keine" : "neu.buchung.nachKategorie")}
            onKlick={() => setOffen({ ruecklage: w.kategorieId })}
          />
        ))}
        <Schalterzeile name={t("neu.buchung.merken")} an={!!b.ansehen} gesperrt={laeuft} onSchalten={(an) => void schreiben(() => pruefmarkerSetzen(b.id, an))} />
        {nichtDoppelt && (
          <Zeile
            name={t("neu.buchung.nichtDoppelt")}
            weiter={t("neu.buchung.zuruecknehmen")}
            onKlick={() => void schreiben(() => dublettenFreigabeAufheben(nichtDoppelt.umsatzA, nichtDoppelt.umsatzB))}
          />
        )}
        {b.beleg && <Zeile name={t(b.vonDerBank ? "neu.buchung.vonDerBank" : "neu.buchung.ausDerDatei")} onKlick={() => setOffen("beleg")} />}
        <Zeile name={t("neu.buchung.verlauf")} onKlick={() => setOffen("verlauf")} />
      </Liste>
      <Knopf zweit onKlick={() => setOffen("entfernen")}>
        {t(b.vonDerBank ? "neu.buchung.verwerfen" : gegen ? "neu.buchung.umbuchungLoeschen" : "neu.buchung.loeschen")}
      </Knopf>

      {offen === "aufteilen" && <BuchungAufteilen id={b.id} onSchliessen={zu} />}
      {offen === "umbuchen" && <BuchungUmbuchen b={b} onSchliessen={zu} />}
      {offen === "loesen" && (
        <Rueckfrage titel={t("neu.buchung.loesen")} knopf={t("neu.buchung.loesenKnopf")} onTun={() => umbuchungLoesen(b.id)} onFertig={zu} onSchliessen={zu}>
          <p>{t("neu.buchung.loesenFolge")}</p>
        </Rueckfrage>
      )}
      {offen === "vertrag" && v && <Vertragswahl id={b.id} v={v} onSchliessen={zu} />}
      {ruecklage && <Ruecklagenwahl id={b.id} w={ruecklage} onSchliessen={zu} />}
      {offen === "beleg" && b.beleg && <Beleg b={b} beleg={b.beleg} onSchliessen={zu} />}
      {offen === "verlauf" && <Verlauf id={b.id} onSchliessen={zu} />}
      {offen === "entfernen" && (
        <Rueckfrage
          titel={t("neu.buchung.wirklich", { name: benannt(name) })}
          knopf={t(b.vonDerBank ? "neu.buchung.verwerfen" : gegen ? "neu.buchung.umbuchungLoeschen" : "neu.buchung.loeschen")}
          onTun={() => buchungEntfernen(b.id)}
          onFertig={onEntfernt}
          onSchliessen={zu}
        >
          <Folge b={b} />
        </Rueckfrage>
      )}
    </>
  );
}

/** Welcher Satz sagt, als was die Buchung zählt und warum. Entschieden ist es schon, hier wird nur gewählt. */
function zaehltWeil(e: Buchungsbearbeitung["einordnung"][number]) {
  if (e.wartetAuf) return "wartet";
  if (e.art === "fixkosten" && !e.vertragsname) return "vertragOhneName";
  if (e.art === "ruecklage" && !e.budgetName) return "ruecklageOhneName";
  // Auf ein Konto für die Vorsorge überwiesen, oder ohne Gegenseite aus der App hinaus.
  if (e.art === "vorsorge" && e.intern) return "vorsorgeKonto";
  return e.art;
}

function Folge({ b }: { b: Buchungsbearbeitung }) {
  const { t } = useTranslation();
  const geld = useGeld();
  if (b.vonDerBank) {
    return (
      <>
        <p>{t("neu.buchung.folge.bank", { betrag: geld.formatMitSymbol(Math.abs(b.betrag)) })}</p>
        {b.gegenbuchung && <p>{t("neu.buchung.folge.andereBleibt")}</p>}
      </>
    );
  }
  return (
    <>
      <p>{t(b.gegenbuchung ? "neu.buchung.folge.beide" : "neu.buchung.folge.weg")}</p>
      {b.zurueckInDenEingang && <p>{t("neu.buchung.folge.datei")}</p>}
    </>
  );
}

/** Eine Liste, in der eines gilt; ein Tipp schreibt und schliesst. */
function Wahlblatt({ titel, gruppen, onSchliessen }: {
  titel: string;
  gruppen: readonly { readonly titel?: string; readonly zeilen: readonly { readonly id: string; readonly name: string; readonly klein?: string; readonly gilt: boolean; readonly tun: () => Promise<unknown> }[] }[];
  onSchliessen: () => void;
}) {
  const { fehler, schreiben } = useSchreiben();
  return (
    <Blatt titel={titel} onSchliessen={onSchliessen}>
      <Klage fehler={fehler} />
      {gruppen.map((g, i) => g.zeilen.length > 0 && (
        <Block key={i} titel={g.titel}>
          <Liste>
            {g.zeilen.map((z) => (
              <Zeile key={z.id} name={z.name} klein={z.klein} weiter={z.gilt ? "✓" : undefined} onKlick={async () => void ((z.gilt || (await schreiben(z.tun))) && onSchliessen())} />
            ))}
          </Liste>
        </Block>
      ))}
    </Blatt>
  );
}

function Vertragswahl({ id, v, onSchliessen }: { id: string; v: NonNullable<Buchungsbearbeitung["vertrag"]>; onSchliessen: () => void }) {
  const { t } = useTranslation();
  return (
    <Wahlblatt
      titel={t("neu.buchung.welcherVertrag")}
      onSchliessen={onSchliessen}
      gruppen={[
        {
          zeilen: [
            { id: "app", name: t("neu.buchung.appEntscheidet"), gilt: !v.vonHand, tun: () => vertragZuordnungZuruecksetzen(id) },
            { id: "keiner", name: t("neu.buchung.zuKeinem"), gilt: v.vonHand && !v.gewaehlt, tun: () => vertragZuordnenVonHand(id, null) },
          ],
        },
        { zeilen: v.wahl.map((x) => ({ ...x, gilt: v.vonHand && x.id === v.gewaehlt?.id, klein: !v.vonHand && x.id === v.gewaehlt?.id ? t("neu.buchung.vonDerApp") : undefined, tun: () => vertragZuordnenVonHand(id, x.id) })) },
      ]}
    />
  );
}

const ruecklagenwort = (w: Ruecklage) => [...w.ruecklagen, ...w.weitere].find((r) => r.id === w.gewaehlt)?.bezeichnung;

function Ruecklagenwahl({ id, w, onSchliessen }: { id: string; w: Ruecklage; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const anteil = { istbuchungId: id, kategorieId: w.kategorieId };
  const zeile = (r: Ruecklage["weitere"][number]) => ({ id: r.id, name: r.bezeichnung, gilt: r.id === w.gewaehlt, tun: () => ruecklageZuordnen({ ...anteil, ruecklageId: r.id }) });
  return (
    <Wahlblatt
      titel={t("neu.buchung.welcheRuecklage")}
      onSchliessen={onSchliessen}
      gruppen={[
        { zeilen: w.ruecklagen.map(zeile) },
        { titel: w.ruecklagen.length > 0 ? t("neu.buchung.andereRuecklagen") : undefined, zeilen: w.weitere.map(zeile) },
        {
          zeilen: [
            { id: "keine", name: t("neu.buchung.ausKeiner"), gilt: w.gewaehlt === null, tun: () => ruecklageZuordnen({ ...anteil, ruecklageId: null }) },
            ...(w.gewaehlt !== undefined ? [{ id: "loesen", name: t("neu.buchung.kategorieEntscheidet"), gilt: false, tun: () => ruecklageZuordnen({ ...anteil, loesen: true }) }] : []),
          ],
        },
      ]}
    />
  );
}

function Beleg({ b, beleg, onSchliessen }: { b: Buchungsbearbeitung; beleg: NonNullable<Buchungsbearbeitung["beleg"]>; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const zeilen: [string, string | undefined][] = [
    ["empfaenger", beleg.empfaenger],
    ["zweck", beleg.zweck],
    ["datei", beleg.datei],
    [b.vonDerBank ? "geholt" : "eingelesen", beleg.am && datum.mitJahr(beleg.am)],
  ];
  return (
    <Blatt titel={t(b.vonDerBank ? "neu.buchung.vonDerBank" : "neu.buchung.ausDerDatei")} onSchliessen={onSchliessen}>
      <Liste>{zeilen.map(([feld, wert]) => wert && <Zeile key={feld} name={wert} klein={t(`neu.buchung.beleg.${feld}`)} />)}</Liste>
    </Blatt>
  );
}

function Verlauf({ id, onSchliessen }: { id: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const { stand, nochmal } = useFrisch(() => buchungsverlauf(id), id, HAENGT_AN_ALLEM);
  const [fragt, setFragt] = useState(false);
  return (
    <Blatt titel={t("neu.buchung.verlauf")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(v) => (
          <>
            <Liste leer={t("neu.buchung.nichtsFestgehalten")}>
              {v.eintraege.map((e) => (
                <Zeile
                  key={e.id}
                  name={t(`neu.buchung.verlaufsart.${e.art}`)}
                  klein={e.felder.map((f) => t(`neu.buchung.feld.${f}`)).join(", ")}
                  wert={datum.mitJahr(tagVon(e.zeitpunkt))}
                />
              ))}
            </Liste>
            {v.rueckweg.moeglich ? (
              <Knopf zweit onKlick={() => setFragt(true)}>
                {t("neu.buchung.allesZurueck")}
              </Knopf>
            ) : (
              v.eintraege.length > 0 && <p className="n-leise">{t(`neu.buchung.keinRueckweg.${v.rueckweg.grund}`)}</p>
            )}
            {fragt && (
              <Rueckfrage titel={t("neu.buchung.allesZurueck")} knopf={t("neu.buchung.zuruecknehmen")} onTun={() => buchungsaenderungenZuruecknehmen(id)} onFertig={onSchliessen} onSchliessen={() => setFragt(false)}>
                <p>{t("neu.buchung.zurueckText")}</p>
                {v.seitdem && <Seitdem seitdem={v.seitdem} />}
              </Rueckfrage>
            )}
          </>
        )}
      </Geladenes>
    </Blatt>
  );
}

/** Was danach wieder dasteht, und was dafür weggeht. */
function Seitdem({ seitdem: { felder, damals, heute } }: { seitdem: NonNullable<Buchungsverlauf["seitdem"]> }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const geld = useGeld();
  const wort = (s: Buchungsstand, feld: (typeof felder)[number]): string => {
    switch (feld) {
      case "datum":
        return datum.mitJahr(s.datum);
      case "betrag":
        return geld.formatMitSymbol(s.betrag, { mitVorzeichen: true });
      case "charakter":
        return t(`neu.buchung.zaehltAls.${s.charakter}`);
      case "aufteilungen":
        return s.aufteilungen ? t("neu.buchung.teile", { count: s.aufteilungen }) : t("neu.buchung.ungeteilt");
      case "zuPruefen":
        return t(s.zuPruefen ? "neu.buchung.ansehen" : "neu.buchung.angesehen");
      default:
        return s[feld] || t("neu.buchung.leer");
    }
  };
  return (
    <Liste>
      {felder.map((f) => (
        <Zeile key={f} name={t(`neu.buchung.feld.${f}`)} klein={t("neu.buchung.jetzt", { wert: wort(heute, f) })} wert={wort(damals, f)} />
      ))}
    </Liste>
  );
}
