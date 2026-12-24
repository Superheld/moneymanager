// Eine Buchung auf mehrere Kategorien aufteilen. Der erste Teil bekommt, was übrig bleibt: so geht
// die Summe immer auf, und niemand rechnet im Kopf.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Buchungsbearbeitung, Cent, Kategorie } from "../../../../application";
import { offenerRest } from "../../../../application/buchung/buchungSplitten";
import { buchungAufteilen, buchungsaufteilungAufheben, buchungsbearbeitung } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Blatt } from "./Blatt";
import { mitKategorien } from "./Buchungsfelder";
import { Aufklapper } from "./Bedienung";
import { Betragsfeld, Formular, Textfeld } from "./Formular";
import { HAENGT_AN_ALLEM, useFrisch } from "./frisch";
import { Kategorienfeld } from "./Kategorienwahl";
import { Knopf } from "./Knopf";
import { Block } from "./Liste";
import { Klage, useSchreiben } from "./Schreiben";
import { Geladenes } from "./Zustaende";

export function BuchungAufteilen({ id, onSchliessen }: { id: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => mitKategorien(buchungsbearbeitung(id)), id, HAENGT_AN_ALLEM);
  return (
    <Blatt titel={t("neu.buchung.aufteilen")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ da, kategorien }) => (da ? <Eingabe b={da} kategorien={kategorien} onFertig={onSchliessen} /> : <p>{t("neu.buchung.weg")}</p>)}
      </Geladenes>
    </Blatt>
  );
}

interface Teil {
  /** Bleibt am Teil, wenn einer davor wegfällt. */
  readonly nr: number;
  readonly kategorieId: string | null;
  readonly cent: Cent | null;
  readonly notiz?: string;
}

function Eingabe({ b, kategorien, onFertig }: { b: Buchungsbearbeitung; kategorien: readonly Kategorie[]; onFertig: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const [teile, setTeile] = useState<readonly Teil[]>(
    () => b.teile?.map((x, nr) => ({ nr, kategorieId: x.kategorieId, cent: Math.abs(x.betrag), notiz: x.notiz })) ?? [{ nr: 0, kategorieId: b.kategorieId ?? null, cent: null }, { nr: 1, kategorieId: null, cent: null }],
  );
  const aufheben = useSchreiben();
  const [erster, ...weitere] = teile;
  const rest = offenerRest(b, weitere.map((x) => ({ kategorieId: "", betrag: x.cent ?? 0 })));
  const aendern = (nr: number, neu: Partial<Teil>) => setTeile((alle) => alle.map((x) => (x.nr === nr ? { ...x, ...neu } : x)));

  const speichern = async () => {
    if (weitere.some((x) => !x.cent)) return t("neu.keinBetrag");
    if (rest <= 0) return t("neu.buchung.teileZuViel", { betrag: geld.formatMitSymbol(Math.abs(b.betrag)) });
    if (teile.some((x) => !x.kategorieId)) return t("neu.buchung.teilOhneKategorie");
    await buchungAufteilen(b.id, teile.map((x) => ({ kategorieId: x.kategorieId ?? "", betrag: x.nr === erster.nr ? rest : (x.cent ?? 0), ...(x.notiz?.trim() ? { notiz: x.notiz.trim() } : {}) })));
    onFertig();
  };
  const kategorie = (x: Teil) => <Kategorienfeld name={t("neu.buchung.kategorie")} kategorien={kategorien} wert={x.kategorieId} betrag={b.betrag} onAendern={(k) => aendern(x.nr, { kategorieId: k })} />;
  // Steht schon eine da, ist sie zu sehen; sonst liegt das Feld hinter einer Zeile.
  const notiz = (x: Teil) => {
    const feld = <Textfeld name={t("neu.buchung.teilNotiz")} wert={x.notiz ?? ""} onAendern={(w) => aendern(x.nr, { notiz: w })} hoechstens={120} />;
    return b.teile?.[x.nr]?.notiz ? feld : <Aufklapper text={t("neu.buchung.teilNotizDazu")}>{feld}</Aufklapper>;
  };

  return (
    <>
      <Formular onSpeichern={speichern}>
        {weitere.map((x, i) => (
          <Block key={x.nr} titel={t("neu.buchung.teil", { nr: i + 1 })}>
            <Betragsfeld name={t("neu.buchung.davon")} cent={x.cent} onAendern={(cent) => aendern(x.nr, { cent })} pflicht />
            {kategorie(x)}
            {notiz(x)}
            {weitere.length > 1 && (
              <Knopf zweit onKlick={() => setTeile(teile.filter((y) => y.nr !== x.nr))}>
                {t("neu.buchung.teilWeg", { nr: i + 1 })}
              </Knopf>
            )}
          </Block>
        ))}
        <Knopf zweit onKlick={() => setTeile([...teile, { nr: Math.max(...teile.map((x) => x.nr)) + 1, kategorieId: null, cent: null }])}>
          {t("neu.buchung.nochEinTeil")}
        </Knopf>
        <Block titel={t("neu.buchung.rest", { betrag: geld.formatMitSymbol(Math.max(0, rest)) })}>
          {kategorie(erster)}
          {notiz(erster)}
        </Block>
      </Formular>
      {b.teile && (
        <>
          <Klage fehler={aufheben.fehler} />
          <Knopf zweit gesperrt={aufheben.laeuft} onKlick={async () => void ((await aufheben.schreiben(() => buchungsaufteilungAufheben(b.id))) && onFertig())}>
            {t("neu.buchung.nichtAufteilen")}
          </Knopf>
        </>
      )}
    </>
  );
}
