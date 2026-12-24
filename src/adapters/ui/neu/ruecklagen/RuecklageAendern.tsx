// Eine Rücklage ändern. Gefragt wird der feste Betrag oder das Ziel mit seinem Monat; beides gilt
// ab dem laufenden Monat, und die Monate davor bleiben, wie sie waren. Was ein anderes Ziel heisst,
// steht da, bevor gespeichert wird: was bleibt, und was ab dann im Monat dazukommt.
//
// Nur bei einer Rücklage von früher, die noch ausgebucht wird, gilt ein Ziel seit dem Beginn. Legt
// sie für den Ersatz einer Sache zurück, fragt `Ersatz.tsx`; was seltener wechselt, `Umstellen.tsx`.

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ruecklagenplan, zielaenderungsplan, type Ruecklageblatt } from "../../../../application";
import { abschlussvorschau, ruecklageAbschliessen, ruecklageAendern, ruecklageAlsSparziel, ruecklageKategorieAendern, ruecklageLoeschen, ruecklageRateLoeschen } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { useNachladen } from "../../bausteine/useNachladen";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Datumfeld, Formular, Textfeld, useAnnahmen, Wahlfeld } from "../bausteine/Formular";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Monatsfeld, Zielmonatsfeld } from "../bausteine/Monatsfeld";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Ersatzformular } from "./Ersatz";
import { alsSatz, Kontofeld } from "./teile";
import { Ausbuchen, FormAendern, KategorieAendern } from "./Umstellen";

type Rate = Ruecklageblatt["betraege"][number];

type Frage = "abschliessen" | "entfernen" | "kategorie" | "form" | "ausbuchen" | "sparziel";

