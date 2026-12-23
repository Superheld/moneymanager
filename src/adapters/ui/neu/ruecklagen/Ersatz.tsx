// Für den Ersatz einer Sache zurücklegen. Gefragt wird, was sie wert war, wann, und wie lange sie
// ab da hält; alles andere rechnet die App daraus. Wer die Buchung des Kaufs heraussucht, muss Wert
// und Tag nicht eintippen.

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { wertverlustVorschau, type Kaufbuchung, type Ruecklageblatt, type Ruecklagenformular } from "../../../../application";
import { ersatzAendern, ersatzErstellen, kaufsuche } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { Beruehrt } from "../bausteine/angefasst";
import { Blatt } from "../bausteine/Blatt";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { Betragsfeld, Datumfeld, Formular, Textfeld, useAnnahmen } from "../bausteine/Formular";
import { HAENGT_AN_ALLEM, useFrisch } from "../bausteine/frisch";
import { Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { alsSatz, Kontofeld, useGefragt } from "./teile";

/** Länger hält nichts, wofür jemand monatlich zurücklegt; eine Null zu viel fällt so auf. */
const STELLEN = 3;

export function ErsatzNeu({ wahl, onFertig, onSchliessen }: { wahl: Ruecklagenformular; onFertig: () => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  return (
    <Blatt titel={t("neu.ruecklagen.ersatz.titel")} onSchliessen={onSchliessen}>
      <Ersatzformular konten={wahl.konten} kontoId={wahl.kontoId ?? ""} onFertig={onFertig} />
    </Blatt>
  );
}

export function Ersatzformular({
  b,
  konten,
  kontoId,
  selten,
  onFertig,
}: {
  /** Fehlt sie, wird eine neue angelegt. */
  b?: Ruecklageblatt;
  konten: Ruecklagenformular["konten"];
  kontoId: string;
  /** Was hinter „Ändern" noch dazukommt. */
  selten?: ReactNode;
  onFertig: () => void;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const monat = useMonat();
  const benannt = useBuchungsname();
  const w = b?.wertverlust;
  const vorher = {
    name: b?.name ?? "",
    wert: (w?.wert ?? null) as number | null,
    am: w?.am ?? "",
    haelt: w ? String(w.haelt) : "",
    buchung: (w?.buchung ?? null) as { readonly id: string; readonly name: string } | null,
    kontoId,
  };
  const { werte, aendern } = useAnnahmen(vorher);
  const [suchen, setSuchen] = useState(false);
  const sacheAnders = werte.wert !== vorher.wert || werte.am !== vorher.am || werte.haelt.trim() !== vorher.haelt || werte.buchung?.id !== vorher.buchung?.id;
  const beginn = w?.beginn ?? heute();
  const vorschau = wertverlustVorschau(werte.wert, werte.am, Number(werte.haelt), beginn);
  const konto = konten.find((k) => k.id === werte.kontoId)?.name;

  const waehlen = (k: Kaufbuchung | null) => {
    setSuchen(false);
    if (!k) return aendern("buchung", null);
    aendern("buchung", { id: k.id, name: k.bezeichnung });
    aendern("wert", Math.abs(k.betrag));
    aendern("am", k.datum);
  };
  const speichern = async () => {
    if (!werte.wert) return t("neu.keinBetrag");
    if (!werte.am) return t("neu.ruecklagen.ersatz.tagFehlt");
    const sache = { wert: werte.wert, am: werte.am, haelt: Number(werte.haelt), ...(werte.buchung ? { buchungId: werte.buchung.id } : {}) };
    if (!b) {
      await ersatzErstellen({ name: werte.name.trim(), sache, ...(werte.kontoId ? { kontoId: werte.kontoId } : {}) }, heute());
      return onFertig();
    }
    const aenderung = {
      ...(werte.name.trim() !== b.name ? { name: werte.name.trim() } : {}),
      ...(werte.kontoId !== kontoId ? { kontoId: werte.kontoId || null } : {}),
      ...(sacheAnders ? { sache } : {}),
    };
    if (Object.keys(aenderung).length > 0) await ersatzAendern(b.id, aenderung, heute());
    onFertig();
  };

  return (
    <>
      <Formular
        satz={alsSatz([
          vorschau && vorschau.rate > 0 && t("neu.ruecklagen.betragJeMonat", { betrag: geld.formatMitSymbol(vorschau.rate) }),
          konto ? t("neu.ruecklagen.aufKonto", { konto }) : t("neu.ruecklagen.aufKeinem"),
        ])}
        onSpeichern={speichern}
        annahmen={
          <>
            <Kontofeld wert={werte.kontoId} konten={konten} onAendern={(k) => aendern("kontoId", k)} />
            {selten}
          </>
        }
      >
        <Textfeld name={t("neu.ruecklagen.wofuer")} wert={werte.name} onAendern={(n) => aendern("name", n)} pflicht hoechstens={60} platzhalter={t("neu.ruecklagen.ersatz.beispiel")} />
        <Liste>
          <Zeile
            name={t("neu.ruecklagen.ersatz.buchung")}
            klein={werte.buchung ? benannt(werte.buchung.name) : t("neu.ruecklagen.ersatz.buchungText")}
            weiter={t(werte.buchung ? "neu.aendern" : "neu.suchen")}
            onKlick={() => setSuchen(true)}
          />
        </Liste>
        {werte.buchung && werte.buchung.id !== vorher.buchung?.id && <p className="n-leise">{t("neu.ruecklagen.ersatz.buchungFolge", { monat: monat.mitJahr(werte.am.slice(0, 7)) })}</p>}
        <Beruehrt wenn={sacheAnders} />
        <Betragsfeld name={t("neu.ruecklagen.ersatz.wert")} cent={werte.wert} onAendern={(c) => aendern("wert", c)} pflicht />
        <Datumfeld name={t("neu.ruecklagen.ersatz.am")} wert={werte.am} onAendern={(d) => aendern("am", d)} />
        <Textfeld name={t("neu.ruecklagen.ersatz.haelt")} wert={werte.haelt} onAendern={(h) => aendern("haelt", h)} pflicht nurZiffern hoechstens={STELLEN} hinweis={t("neu.ruecklagen.ersatz.haeltHinweis")} />
        {vorschau && sacheAnders && vorschau.anfangsbestand > 0 && (
          <p className="n-leise">{t("neu.ruecklagen.ersatz.schonVerloren", { datum: datum.mitJahr(beginn), betrag: geld.formatMitSymbol(vorschau.anfangsbestand) })}</p>
        )}
      </Formular>
      {suchen && <Kaufsuche ruecklageId={b?.id} gewaehlt={werte.buchung?.id} onWahl={waehlen} onSchliessen={() => setSuchen(false)} />}
    </>
  );
}

/** Gesucht und nicht aus den letzten gewählt: der Kauf liegt oft Jahre zurück. */
function Kaufsuche({ ruecklageId, gewaehlt, onWahl, onSchliessen }: { ruecklageId?: string; gewaehlt?: string; onWahl: (k: Kaufbuchung | null) => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const benannt = useBuchungsname();
  const [suche, setSuche] = useState("");
  const gefragt = useGefragt(suche);
  const { stand, nochmal } = useFrisch(() => kaufsuche(gefragt, ruecklageId, gewaehlt), gefragt, HAENGT_AN_ALLEM);
  return (
    <Blatt titel={t("neu.ruecklagen.ersatz.buchung")} onSchliessen={onSchliessen}>
      <Textfeld name={t("neu.ruecklagen.suche")} wert={suche} onAendern={setSuche} />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(treffer) =>
          (gefragt || treffer.length > 0) && (
            <Liste leer={t("neu.ruecklagen.nichtsGefunden")}>
              {treffer.map((k) => (
                <Zeile key={k.id} name={benannt(k.bezeichnung)} klein={datum.mitJahr(k.datum)} wert={<Betrag cent={k.betrag} vorzeichen />} weiter={k.id === gewaehlt ? "✓" : undefined} onKlick={() => onWahl(k)} />
              ))}
              {gewaehlt && <Zeile name={t("neu.ruecklagen.ersatz.keine")} onKlick={() => onWahl(null)} />}
            </Liste>
          )
        }
      </Geladenes>
    </Blatt>
  );
}
