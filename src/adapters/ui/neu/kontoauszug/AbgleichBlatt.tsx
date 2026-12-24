// Kontostand abgleichen: was die Buchungen ergeben gegen das, was die Bank gemeldet oder jemand
// gezählt hat. Zwei Handlungen, die ähnlich aussehen und Verschiedenes tun:
//
// - **Zählen und festhalten** ist eine Beobachtung („so viel lag an dem Tag da") und ändert nichts.
// - **Angleichen** verschiebt den Anfangsbestand, und mit ihm jeden früheren Stand. Richtig ist das
//   nur für das, was vor der ersten Buchung war; deshalb stehen die Zahlen und die Folge davor.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Kontoabgleich } from "../../../../application";
import { anfangsbestandAbgleichen, kontoabgleich, kontostandFesthalten } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Datumfeld, Formular } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";

export function useAbgleich(kontoId: string | null) {
  return useFrisch(kontoId === null ? null : async () => ({ a: await kontoabgleich(kontoId) }), `abgleich ${kontoId}`, {
    buchungen: { konten: kontoId === null ? [] : [kontoId], ab: "lage" },
    bereiche: ["konten", "fints"],
  });
}

export function AbgleichBlatt({ kontoId, onSchliessen }: { kontoId: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useAbgleich(kontoId);
  return (
    <Blatt titel={t("neu.abgleich.titel")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ a }) => (a ? <Inhalt a={a} /> : <p>{t("neu.konten.weg")}</p>)}
      </Geladenes>
    </Blatt>
  );
}

function Inhalt({ a }: { a: Kontoabgleich }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const [offen, setOffen] = useState<"zaehlen" | "angleichen" | null>(null);
  const zu = () => setOffen(null);
  const j = a.juengster;
  return (
    <>
      {j && a.abweichung !== undefined && (
        <GrosseZahl
          ueber={a.name}
          wert={a.abweichung === 0 ? t("neu.abgleich.stimmt") : <Betrag cent={a.abweichung} vorzeichen />}
          unter={a.abweichung === 0 ? undefined : t(a.abweichung > 0 ? "neu.abgleich.mehrDa" : "neu.abgleich.wenigerDa")}
        />
      )}
      <Liste>
        {j && <Zeile name={t(j.herkunft === "bank" ? "neu.abgleich.bankMeldet" : "neu.abgleich.gezaehlt")} klein={datum.mitJahr(j.datum)} wert={<Betrag cent={j.betrag} />} />}
        {/* An demselben Tag: was danach gebucht wurde, gehört nicht in den Vergleich. */}
        {j && a.abweichung !== undefined && <Zeile name={t("neu.abgleich.buchungenErgeben")} klein={datum.mitJahr(j.datum)} wert={<Betrag cent={j.betrag - a.abweichung} />} />}
        <Zeile name={t("neu.abgleich.inDerApp")} wert={<Betrag cent={a.gerechnet} />} />
      </Liste>
      {!j && <p className="n-leise">{t(a.online ? "neu.abgleich.nochNichtsBank" : "neu.abgleich.nochNichts")}</p>}
      <Knopfreihe>
        {!a.online && <Knopf onKlick={() => setOffen("zaehlen")}>{t("neu.abgleich.zaehlen")}</Knopf>}
        {a.anfangsbestandVorschlag !== undefined && (
          <Knopf zweit={!a.online} onKlick={() => setOffen("angleichen")}>
            {t("neu.abgleich.angleichen")}
          </Knopf>
        )}
      </Knopfreihe>
      {a.fenster.length > 0 && (
        <Block titel={t("neu.abgleich.woran")}>
          <Liste>
            {a.fenster.map((f) => (
              <Zeile key={`${f.von} ${f.bis}`} name={t("neu.konten.vonBis", { von: datum.mitJahr(f.von), bis: datum.mitJahr(f.bis) })} wert={<Betrag cent={f.betrag} vorzeichen />} />
            ))}
          </Liste>
          {a.luecken > a.fenster.length && <p className="n-leise">{t("neu.abgleich.weitereLuecken", { count: a.luecken - a.fenster.length })}</p>}
        </Block>
      )}
      {a.stichtage.length > 1 && (
        <Aufklapper text={t("neu.abgleich.stichtage")}>
          <Liste>
            {a.stichtage.map((s) => (
              <Zeile
                key={`${s.datum} ${s.herkunft}`}
                name={datum.mitJahr(s.datum)}
                klein={t(s.herkunft === "bank" ? "neu.abgleich.vonBank" : "neu.abgleich.vonHand")}
                wert={<Betrag cent={s.gemeldet} />}
                wertKlein={s.abweichung === 0 ? t("neu.abgleich.stimmt") : <Betrag cent={s.abweichung} vorzeichen />}
              />
            ))}
          </Liste>
        </Aufklapper>
      )}
      {offen === "zaehlen" && <Zaehlen kontoId={a.kontoId} onSchliessen={zu} />}
      {offen === "angleichen" && a.anfangsbestandVorschlag !== undefined && (
        <Rueckfrage titel={t("neu.abgleich.angleichen")} knopf={t("neu.abgleich.angleichen")} onTun={() => anfangsbestandAbgleichen(a.kontoId)} onFertig={zu} onSchliessen={zu}>
          <Liste>
            <Zeile name={t("neu.abgleich.anfangBisher")} wert={<Betrag cent={a.anfangsbestand} />} />
            <Zeile name={t("neu.abgleich.anfangNeu")} wert={<Betrag cent={a.anfangsbestandVorschlag} />} />
          </Liste>
          <p>{t("neu.abgleich.angleichenText")}</p>
          {a.luecken > 0 && <p className="n-falsch">{t("neu.abgleich.angleichenLuecken", { count: a.luecken })}</p>}
        </Rueckfrage>
      )}
    </>
  );
}

function Zaehlen({ kontoId, onSchliessen }: { kontoId: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const [cent, setCent] = useState<number | null>(null);
  const [tag, setTag] = useState(heute());
  return (
    <Blatt titel={t("neu.abgleich.zaehlen")} onSchliessen={onSchliessen}>
      <Formular
        satz={tag ? t("neu.abgleich.amTag", { datum: datum.mitJahr(tag) }) : undefined}
        annahmen={<Datumfeld name={t("neu.abgleich.tag")} wert={tag} onAendern={setTag} />}
        onSpeichern={async () => {
          if (cent === null) return t("neu.keinBetrag");
          if (!tag) return t("neu.abgleich.tagFehlt");
          if (tag > heute()) return t("neu.abgleich.zukunft");
          await kontostandFesthalten({ kontoId, datum: tag, betrag: cent });
          onSchliessen();
        }}
      >
        <Betragsfeld name={t("neu.abgleich.wieViel")} cent={cent} onAendern={setCent} pflicht />
      </Formular>
    </Blatt>
  );
}
