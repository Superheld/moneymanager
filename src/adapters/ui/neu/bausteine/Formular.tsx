// Formulare nach EINEM Muster: gefragt wird nur, was die App nicht wissen kann. Was sie
// annimmt, steht darunter in einem Satz mit „Ändern"; dahinter liegen dieselben Annahmen als
// Felder.
//
// Mechanik von Base UI `Form` und `Field`: beim Absenden wird jedes Feld geprüft, der Fokus
// springt ins erste, das nicht stimmt, und der Satz dazu gehört dem Feld.

import { Field } from "@base-ui/react/field";
import { Form } from "@base-ui/react/form";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Cent } from "../../../../application";
import { Auswahl, type AuswahlOption } from "../../bausteine/Auswahl";
import { Datumsfeld } from "../../bausteine/Datumsfeld";
import { fehlerNachricht, useGeld, type Geld } from "../../bausteine/einstellungenKontext";
import { useTouch } from "../../bausteine/useTouch";
import { vorzeichenAbspalten, type Richtung } from "../../bausteine/vorzeichen";
import { Angefasst, useAngefasst } from "./angefasst";
import { Aufklapper } from "./Bedienung";
import { useUngespeichert } from "./blattwechsel";
import { Knopf } from "./Knopf";
import { Rueckfrage } from "./Rueckfrage";

export function Formular({
  children,
  satz,
  annahmen,
  knopf,
  onSpeichern,
}: {
  /** Die Felder, nach denen gefragt wird. */
  children: ReactNode;
  /** Was die App annimmt, als ein Satz: „Jeden Monat neu, vom Girokonto". */
  satz?: string;
  /** Dieselben Annahmen als Felder, hinter „Ändern". Ohne sie steht nur der Satz da. */
  annahmen?: ReactNode;
  /** Beschriftung des Knopfs, Vorgabe „Speichern". */
  knopf?: string;
  /** Schreibt. Ein zurückgegebener Satz ist die Absage und steht über dem Knopf, ein geworfener Fehler ebenso. */
  onSpeichern: () => Promise<string | void> | string | void;
}) {
  const { t } = useTranslation();
  const [klage, setKlage] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  // Der Zustand allein reicht nicht: ein zweites Tippen im selben Augenblick sieht ihn noch
  // nicht und schriebe über die Leitung zweimal.
  const gesperrt = useRef(false);
  // Was jemand links angetippt hat, während hier schon etwas eingegeben war.
  const [danach, setDanach] = useState<(() => void) | null>(null);
  const touch = useTouch();
  const feld = useRef<HTMLElement | null>(null);
  const { angefasst, erledigt } = useUngespeichert((tun) => {
    // Wer beim Formular bleibt, macht dort weiter, wo er war. Mit dem Finger im Blatt und nicht
    // im Feld: das holte die Bildschirmtastatur.
    (touch ? feld.current?.closest<HTMLElement>(".n-blatt") : feld.current)?.focus({ preventScroll: true });
    setDanach(() => tun);
  });

  async function absenden() {
    if (gesperrt.current) return;
    gesperrt.current = true;
    setLaeuft(true);
    setKlage(null);
    try {
      const absage = (await onSpeichern()) || null;
      setKlage(absage);
      if (!absage) erledigt();
    } catch (e) {
      setKlage(fehlerNachricht(t, e));
    } finally {
      gesperrt.current = false;
      setLaeuft(false);
    }
  }

  // Er wird aus Bausteinen zusammengesetzt („monatlich, vom …"), steht aber als Satz da.
  const alsSatz = satz && satz.charAt(0).toLocaleUpperCase() + satz.slice(1);

  return (
    <Angefasst value={angefasst}>
      <Form className="n-formular" onFormSubmit={() => void absenden()} onInput={() => setKlage(null)} onFocus={(e) => (feld.current = e.target)}>
        {children}
        {annahmen ? (
          <Aufklapper text={alsSatz} aktion={t("neu.aendern")}>
            {annahmen}
          </Aufklapper>
        ) : (
          alsSatz && <p className="n-leise">{alsSatz}</p>
        )}
        {klage && (
          <p className="n-falsch" role="alert">
            {klage}
          </p>
        )}
        <Knopf absenden gesperrt={laeuft}>
          {knopf ?? t("neu.speichern")}
        </Knopf>
      </Form>
      {danach && (
        <Rueckfrage titel={t("neu.verwerfen.titel")} knopf={t("neu.verwerfen.knopf")} onTun={async () => {}} onFertig={danach} onSchliessen={() => setDanach(null)}>
          <p>{t("neu.verwerfen.text")}</p>
        </Rueckfrage>
      )}
    </Angefasst>
  );
}

