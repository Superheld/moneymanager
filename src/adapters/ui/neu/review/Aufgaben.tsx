// „Zu erledigen": was auf eine Antwort wartet, über alle Konten.
//
// Eine Buchung hier zählt trotzdem schon in der Kategorie, die daneben steht; abhaken heisst
// „stimmt so".

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AUFGABENSEITE_HOECHSTENS, betrifft, type Aufgabensicht, type Aufgabenzeile, type DoppelteAufgabe } from "../../../../application";
import { aufgaben, dublettenFreigeben, vorschauBetrieb } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { Abhakliste } from "../bausteine/Abhakliste";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { DoppelteBlatt } from "../bausteine/DoppelteBlatt";
import { HAENGT_AN_ALLEM, inSeiten, useFrisch } from "../bausteine/frisch";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag } from "../bausteine/Zahlen";
import { Fehlgeschlagen, Laedt, Leer } from "../bausteine/Zustaende";
import { AbrufBlatt } from "../fints/AbrufBlatt";
import { DateiEinlesen } from "../import/DateiEinlesen";
import { Eingelesen } from "./Eingelesen";

/** Die Sicht als Liste, die seitenweise wächst: geblättert wird nur in den Buchungen. */
interface Seite {
  readonly treffer: number;
  readonly zeilen: readonly Aufgabenzeile[];
  readonly sicht: Aufgabensicht;
}

async function seiteHolen(seite: { ab: number; anzahl: number }): Promise<Seite> {
  const sicht = await aufgaben(seite);
  return { treffer: sicht.buchungen.treffer, zeilen: sicht.buchungen.zeilen, sicht };
}

export function Aufgaben() {
  const { t } = useTranslation();
  const liste = useSeitenweise<Aufgabenzeile, Seite>((seite) => inSeiten(seiteHolen, seite, AUFGABENSEITE_HOECHSTENS), {
    schluessel: "aufgaben",
    filter: [],
    anzahl: AUFGABENSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });
  const [offen, setOffen] = useState<Buchungswahl | null>(null);

  const s = liste.stand;
  return (
    <>
      {!s ? (
        liste.laedt ? (
          <Laedt />
        ) : (
          <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />
        )
      ) : s.sicht.anzahl === 0 ? (
        <>
          <Leer titel={t("neu.aufgaben.fertig")}>{t("neu.aufgaben.fertigText")}</Leer>
          <Hereinholen />
        </>
      ) : (
        <>
          {s.treffer > 0 && (
            <Block titel={t("neu.aufgaben.buchungen", { count: s.treffer })}>
              <Abhakliste zeilen={s.zeilen} treffer={s.treffer} onAnsehen={(z) => setOffen({ id: z.id, name: z.name })} />
              <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
            </Block>
          )}
          {s.sicht.doppelte.treffer > 0 && <Doppelte doppelte={s.sicht.doppelte} />}
        </>
      )}
      {/* Steht auch da, wenn sonst nichts zu tun ist: Weggelegtes findet man nur hier wieder. */}
      {s && <Eingelesen />}
      {s && s.sicht.anzahl > 0 && <Hereinholen />}
      {offen && <BuchungBlatt buchung={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

/** Wo Neues herkommt: von der Bank oder aus einer Datei. */
function Hereinholen() {
  const { t } = useTranslation();
  const [offen, setOffen] = useState<"bank" | "datei" | null>(null);
  const zu = () => setOffen(null);
  return (
    <>
      <Knopfreihe>
        {!vorschauBetrieb() && (
          <Knopf zweit onKlick={() => setOffen("bank")}>
            {t("neu.bank.abrufen")}
          </Knopf>
        )}
        <Knopf zweit onKlick={() => setOffen("datei")}>
          {t("neu.einlesen.titel")}
        </Knopf>
      </Knopfreihe>
      {offen === "bank" && <AbrufBlatt onSchliessen={zu} />}
      {offen === "datei" && <DateiEinlesen onSchliessen={zu} />}
    </>
  );
}

function Doppelte({ doppelte }: { doppelte: Aufgabensicht["doppelte"] }) {
  const { t } = useTranslation();
  const [offen, setOffen] = useState<DoppelteAufgabe | null>(null);
  const rest = doppelte.treffer - doppelte.paare.length;
  return (
    <Block titel={t("neu.aufgaben.doppelt")}>
      <p className="n-leise">{t("neu.aufgaben.doppeltText")}</p>
      <Liste>
        {doppelte.paare.map((p) => (
          <Paar key={p.zeilen.map((z) => z.id).join(" ")} p={p} onVergleichen={() => setOffen(p)} />
        ))}
      </Liste>
      {rest > 0 && <p className="n-leise">{t("neu.aufgaben.doppeltRest", { count: rest })}</p>}
      {offen && <DoppelteBlatt ids={offen.zeilen.map((z) => z.id)} onSchliessen={() => setOffen(null)} />}
    </Block>
  );
}

function Paar({ p, onVergleichen }: { p: DoppelteAufgabe; onVergleichen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const name = useBuchungsname();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [a, b] = p.zeilen;
  return (
    <Zeile
      name={<b>{name(b.name || a.name)}</b>}
      klein={p.zeilen.map((z) => (
        <span className="n-eigene-zeile" key={z.id}>
          {datum.mitJahr(z.datum)}, {z.kontoName}
        </span>
      ))}
      wert={<Betrag cent={b.betrag} vorzeichen />}
      wertKlein={t("neu.aufgaben.zweimal")}
      aktionen={
        <>
          <Knopfreihe>
            <Knopf amOrt gesperrt={laeuft} onKlick={() => void schreiben(() => dublettenFreigeben(a.umsatzId, b.umsatzId))}>
              {t("neu.aufgaben.esSindZwei")}
            </Knopf>
            <Knopf zweit onKlick={onVergleichen}>
              {t("neu.aufgaben.vergleichen")}
            </Knopf>
          </Knopfreihe>
          <Klage fehler={fehler} />
        </>
      }
    />
  );
}

/** Die Zahl neben „Zu erledigen" in der Navigation und in „Mehr". Bei null steht nichts da. */
export function AufgabenMarke() {
  const { stand } = useFrisch(async () => (await aufgaben({ ab: 0, anzahl: 1 })).anzahl, "marke", HAENGT_AN_ALLEM);
  return stand.wert ? <span className="n-marke">{stand.wert}</span> : null;
}
