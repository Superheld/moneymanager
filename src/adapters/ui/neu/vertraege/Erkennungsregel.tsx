// Woran die App die Buchungen eines Vertrags erkennt: was in ihnen steht, und hinter „Ändern" die
// Grenzen (Betrag, Tage, Monate, Zeitraum, Konto). Darunter steht vor dem Speichern, zu welchen
// Buchungen das passt; ohne diese Probe wäre jede Änderung ein Versuch.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { mitRegelaenderung, type Erkennungsmerkmal, type Merkmalsart, type Regelaenderung, type Vertragserkennung, type Vertragsregel } from "../../../../application";
import { erkennungsprobe, merkmalsvorschlag, vertragsregel, vertragsregelAendern } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { useNachladen } from "../../bausteine/useNachladen";
import { Beruehrt } from "../bausteine/angefasst";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { Betragsfeld, Datumfeld, Formular, Textfeld, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Laedt } from "../bausteine/Zustaende";

/** Der häufigste Fall zuerst; `MERKMALSARTEN` beginnt mit dem, was am genauesten trifft. */
const ARTEN: readonly Merkmalsart[] = ["empfaenger", "verwendungszweck", "glaeubigerId"];
/** So viele Vorschläge stehen da; die Liste ist sortiert, der Rest ist Rest. */
const VORSCHLAEGE = 6;
/** So lange nach der letzten Änderung wird nachgesehen: jede Frage läuft über alle Buchungen. */
const PAUSE_MS = 250;
/** Steht für „egal"; die Auswahl kennt nur Text. */
const EGAL = "";

export function ErkennungBlatt({ vertrag, onSchliessen }: { vertrag: { readonly id: string; readonly name: string }; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => vertragsregel(vertrag.id), vertrag.id, HAENGT_AM_GELD);
  return (
    <Blatt titel={t("neu.vertraege.erkennung")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(r) => <Eingabe vertragId={vertrag.id} r={r} onFertig={onSchliessen} />}
      </Geladenes>
    </Blatt>
  );
}

const zahlwort = (n: number | undefined) => (n === undefined ? EGAL : String(n));
const gleich = (a: readonly Erkennungsmerkmal[], b: readonly Erkennungsmerkmal[]) => JSON.stringify(a.map((m) => [m.art, m.muster, !!m.pflicht])) === JSON.stringify(b.map((m) => [m.art, m.muster, !!m.pflicht]));