/**
 * Annahmen, die der App gehören, bis jemand sie anfasst: `geraten` darf sich mit jeder
 * Eingabe ändern (aus dem Namen folgt der Rhythmus), ein geändertes Feld bleibt, wie es ist.
 */
export function useAnnahmen<T extends object>(geraten: T): { werte: T; aendern: <K extends keyof T>(feld: K, wert: T[K]) => void } {
  const [beruehrt, setBeruehrt] = useState<Partial<T>>({});
  return {
    werte: { ...geraten, ...beruehrt },
    aendern: (feld, wert) => setBeruehrt((v) => ({ ...v, [feld]: wert })),
  };
}

interface Feldangaben {
  readonly name: string;
  /** Leer geht nicht. */
  readonly pflicht?: boolean;
  readonly hinweis?: ReactNode;
}

function Schreibfeld({
  name,
  pflicht = false,
  hinweis,
  text,
  onText,
  onVerlassen,
  pruefen,
  platzhalter,
  tastatur,
  hoechstens,
  vorschlaege,
  geheim = false,
}: Feldangaben & {
  text: string;
  onText: (text: string) => void;
  onVerlassen?: () => void;
  /** Der Satz, warum es so nicht geht; `null`, wenn es stimmt. Leeres prüft `pflicht`. */
  pruefen?: (text: string) => string | null;
  platzhalter?: string;
  tastatur?: "decimal" | "numeric";
  hoechstens?: number;
  vorschlaege?: readonly string[];
  /** Zu sehen sind nur Punkte. */
  geheim?: boolean;
}) {
  const { t } = useTranslation();
  const angefasst = useAngefasst();
  const liste = useId();
  const stimmt = (wert: unknown) => {
    const w = String(wert ?? "");
    if (!w.trim()) return pflicht ? t("neu.fehlt") : null;
    return pruefen?.(w) ?? null;
  };
  return (
    <Field.Root className="n-feld" validate={stimmt}>
      <Field.Label className="n-feld-name">{name}</Field.Label>
      <Field.Control
        value={text}
        onValueChange={(w) => {
          angefasst();
          onText(String(w));
        }}
        onBlur={onVerlassen}
        aria-required={pflicht || undefined}
        placeholder={platzhalter}
        inputMode={tastatur}
        maxLength={hoechstens}
        list={vorschlaege ? liste : undefined}
        autoComplete="off"
        {...(geheim ? { type: "password", autoCapitalize: "off", spellCheck: false } : {})}
      />
      {vorschlaege && (
        <datalist id={liste}>
          {vorschlaege.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      )}
      {hinweis && <Field.Description className="n-leise">{hinweis}</Field.Description>}
      <Field.Error className="n-falsch" />
    </Field.Root>
  );
}

export function Textfeld({
  wert,
  onAendern,
  nurZiffern = false,
  ...rest
}: Feldangaben & {
  wert: string;
  onAendern: (wert: string) => void;
  platzhalter?: string;
  /** Eine ganze Zahl (Monate, Jahre): Zifferntastatur, und anderes wird abgewiesen. */
  nurZiffern?: boolean;
  hoechstens?: number;
  /** Zum Antippen vorgeschlagen; frei schreiben geht trotzdem. */
  vorschlaege?: readonly string[];
}) {
  const { t } = useTranslation();
  return (
    <Schreibfeld
      {...rest}
      text={wert}
      onText={onAendern}
      tastatur={nurZiffern ? "numeric" : undefined}
      pruefen={nurZiffern ? (w) => (/^\d+$/.test(w.trim()) ? null : t("neu.ganzeZahl")) : undefined}
    />
  );
}

/** Eine Passphrase. Sie lebt nur im Zustand dessen, der fragt, und geht mit seinem Blatt. */
export function Geheimfeld({ wert, onAendern, ...rest }: Feldangaben & { wert: string; onAendern: (wert: string) => void }) {
  return <Schreibfeld {...rest} pflicht geheim text={wert} onText={onAendern} />;
}

/**
 * „1.200“ ist im Deutschen zwölfhundert. `parseBetrag` liest 1,20, weil dort der letzte
 * Trenner immer das Komma ist: ein Import kennt die Schreibweise der Datei nicht. Hier hat
 * der Haushalt sie eingestellt, also gelten saubere Dreiergruppen SEINES Tausenderzeichens
 * als Tausender. Alles andere („1.20“, „1.200,50“, „0.500“) liest `parseBetrag` wie bisher.
 */
export function betragLesen(text: string, geld: Pick<Geld, "locale" | "parse">): Cent | null {
  const teile = new Intl.NumberFormat(geld.locale).formatToParts(1234567.5);
  const teil = (art: string) => teile.find((t) => t.type === art)?.value ?? "";
  // Österreich gruppiert mit einem Leerzeichen, getippt wird dort trotzdem der Punkt.
  const gruppe = /\s/.test(teil("group")) && teil("decimal") === "," ? "." : teil("group");
  if (gruppe !== "." && gruppe !== ",") return geld.parse(text);
  const sauber = new RegExp(`^[^\\d.,]*[1-9]\\d{0,2}(\\${gruppe}\\d{3})+[^\\d.,]*$`).test(text);
  return geld.parse(sauber ? text.split(gruppe).join("") : text);
}

/** Ein Betrag: hinein und hinaus gehen Cent, getippt wird in der Schreibweise des Haushalts. */
export function Betragsfeld({
  name,
  cent,
  onAendern,
  onRichtung,
  ...rest
}: Feldangaben & {
  cent: Cent | null;
  onAendern: (cent: Cent | null) => void;
  /** Daneben steht, ob Geld ab- oder zufloss: ein getipptes Vorzeichen geht dorthin statt ins Feld. */
  onRichtung?: (richtung: Richtung) => void;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const [text, setText] = useState(cent === null ? "" : geld.format(cent));
  // Kommt der Wert von aussen neu (die App schlägt einen Betrag vor), zieht das Feld nach;
  // solange es selbst die Quelle ist, bleibt stehen, was getippt wurde.
  useEffect(() => {
    setText((da) => (betragLesen(da, geld) === cent ? da : cent === null ? "" : geld.format(cent)));
  }, [cent, geld]);
  return (
    <Schreibfeld
      {...rest}
      name={t("neu.inWaehrung", { name, symbol: geld.symbol })}
      text={text}
      tastatur="decimal"
      onText={(getippt) => {
        const { rest: ohne, richtung } = vorzeichenAbspalten(getippt);
        const neu = onRichtung ? ohne : getippt;
        if (onRichtung && richtung) onRichtung(richtung);
        setText(neu);
        onAendern(betragLesen(neu, geld));
      }}
      // Beim Verlassen steht da, was verstanden wurde: das soll man sehen, bevor man speichert.
      onVerlassen={() => {
        const gelesen = betragLesen(text, geld);
        if (gelesen !== null) setText(geld.format(gelesen));
      }}
      pruefen={(w) => (betragLesen(w, geld) === null ? t("neu.keinBetrag") : null)}
    />
  );
}

/** „2,5" oder „2.5" als Basispunkte; ein Minus ist hier immer ein Versehen. */
function prozentLesen(text: string): number | null {
  const t = text.replace("%", "").trim().replace(",", ".");
  return /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 100) : null;
}

/** Ein Prozentsatz: hinein und hinaus gehen Basispunkte (250 = 2,5 %). */
export function Prozentfeld({ name, bp, onAendern, ...rest }: Feldangaben & { bp: number | null; onAendern: (bp: number | null) => void }) {
  const { t } = useTranslation();
  const { locale } = useGeld();
  const form = (wert: number | null) => (wert === null ? "" : (wert / 100).toLocaleString(locale, { maximumFractionDigits: 2 }));
  const [text, setText] = useState(form(bp));
  // Wie beim Betrag: was von aussen neu kommt, zieht das Feld nach, was getippt wird, bleibt.
  useEffect(() => {
    setText((da) => (prozentLesen(da) === bp ? da : form(bp)));
  }, [bp, locale]);
  return (
    <Schreibfeld
      {...rest}
      name={t("neu.inWaehrung", { name, symbol: "%" })}
      text={text}
      tastatur="decimal"
      onText={(neu) => {
        setText(neu);
        onAendern(prozentLesen(neu));
      }}
      pruefen={(w) => (prozentLesen(w) === null ? t("neu.keineZahl") : null)}
    />
  );
}

/** Eine Wahl aus einer Liste, auf dem vorhandenen Baustein `Auswahl`. */
export function Wahlfeld({ name, wert, optionen, onAendern }: { name: string; wert: string; optionen: readonly AuswahlOption[]; onAendern: (wert: string) => void }) {
  const angefasst = useAngefasst();
  return (
    <div className="n-feld">
      <span className="n-feld-name">{name}</span>
      <Auswahl
        ariaLabel={name}
        wert={wert}
        optionen={optionen}
        aufAenderung={(w) => {
          angefasst();
          onAendern(w);
        }}
      />
    </div>
  );
}

/** Ein Datum (ISO oder leer), auf dem vorhandenen Baustein `Datumsfeld`. */
export function Datumfeld({ name, wert, onAendern }: { name: string; wert: string; onAendern: (iso: string) => void }) {
  const angefasst = useAngefasst();
  return (
    <div className="n-feld">
      <span className="n-feld-name">{name}</span>
      <Datumsfeld
        ariaLabel={name}
        wert={wert}
        aufAenderung={(iso) => {
          angefasst();
          onAendern(iso);
        }}
      />
    </div>
  );
}