export function RuecklageAendern({ b, onSchliessen, onEntfernt }: { b: Ruecklageblatt; onSchliessen: () => void; onEntfernt: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const [frage, setFrage] = useState<Frage | null>(null);
  const zu = () => setFrage(null);
  const alt = b.art === "ausbuchen";
  // Ein Ersatz trägt keine Ausgaben von selbst; eine Kategorie von früher bleibt, bis jemand sie löst.
  const ersatz = b.art === "wertverlust";
  const selten = (
    <>
      {(!ersatz || b.kategorieId) && (
        <Liste>
          <Zeile
            name={t("neu.ruecklagen.kategorie")}
            klein={b.kategorie ?? t("neu.ruecklagen.keineKategorie")}
            weiter={t(ersatz ? "neu.entfernen" : "neu.aendern")}
            onKlick={() => setFrage("kategorie")}
          />
          {b.umstellbar && <Zeile name={t(b.ziel ? "neu.ruecklagen.umFest" : "neu.ruecklagen.umZiel")} weiter={t("neu.aendern")} onKlick={() => setFrage("form")} />}
          {alt && !b.kategorieId && <Zeile name={t("neu.ruecklagen.sparziel.titel")} klein={t("neu.ruecklagen.sparziel.klein")} weiter={t("neu.aendern")} onKlick={() => setFrage("sparziel")} />}
        </Liste>
      )}
      {!b.beginnt && (
        <Knopf zweit onKlick={() => setFrage(alt ? "ausbuchen" : "abschliessen")}>
          {t(alt ? "neu.ruecklagen.ausbuchen.knopf" : "neu.ruecklagen.abschliessen")}
        </Knopf>
      )}
      <Knopf zweit onKlick={() => setFrage("entfernen")}>
        {t("neu.ruecklagen.entfernen")}
      </Knopf>
    </>
  );
  return (
    <Blatt titel={t("neu.ruecklagen.aendern", { name: b.name })} onSchliessen={onSchliessen}>
      {ersatz ? <Ersatzformular b={b} konten={b.konten} kontoId={b.kontoId ?? ""} selten={selten} onFertig={onSchliessen} /> : <Eingabe b={b} selten={selten} onSchliessen={onSchliessen} />}
      {frage === "abschliessen" && <Abschliessen b={b} onSchliessen={zu} onNeu={onSchliessen} onBeendet={onEntfernt} />}
      {frage === "ausbuchen" && <Ausbuchen b={b} onSchliessen={zu} onFertig={b.ziel ? onSchliessen : onEntfernt} />}
      {frage === "form" && <FormAendern b={b} onSchliessen={zu} onFertig={onSchliessen} />}
      {frage === "kategorie" && !ersatz && <KategorieAendern b={b} onSchliessen={zu} onFertig={onSchliessen} />}
      {frage === "kategorie" && ersatz && (
        <Rueckfrage titel={t("neu.ruecklagen.kategorieLoesen", { name: b.kategorie })} knopf={t("neu.entfernen")} onTun={() => ruecklageKategorieAendern(b.id, null, heute())} onFertig={onSchliessen} onSchliessen={zu}>
          <p>{t("neu.ruecklagen.kategorieAnders")}</p>
        </Rueckfrage>
      )}
      {frage === "sparziel" && (
        <Rueckfrage titel={t("neu.ruecklagen.sparziel.titel")} knopf={t("neu.ruecklagen.sparziel.knopf")} onTun={() => ruecklageAlsSparziel(b.id, heute())} onFertig={onSchliessen} onSchliessen={zu}>
          <p>{t("neu.ruecklagen.sparziel.folge")}</p>
        </Rueckfrage>
      )}
      {frage === "entfernen" && (
        <Rueckfrage titel={t("neu.ruecklagen.wirklich", { name: b.name })} knopf={t("neu.ruecklagen.entfernen")} onTun={() => ruecklageLoeschen(b.id)} onFertig={onEntfernt} onSchliessen={zu}>
          <p>{t("neu.ruecklagen.folge.betraege")}</p>
          {b.stand > 0 && <p>{t("neu.ruecklagen.folge.stand", { betrag: geld.formatMitSymbol(b.stand) })}</p>}
          <p>{t("neu.ruecklagen.folge.buchungen")}</p>
        </Rueckfrage>
      )}
    </Blatt>
  );
}

function Eingabe({ b, selten, onSchliessen }: { b: Ruecklageblatt; selten: ReactNode; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const mitZiel = !!b.ziel && !!b.bis;
  const fest = !b.ziel;
  const giltAb = fest || b.ziele.length > 0;
  // Was in dem Monat gilt, der vorbelegt ist; das letzte Ziel kann auch erst später gelten.
  const jetzt = [...b.ziele].reverse().find((z) => z.abMonat <= b.aenderbarAb) ?? { ziel: b.ziel?.betrag ?? null, bis: b.bis ?? "" };
  const { werte, aendern } = useAnnahmen({
    name: b.name,
    ziel: jetzt.ziel as number | null,
    bis: jetzt.bis,
    cent: b.jeMonat as number | null,
    abMonat: b.aenderbarAb,
    kontoId: b.kontoId ?? "",
  });
  const [falsch, setFalsch] = useState<Rate | null>(null);
  const konto = b.konten.find((k) => k.id === werte.kontoId)?.name;
  // Wer einen früheren Monat wählt, ändert nur bis zum nächsten Eintrag der Reihe.
  const danach = b.betraege.find((v) => v.abMonat > werte.abMonat);
  const neuesZiel = mitZiel && !!werte.ziel && (werte.ziel !== jetzt.ziel || werte.bis !== jetzt.bis || (giltAb && werte.abMonat !== b.aenderbarAb));
  const plan = neuesZiel && giltAb && werte.ziel ? zielaenderungsplan(b, werte.abMonat, { ziel: werte.ziel, bis: werte.bis }, heute()) : null;
  const spaeteresZiel = neuesZiel ? b.ziele.find((z) => z.abMonat > werte.abMonat && z.abMonat > b.beginn) : undefined;
  const seitBeginn = mitZiel && !giltAb ? ruecklagenplan({ form: { ziel: werte.ziel ?? 0, bis: werte.bis }, seit: b.beginn, angespart: b.angespart, ausgegeben: b.ausgegeben }, heute()) : null;
  const vorher = b.stand - b.imMinus;
  const jeMonat = (plan ?? seitBeginn)?.jeMonat ?? (neuesZiel ? 0 : b.jeMonat);

  const speichern = async () => {
    if ((mitZiel && !werte.ziel) || (fest && !werte.cent)) return t("neu.keinBetrag");
    const aenderung = {
      ...(werte.name.trim() !== b.name ? { name: werte.name } : {}),
      ...(neuesZiel && werte.ziel ? { ziel: { cent: werte.ziel, bis: werte.bis, ...(giltAb ? { abMonat: werte.abMonat } : {}) } } : {}),
      ...(fest && werte.cent && (werte.cent !== b.jeMonat || werte.abMonat !== b.aenderbarAb) ? { jeMonat: { cent: werte.cent, abMonat: werte.abMonat } } : {}),
      ...(werte.kontoId !== (b.kontoId ?? "") ? { kontoId: werte.kontoId || null } : {}),
    };
    if (Object.keys(aenderung).length > 0) await ruecklageAendern(b.id, aenderung);
    onSchliessen();
  };

  return (
    <>
      <Formular
        satz={alsSatz([
          mitZiel && jeMonat > 0 && t("neu.ruecklagen.betragJeMonat", { betrag: geld.formatMitSymbol(jeMonat) }),
          (fest || (neuesZiel && giltAb)) && t("neu.ruecklagen.abMonat", { monat: monat.mitJahr(werte.abMonat) }),
          konto ? t("neu.ruecklagen.aufKonto", { konto }) : t("neu.ruecklagen.aufKeinem"),
        ])}
        onSpeichern={speichern}
        annahmen={
          <>
            {giltAb && <Monatsfeld name={t("neu.ruecklagen.giltAb")} wert={werte.abMonat} nichtVor={b.beginn} onAendern={(w) => aendern("abMonat", w)} />}
            {fest && danach && <p className="n-leise">{t("neu.ruecklagen.dannWieder", { monat: monat.mitJahr(danach.abMonat), betrag: geld.formatMitSymbol(danach.betrag) })}</p>}
            <Textfeld name={t("neu.ruecklagen.wofuer")} wert={werte.name} onAendern={(w) => aendern("name", w)} pflicht hoechstens={60} />
            <Kontofeld wert={werte.kontoId} konten={b.konten} onAendern={(w) => aendern("kontoId", w)} />
            {b.betraege.length > 1 && (
              <Block titel={t("neu.ruecklagen.betraege")}>
                <Liste>
                  {[...b.betraege].reverse().map((v) => (
                    <Zeile
                      key={v.abMonat}
                      name={t("neu.ruecklagen.abMonat", { monat: monat.mitJahr(v.abMonat) })}
                      wert={<Betrag cent={v.betrag} />}
                      weiter={t("neu.entfernen")}
                      onKlick={() => setFalsch(v)}
                    />
                  ))}
                </Liste>
              </Block>
            )}
            {b.ziele.length > 1 && (
              <Block titel={t("neu.ruecklagen.ziele")}>
                <Liste>
                  {[...b.ziele].reverse().map((z) => (
                    <Zeile
                      key={z.abMonat}
                      name={t("neu.ruecklagen.abMonat", { monat: monat.mitJahr(z.abMonat) })}
                      klein={t("neu.ruecklagen.zielBis", { monat: monat.mitJahr(z.bis) })}
                      wert={<Betrag cent={z.ziel} />}
                    />
                  ))}
                </Liste>
              </Block>
            )}
            {selten}
          </>
        }
      >
        {mitZiel && (
          <>
            <Betragsfeld name={t("neu.ruecklagen.ziel")} cent={werte.ziel} onAendern={(c) => aendern("ziel", c)} pflicht />
            <Zielmonatsfeld name={t("neu.ruecklagen.bisWann")} wert={werte.bis} onAendern={(w) => aendern("bis", w)} />
            {plan && (
              <p className="n-leise">
                {t(`neu.ruecklagen.${plan.jeMonat === 0 ? "vorschauFertig" : plan.bleibt === 0 ? "vorschauNichts" : "vorschau"}`, {
                  bleibt: geld.formatMitSymbol(plan.bleibt),
                  monat: monat.mitJahr(werte.abMonat),
                  betrag: geld.formatMitSymbol(plan.jeMonat),
                })}
                {plan.heute !== b.zurueckgelegt && !b.beginnt && ` ${t("neu.ruecklagen.vorschauHeute", { betrag: geld.formatMitSymbol(plan.heute), statt: geld.formatMitSymbol(b.zurueckgelegt) })}`}
              </p>
            )}
            {spaeteresZiel && <p className="n-leise">{t("neu.ruecklagen.faelltWeg", { monat: monat.mitJahr(spaeteresZiel.abMonat) })}</p>}
            {neuesZiel && seitBeginn && seitBeginn.heute !== vorher && (
              <p className="n-leise">
                {t("neu.ruecklagen.neuGerechnet", { monat: monat.mitJahr(b.beginn), betrag: geld.formatMitSymbol(seitBeginn.heute), statt: geld.formatMitSymbol(vorher) })}
              </p>
            )}
          </>
        )}
        {fest && <Betragsfeld name={t("neu.ruecklagen.jeMonat")} cent={werte.cent} onAendern={(c) => aendern("cent", c)} pflicht />}
      </Formular>
      {falsch && (
        <Rueckfrage
          titel={t("neu.ruecklagen.betragEntfernen")}
          knopf={t("neu.entfernen")}
          onTun={() => ruecklageRateLoeschen(b.id, falsch.abMonat)}
          onFertig={() => setFalsch(null)}
          onSchliessen={() => setFalsch(null)}
        >
          <BetragFolge betraege={b.betraege} weg={falsch} />
        </Rueckfrage>
      )}
    </>
  );
}

/** Was gilt, wenn dieser Eintrag weg ist: der davor, oder bis zum nächsten gar nichts. */
function BetragFolge({ betraege, weg }: { betraege: readonly Rate[]; weg: Rate }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const i = betraege.findIndex((v) => v.abMonat === weg.abMonat);
  const davor = betraege[i - 1];
  const naechster = betraege[i + 1];
  return (
    <p>
      {davor
        ? t("neu.ruecklagen.folge.davor", { monat: monat.mitJahr(weg.abMonat), statt: geld.formatMitSymbol(weg.betrag), betrag: geld.formatMitSymbol(davor.betrag) })
        : naechster && t("neu.ruecklagen.folge.erster", { monat: monat.mitJahr(naechster.abMonat) })}
    </p>
  );
}

/** Der Kauf ist getan, der Urlaub vorbei: was übrig ist, wird frei, und danach beginnt sie von vorn oder ist erledigt. */
function Abschliessen({ b, onSchliessen, onNeu, onBeendet }: { b: Ruecklageblatt; onSchliessen: () => void; onNeu: () => void; onBeendet: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const mitZiel = b.art === "ziel" && !!b.ziel;
  const [am, setAm] = useState(heute());
  const [folge, setFolge] = useState<"neu" | "ende">(b.ziel ? "neu" : "ende");
  const [ziel, setZiel] = useState<number | null>(b.ziel?.betrag ?? null);
  const { wert: v } = useNachladen(am ? () => abschlussvorschau(b.id, am) : null, [b.id, am]);
  const speichern = async () => {
    if (folge === "neu" && mitZiel && !ziel) return t("neu.keinBetrag");
    await ruecklageAbschliessen(b.id, { datum: am, folge, ...(folge === "neu" && mitZiel && ziel ? { ziel } : {}) }, heute());
    (folge === "neu" ? onNeu : onBeendet)();
  };
  return (
    <Blatt titel={t("neu.ruecklagen.abschluss.titel", { name: b.name })} onSchliessen={onSchliessen}>
      <Formular
        knopf={t("neu.ruecklagen.abschliessen")}
        onSpeichern={speichern}
        satz={t("neu.ruecklagen.abschluss.zum", { datum: am ? datum.mitJahr(am) : "" })}
        annahmen={<Datumfeld name={t("neu.ruecklagen.abschluss.tag")} wert={am} onAendern={setAm} />}
      >
        {v && <p>{v.ungedeckt > 0 ? t("neu.ruecklagen.abschluss.minus", { betrag: geld.formatMitSymbol(v.ungedeckt) }) : v.frei > 0 ? t("neu.ruecklagen.abschluss.frei", { betrag: geld.formatMitSymbol(v.frei) }) : t("neu.ruecklagen.abschluss.nichts")}</p>}
        <Wahlfeld
          name={t("neu.ruecklagen.abschluss.danach")}
          wert={folge}
          onAendern={(w) => setFolge(w as "neu" | "ende")}
          optionen={(["neu", "ende"] as const).map((f) => ({ wert: f, text: t(`neu.ruecklagen.abschluss.${f}`) }))}
        />
        {folge === "neu" && mitZiel && <Betragsfeld name={t("neu.ruecklagen.abschluss.neuesZiel")} cent={ziel} onAendern={setZiel} pflicht />}
        {folge === "neu" && b.art === "wertverlust" && <p className="n-leise">{t("neu.ruecklagen.abschluss.neueSache")}</p>}
      </Formular>
    </Blatt>
  );
}
