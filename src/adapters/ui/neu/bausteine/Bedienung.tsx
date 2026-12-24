// Kleine Bedienteile einer Seite: Auswahlknöpfe, Monat blättern, Hinweiszeile, Aufklapper.
// Mechanik jeweils von Base UI, Aussehen in `neu.css`.

import { Button } from "@base-ui/react/button";
import { Collapsible } from "@base-ui/react/collapsible";
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Auswahl } from "../../bausteine/Auswahl";
import { useAngefasst } from "./angefasst";
import { useOeffner } from "./blattwechsel";
import { Rundknopf } from "./Knopf";

/** Ein Konto wählen, eine Liste filtern: genau einer ist gewählt. */
export function Wahlknoepfe<W extends string>({
  name,
  optionen,
  wert,
  onWahl,
  gesperrt = false,
}: {
  /** Die Frage, die die Knöpfe beantworten: der Name der Gruppe. */
  name: string;
  optionen: readonly { readonly wert: W; readonly text: string }[];
  wert: W;
  onWahl: (wert: W) => void;
  gesperrt?: boolean;
}) {
  const angefasst = useAngefasst();
  return (
    <ToggleGroup
      className="n-wahl"
      aria-label={name}
      disabled={gesperrt}
      value={[wert]}
      onValueChange={(neu) => {
        const w = neu[0] as W | undefined;
        if (w === undefined || w === wert) return;
        angefasst();
        onWahl(w);
      }}
    >
      {optionen.map((o) => (
        <Toggle key={o.wert} value={o.wert}>
          {o.text}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

/** Bis zu so vielen stehen alle als Knöpfe da, darüber eine Liste zum Aufklappen. */
const ALS_KNOEPFE = 4;

/** Eines von so vielen wählen, wie es eben gibt (Konten): wenige als Knöpfe, viele als Liste. */
export function Sachwahl<W extends string>({
  immerListe = false,
  ...wahl
}: {
  name: string;
  optionen: readonly { readonly wert: W; readonly text: string }[];
  wert: W;
  onWahl: (wert: W) => void;
  /** Wo der Platz dem gehört, was darunter steht. */
  immerListe?: boolean;
}) {
  if (wahl.optionen.length <= ALS_KNOEPFE && !immerListe) return <Wahlknoepfe {...wahl} />;
  return (
    <div className="n-feld">
      <Auswahl ariaLabel={wahl.name} wert={wahl.wert} optionen={wahl.optionen} aufAenderung={(w) => wahl.onWahl(w as W)} />
    </div>
  );
}

/**
 * Einen Monat (oder ein Jahr) vor und zurück. Ohne `onZurueck` bzw. `onWeiter` ist der Pfeil
 * gesperrt und bleibt stehen: verschwände er, spränge der andere unter dem Finger weg.
 */
export function Blaettern({ text, onZurueck, onWeiter }: { text: string; onZurueck?: () => void; onWeiter?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="n-blaettern">
      <Rundknopf name={t("neu.zurueck")} onKlick={onZurueck} gesperrt={!onZurueck}>
        ‹
      </Rundknopf>
      <b aria-live="polite">{text}</b>
      <Rundknopf name={t("neu.weiter")} onKlick={onWeiter} gesperrt={!onWeiter}>
        ›
      </Rundknopf>
    </div>
  );
}

/** Die farbige Zeile, die auf etwas zeigt: „5 Sachen zu erledigen", rechts „Ansehen". */
export function Hinweis({ children, weiter, onKlick }: { children: ReactNode; weiter?: ReactNode; onKlick: () => void }) {
  const { t } = useTranslation();
  const { offen, oeffnen } = useOeffner();
  return (
    <Button type="button" className="n-hinweis" aria-current={offen || undefined} onClick={(e) => oeffnen(onKlick, e.currentTarget)}>
      <span>{children}</span>
      <span className="n-weiter">{weiter ?? t("neu.ansehen")}</span>
    </Button>
  );
}

/** Was selten gebraucht wird, hinter einer Zeile, die sagt, was darunter steht. */
export function Aufklapper({
  text,
  aktion,
  children,
}: {
  /** Vorgabe „Selten gebraucht"; besser ein Satz, der den Inhalt nennt. */
  text?: ReactNode;
  /** Das Wort rechts, solange zu ist. Vorgabe „Zeigen". */
  aktion?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [offen, setOffen] = useState(false);
  return (
    <Collapsible.Root className="n-aufklapper" open={offen} onOpenChange={setOffen}>
      <Collapsible.Trigger className="n-aufklapper-zeile">
        <span>{text ?? t("neu.selten")}</span>
        <span className="n-weiter">{offen ? t("neu.schliessen") : (aktion ?? t("neu.zeigen"))}</span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="n-aufklapper-inhalt">{children}</Collapsible.Panel>
    </Collapsible.Root>
  );
}