function Eingabe({ vertragId, r, onFertig }: { vertragId: string; r: Vertragsregel; onFertig: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const { regel, konten } = r;
  const vorher = {
    merkmale: regel.merkmale,
    betragVon: regel.betragVon ?? null,
    betragBis: regel.betragBis ?? null,
    tagVon: zahlwort(regel.tagVon),
    tagBis: zahlwort(regel.tagBis),
    monatVon: zahlwort(regel.monatVon),
    monatBis: zahlwort(regel.monatBis),
    gueltigAb: regel.gueltigAb ?? "",
    gueltigBis: regel.gueltigBis ?? "",
    kontoId: regel.kontoId ?? EGAL,
  };
  const { werte, aendern } = useAnnahmen(vorher);
  /** Die Stelle in der Liste; `-1` steht für ein neues. */
  const [offen, setOffen] = useState<number | null>(null);

  const text = (feld: "gueltigAb" | "gueltigBis" | "kontoId") => (werte[feld] === vorher[feld] ? {} : { [feld]: werte[feld] || null });
  const zahl = (feld: "tagVon" | "tagBis" | "monatVon" | "monatBis") => (werte[feld] === vorher[feld] ? {} : { [feld]: werte[feld] ? Number(werte[feld]) : null });
  const aenderung: Regelaenderung = {
    ...(gleich(werte.merkmale, vorher.merkmale) ? {} : { merkmale: werte.merkmale }),
    ...(werte.betragVon === vorher.betragVon ? {} : { betragVon: werte.betragVon }),
    ...(werte.betragBis === vorher.betragBis ? {} : { betragBis: werte.betragBis }),
    ...zahl("tagVon"), ...zahl("tagBis"), ...zahl("monatVon"), ...zahl("monatBis"),
    ...text("gueltigAb"), ...text("gueltigBis"), ...text("kontoId"),
  };
  const probe = useProbe(mitRegelaenderung(regel, aenderung));
  const p = probe.wert;
  const trifft = (m: Erkennungsmerkmal) => p?.proMerkmal.find((x) => x.merkmal.art === m.art && x.merkmal.muster === m.muster)?.trifft;
  const satz = useGrenzensatz();
  const hinzu = (m: Erkennungsmerkmal) => aendern("merkmale", [...werte.merkmale, m]);

  const speichern = async () => {
    if (Object.keys(aenderung).length > 0) await vertragsregelAendern(vertragId, aenderung);
    onFertig();
  };
  return (
    <>
      <Formular
        satz={satz(mitRegelaenderung(regel, aenderung), konten.find((k) => k.id === werte.kontoId)?.name)}
        onSpeichern={speichern}
        annahmen={
          <>
            <Betragsfeld name={t("neu.vertraege.regel.betragVon")} cent={werte.betragVon} onAendern={(c) => aendern("betragVon", c)} />
            <Betragsfeld name={t("neu.vertraege.regel.betragBis")} cent={werte.betragBis} onAendern={(c) => aendern("betragBis", c)} />
            <Tagfeld name={t("neu.vertraege.regel.tagVon")} wert={werte.tagVon} onAendern={(w) => aendern("tagVon", w)} />
            <Tagfeld name={t("neu.vertraege.regel.tagBis")} wert={werte.tagBis} onAendern={(w) => aendern("tagBis", w)} />
            <JahresmonatFeld name={t("neu.vertraege.regel.monatVon")} wert={werte.monatVon} onAendern={(w) => aendern("monatVon", w)} />
            <JahresmonatFeld name={t("neu.vertraege.regel.monatBis")} wert={werte.monatBis} onAendern={(w) => aendern("monatBis", w)} />
            <Datumfeld name={t("neu.vertraege.regel.gueltigAb")} wert={werte.gueltigAb} onAendern={(w) => aendern("gueltigAb", w)} />
            <Datumfeld name={t("neu.vertraege.regel.gueltigBis")} wert={werte.gueltigBis} onAendern={(w) => aendern("gueltigBis", w)} />
            <Wahlfeld
              name={t("neu.vertraege.konto")}
              wert={werte.kontoId}
              onAendern={(w) => aendern("kontoId", w)}
              optionen={[{ wert: EGAL, text: t("neu.vertraege.regel.jedesKonto") }, ...konten.map((k) => ({ wert: k.id, text: k.name }))]}
            />
          </>
        }
      >
        <Beruehrt wenn={Object.keys(aenderung).length > 0} />
        <Block titel={t("neu.vertraege.regel.steht")}>
          <Liste leer={t("neu.vertraege.regel.nichts")}>
            {werte.merkmale.map((m, i) => (
              <Zeile key={`${m.art} ${m.muster}`} name={m.muster} klein={<Merkmalsangabe m={m} trifft={trifft(m)} />} weiter={t("neu.aendern")} onKlick={() => setOffen(i)} />
            ))}
          </Liste>
          <Knopf zweit onKlick={() => setOffen(-1)}>
            {t("neu.vertraege.regel.dazu")}
          </Knopf>
        </Block>
        <Vorschlaege vertragId={vertragId} da={werte.merkmale} onWahl={hinzu} />
      </Formular>
      {!p ? (
        probe.laedt && <Laedt />
      ) : (
        <Block titel={t("neu.vertraege.regel.treffer", { count: p.anzahl })}>
          <p className="n-leise">{t("neu.vertraege.regel.vonHand")}</p>
          {p.diagnose && p.diagnose.nachMerkmalen > p.anzahl && (
            <p className="n-leise">{t("neu.vertraege.regel.ausgeschlossen", { count: p.diagnose.nachMerkmalen - p.anzahl })}</p>
          )}
          {p.spanne && (
            <Knopf
              zweit
              onKlick={() => {
                aendern("betragVon", p.spanne!.von);
                aendern("betragBis", p.spanne!.bis);
              }}
            >
              {t("neu.vertraege.regel.spanne", { von: geld.formatMitSymbol(p.spanne.von), bis: geld.formatMitSymbol(p.spanne.bis) })}
            </Knopf>
          )}
          {p.anzahl > 0 && <Treffer zeilen={p.treffer} />}
          {p.anzahl > p.treffer.length && <p className="n-leise">{t("neu.vertraege.regel.weitere", { count: p.anzahl - p.treffer.length })}</p>}
        </Block>
      )}
      {offen !== null && (
        <MerkmalBlatt
          m={werte.merkmale[offen]}
          onFertig={(m) => {
            const rest = werte.merkmale.filter((_, i) => i !== offen);
            if (!m) aendern("merkmale", rest);
            else if (offen < 0) hinzu(m);
            else aendern("merkmale", werte.merkmale.map((x, i) => (i === offen ? m : x)));
            setOffen(null);
          }}
          onSchliessen={() => setOffen(null)}
        />
      )}
    </>
  );
}

/** Die Probe, sobald eine Weile nichts geändert wurde; die vorige bleibt so lange stehen. */
function useProbe(regel: Vertragserkennung) {
  // Verglichen über die Form: die Regel entsteht bei jedem Zeichnen neu.
  const schluessel = JSON.stringify(regel);
  const [gefragt, setGefragt] = useState({ regel, schluessel });
  useEffect(() => {
    const uhr = setTimeout(() => setGefragt({ regel, schluessel }), PAUSE_MS);
    return () => clearTimeout(uhr);
  }, [schluessel]);
  return useNachladen(() => erkennungsprobe(gefragt.regel), [gefragt.schluessel], { behalten: true });
}

function Merkmalsangabe({ m, trifft }: { m: Erkennungsmerkmal; trifft: number | undefined }) {
  const { t } = useTranslation();
  const treffer = trifft !== undefined && (trifft === 0 ? <span className="n-falsch">{t("neu.vertraege.regel.passtNie")}</span> : t("neu.vertraege.regel.passt", { count: trifft }));
  return (
    <>
      {t(`neu.vertraege.regel.art.${m.art}`)}
      {m.pflicht && `, ${t("neu.vertraege.regel.muss")}`}
      {treffer && <>, {treffer}</>}
    </>
  );
}

function Treffer({ zeilen }: { zeilen: readonly { readonly id: string; readonly datum: string; readonly gegenpartei: string; readonly verwendungszweck?: string; readonly betrag: number }[] }) {
  const datum = useDatum();
  const benannt = useBuchungsname();
  return (
    <Liste>
      {zeilen.map((z) => (
        <Zeile key={z.id} name={benannt(z.gegenpartei)} klein={[datum.mitJahr(z.datum), z.verwendungszweck].filter(Boolean).join(" ")} wert={<Betrag cent={z.betrag} vorzeichen />} />
      ))}
    </Liste>
  );
}

/** Was die von Hand zugeordneten Buchungen gemeinsam haben. Was einer widerspricht, die ausdrücklich zu keinem Vertrag gehört, steht nicht da. */
function Vorschlaege({ vertragId, da, onWahl }: { vertragId: string; da: readonly Erkennungsmerkmal[]; onWahl: (m: Erkennungsmerkmal) => void }) {
  const { t } = useTranslation();
  const { wert } = useNachladen(() => merkmalsvorschlag(vertragId), [vertragId]);
  const neue = (wert?.kandidaten ?? []).filter((k) => k.widerspricht === 0 && !da.some((m) => m.art === k.merkmal.art && m.muster === k.merkmal.muster)).slice(0, VORSCHLAEGE);
  if (!wert || neue.length === 0) return null;
  return (
    <Aufklapper text={t("neu.vertraege.regel.vorschlaege", { count: neue.length })}>
      <Liste>
        {neue.map(({ merkmal, decktAb }) => (
          <Zeile
            key={`${merkmal.art} ${merkmal.muster}`}
            name={merkmal.muster}
            klein={`${t(`neu.vertraege.regel.art.${merkmal.art}`)}, ${t("neu.vertraege.regel.gemeinsam", { deckt: decktAb, alle: wert.belege })}`}
            weiter={t("neu.vertraege.regel.uebernehmen")}
            onKlick={() => onWahl({ art: merkmal.art, muster: merkmal.muster })}
          />
        ))}
      </Liste>
    </Aufklapper>
  );
}

function MerkmalBlatt({ m, onFertig, onSchliessen }: { m?: Erkennungsmerkmal; /** `null`: entfernen. */ onFertig: (m: Erkennungsmerkmal | null) => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [muster, setMuster] = useState(m?.muster ?? "");
  const [art, setArt] = useState<Merkmalsart>(m?.art ?? "empfaenger");
  const [pflicht, setPflicht] = useState(!!m?.pflicht);
  return (
    <Blatt titel={t(m ? "neu.vertraege.regel.steht" : "neu.vertraege.regel.dazu")} onSchliessen={onSchliessen}>
      <Formular knopf={t("neu.vertraege.regel.uebernehmen")} onSpeichern={() => onFertig({ art, muster: muster.trim(), ...(pflicht ? { pflicht: true } : {}) })}>
        <Wahlfeld name={t("neu.vertraege.regel.wo")} wert={art} onAendern={(w) => setArt(w as Merkmalsart)} optionen={ARTEN.map((a) => ({ wert: a, text: t(`neu.vertraege.regel.art.${a}`) }))} />
        <Textfeld name={t("neu.vertraege.regel.was")} wert={muster} onAendern={setMuster} pflicht hinweis={t("neu.vertraege.regel.wasHinweis")} />
        <Wahlfeld
          name={t("neu.vertraege.regel.pflicht")}
          wert={pflicht ? "ja" : "nein"}
          onAendern={(w) => setPflicht(w === "ja")}
          optionen={[
            { wert: "nein", text: t("neu.vertraege.regel.pflichtNein") },
            { wert: "ja", text: t("neu.vertraege.regel.pflichtJa") },
          ]}
        />
      </Formular>
      {m && (
        <Knopf zweit onKlick={() => onFertig(null)}>
          {t("neu.entfernen")}
        </Knopf>
      )}
    </Blatt>
  );
}

interface Feld {
  readonly name: string;
  readonly wert: string;
  readonly onAendern: (wert: string) => void;
}

function Tagfeld(feld: Feld) {
  const { t } = useTranslation();
  return <Wahlfeld {...feld} optionen={[{ wert: EGAL, text: t("neu.vertraege.regel.egal") }, ...Array.from({ length: 31 }, (_, i) => ({ wert: String(i + 1), text: `${i + 1}.` }))]} />;
}

function useJahresmonat(): (m: number) => string {
  const monat = useMonat();
  return (m) => monat.name(`${heute().slice(0, 4)}-${String(m).padStart(2, "0")}`);
}

function JahresmonatFeld(feld: Feld) {
  const { t } = useTranslation();
  const name = useJahresmonat();
  return <Wahlfeld {...feld} optionen={[{ wert: EGAL, text: t("neu.vertraege.regel.egal") }, ...Array.from({ length: 12 }, (_, i) => ({ wert: String(i + 1), text: name(i + 1) }))]} />;
}

/** Die Grenzen als ein Satz: „von 20 € bis 60 €, vom 1. bis 5. des Monats". */
function useGrenzensatz(): (r: Vertragserkennung, konto: string | undefined) => string {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const monat = useJahresmonat();
  return (r, konto) => {
    const spanne = (von: string | undefined, bis: string | undefined, art: string) =>
      von && bis ? t(`neu.vertraege.regel.${art}.vonBis`, { von, bis }) : von ? t(`neu.vertraege.regel.${art}.ab`, { von }) : bis && t(`neu.vertraege.regel.${art}.hoechstens`, { bis });
    const betrag = (c: number | undefined) => (c === undefined ? undefined : geld.formatMitSymbol(c));
    const teile = [
      spanne(betrag(r.betragVon), betrag(r.betragBis), "betraege"),
      r.tagVon !== undefined && r.tagBis !== undefined && t("neu.vertraege.regel.tage", { von: r.tagVon, bis: r.tagBis }),
      r.monatVon !== undefined && r.monatBis !== undefined && t("neu.vertraege.regel.monate", { von: monat(r.monatVon), bis: monat(r.monatBis) }),
      spanne(r.gueltigAb && datum.mitJahr(r.gueltigAb), r.gueltigBis && datum.mitJahr(r.gueltigBis), "zeitraum"),
      konto && t("neu.vertraege.regel.nurKonto", { konto }),
    ].filter(Boolean);
    return teile.length > 0 ? teile.join(", ") : t("neu.vertraege.regel.ohneGrenze");
  };
}
