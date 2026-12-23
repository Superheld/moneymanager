// Der Rahmen der neuen Oberfläche: Kopf, Seitenwahl, wischbare Seiten, Navigation. Er weiss
// aus der Registrierung (`bereiche.tsx`), was es gibt, und zeichnet selbst keine Zahl.
//
// Das Tor davor (Passphrase, Passkey, Serverstörung, Zeitsperre) steht in `App.tsx` und gilt
// für beide Oberflächen; wer hier ankommt, ist entsperrt.
//
// **Alle Formen sind EIN Baum** (`bausteine/form.ts`). In zwei Spalten steht die erste Seite
// links und die zweite rechts; gibt es mehr, teilen sie sich die rechte, und die Seitenwahl
// darüber nennt nur sie. Sonst ändert sich das Aussehen (`neu.css`). Zwei Renderwege verlören
// beim Drehen des Tablets jede offene Eingabe.

import { Button } from "@base-ui/react/button";
import { Tabs } from "@base-ui/react/tabs";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fensterBetrieb } from "../../dienstzugang";
import { AktualisierungKnopf } from "../bausteine/AktualisierungKnopf";
import type { ScreenId } from "../bausteine/AppShell";
import { Fehlergrenze } from "../bausteine/Fehlergrenze";
import { oberflaecheWaehlen } from "../bausteine/oberflaechenwahl";
import { BEREICHE, type Bereichseintrag, type Seiteneintrag } from "./bereiche";
import { Blatt } from "./bausteine/Blatt";
import { blattWechseln, useBlaetterOffen } from "./bausteine/blattwechsel";
import { hatLeiste, useForm, useFormAmWurzelelement, zweispaltig } from "./bausteine/form";
import { Knopf, Rundknopf } from "./bausteine/Knopf";
import { Liste, Zeile } from "./bausteine/Liste";
import { RahmenKontext, useRahmen, type BereichId, type Rahmen } from "./bausteine/rahmenKontext";
import { angabeErsetzen, gehe, useOrt, zurUebersicht } from "./bausteine/verlauf";
import { Zeichen } from "./bausteine/Zeichen";
import { BudgetBlatt } from "./budgets/BudgetBlatt";
import { VertragBlatt } from "./vertraege/VertragBlatt";
import "./neu.css";

/** Ist in einem Bereich noch nichts gebaut, steht EIN Satz da und nicht einer je Seite. */
function seitenVon(b: Bereichseintrag): readonly Seiteneintrag[] {
  return b.seiten.some((s) => s.Seite) ? b.seiten : b.seiten.slice(0, 1);
}

export function NeueOberflaeche({
  sperren,
  onAlterScreen,
  bereiche = BEREICHE,
}: {
  sperren: () => void;
  /** Stellt die alte Oberfläche auf diesen Bereich, bevor sie erscheint. */
  onAlterScreen: (screen: ScreenId) => void;
  /** Nur für Tests: eine eigene Registrierung. */
  bereiche?: readonly Bereichseintrag[];
}) {
  const { t } = useTranslation();
  const form = useForm();
  useFormAmWurzelelement(form);
  const leiste = hatLeiste(form);
  const nebeneinander = zweispaltig(form);
  // Dann steht das Blatt an der Stelle der Details (`Blatt.tsx`).
  const blattOffen = useBlaetterOffen() > 0;
  const ort = useOrt();
  const bereich = bereiche.find((b) => b.id === ort.bereich) ?? bereiche[0];
  const seiten = seitenVon(bereich);

  // Welche Seite je Bereich zuletzt offen war: wer zurückkommt, landet dort wieder.
  const [zuletzt, setZuletzt] = useState<Partial<Record<BereichId, string>>>({});
  const aktiv = seiten.find((s) => s.id === zuletzt[bereich.id]) ?? seiten[0];
  const stelle = seiten.indexOf(aktiv);
  // Was in zwei Spalten rechts steht. Abgeleitet und nicht gemerkt: wer das Tablet nur dreht,
  // steht danach wieder auf der ersten Seite.
  const rechts = stelle > 0 ? aktiv : seiten[1];
  const geteilt = nebeneinander && seiten.length > 2;
  const zuSehen = nebeneinander ? [seiten[0], ...(rechts ? [rechts] : [])] : [aktiv];
  const zurWahl = geteilt ? seiten.slice(1) : nebeneinander || seiten.length === 1 ? [] : seiten;

  // Geladen wird, was schon einmal zu sehen war. Beim Wechsel des Bereichs beginnt das neu:
  // seine Seiten werden abgebaut und holen beim nächsten Besuch den Stand von dann.
  const [besucht, setBesucht] = useState<{ bereich: BereichId; seiten: readonly string[] }>({ bereich: bereich.id, seiten: [] });
  const bisher = besucht.bereich === bereich.id ? besucht.seiten : [];
  const neue = zuSehen.map((s) => s.id).filter((id) => !bisher.includes(id));
  const geladen = [...bisher, ...neue];
  if (besucht.bereich !== bereich.id || neue.length > 0) setBesucht({ bereich: bereich.id, seiten: geladen });

  const seiteZeigen = (id: string) => setZuletzt((v) => ({ ...v, [bereich.id]: id }));

  const [mehr, setMehr] = useState(false);
  const wisch = useWischen({ bereich: bereich.id, stelle, nebeneinander, onStelle: (i) => seiten[i] && seiteZeigen(seiten[i].id) });

  const rahmen = useMemo<Rahmen>(
    () => ({
      angabe: ort.angabe,
      oeffnen: (id, ziel = {}) => {
        const { seite } = ziel;
        if (seite) setZuletzt((v) => ({ ...v, [id]: seite }));
        gehe({ bereich: id, angabe: ziel.angabe });
      },
      // Rechts stünde sonst noch ein Blatt des vorigen Kontos.
      angabeSetzen: (angabe) => blattWechseln(() => angabeErsetzen(angabe)),
      altOeffnen: (id, screen) => {
        const b = bereiche.find((x) => x.id === id);
        if (!b) return;
        onAlterScreen(screen ?? b.alt);
        gehe({ bereich: id, alt: true });
      },
      sperren,
      BudgetBlatt,
      VertragBlatt,
    }),
    [ort.angabe, bereiche, onAlterScreen, sperren],
  );

  const zurAlten = () => {
    onAlterScreen(bereich.alt);
    oberflaecheWaehlen("alt");
  };

  const imFuss = bereiche.filter((b) => b.platz === "fuss");
  const inMehr = bereiche.filter((b) => b.platz === "mehr");
  const navknopf = (b: Bereichseintrag) => {
    const hier = b.id === bereich.id;
    // Ein Bereich hinter „Mehr" hat am Handy keinen Eintrag; der Pfeil im Kopf führt von ihm
    // zur Übersicht, und die trägt so lange die Markierung.
    const vertritt = !leiste && b.id === "uebersicht" && bereich.platz === "mehr";
    return (
      <Button key={b.id} type="button" className="n-nav-eintrag" aria-current={hier ? "page" : vertritt ? "true" : undefined} onClick={(e) => blattWechseln(() => rahmen.oeffnen(b.id), e.currentTarget)}>
        <Zeichen>{b.symbol}</Zeichen>
        <span>{t(b.name)}</span>
        {leiste && b.Marke && (
          <span className="n-nav-marke">
            <b.Marke />
          </span>
        )}
      </Button>
    );
  };

  return (
    <RahmenKontext.Provider value={rahmen}>
      <Tabs.Root className="n-app" value={geteilt ? rechts.id : aktiv.id} onValueChange={(id) => zurWahl.some((s) => s.id === id) && seiteZeigen(String(id))}>
        <header className="n-kopf">
          {!leiste && bereich.platz === "mehr" && (
            <Rundknopf name={t("neu.zurUebersicht")} onKlick={zurUebersicht}>
              ‹
            </Rundknopf>
          )}
          <h1>{t(bereich.name)}</h1>
          {!leiste && (
            <Button type="button" className="n-mehr" aria-haspopup="dialog" onClick={() => setMehr(true)}>
              {t("neu.mehr")}
            </Button>
          )}
        </header>

        {zurWahl.length > 0 && (
          // In zwei Spalten liegt sie unter dem Blatt, wie die Seite, die sie wählt.
          <Tabs.List className="n-seitenwahl" aria-label={t("neu.seitenwahl")} inert={geteilt && blattOffen}>
            {zurWahl.map((s) => (
              <Tabs.Tab key={s.id} value={s.id}>
                {t(s.name)}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        )}

        <main className="n-wisch" key={bereich.id} ref={wisch.ref} onScroll={wisch.beiScroll} onPointerDown={wisch.beiGriff} onWheel={wisch.beiGriff}>
          {seiten.map((s, i) => {
            const verdeckt = nebeneinander && blattOffen && i > 0;
            // Ohne Eintrag in der Seitenwahl ist die Seite kein Reiterinhalt, sondern immer da.
            const immerDa = !zurWahl.includes(s);
            return (
              <Tabs.Panel
                key={s.id}
                value={s.id}
                keepMounted
                className="n-seite"
                // Base UI nimmt die nicht gewählte Seite aus Fokus und Vorlesen (`inert`); das
                // ist in einer Spalte richtig, sie liegt ausserhalb des Bildes, und ebenso rechts,
                // wo sich mehrere eine Spalte teilen. Was immer da ist, weicht nur dem Blatt.
                {...(immerDa ? { role: "region", "aria-labelledby": undefined, "aria-label": t(s.name), inert: verdeckt, hidden: false } : verdeckt ? { inert: true } : {})}
              >
                {geladen.includes(s.id) && (
                  <Fehlergrenze ruecksetzenBei={bereich.id}>{s.Seite ? <s.Seite /> : <NochNicht bereich={bereich.id} />}</Fehlergrenze>
                )}
              </Tabs.Panel>
            );
          })}
        </main>

        <nav className="n-nav" aria-label={t("neu.bereiche")}>
          {imFuss.map(navknopf)}
          {leiste && (
            <>
              <hr />
              {inMehr.map(navknopf)}
              <div className="n-nav-unten">
                {!fensterBetrieb() && <AktualisierungKnopf />}
                <Button type="button" className="n-nav-eintrag" onClick={(e) => blattWechseln(zurAlten, e.currentTarget)}>
                  {t("neu.zurAlten")}
                </Button>
              </div>
            </>
          )}
        </nav>
      </Tabs.Root>

      {mehr && !leiste && (
        <Blatt titel={t("neu.mehr")} onSchliessen={() => setMehr(false)}>
          <Liste>
            {inMehr.map((b) => (
              <Zeile key={b.id} name={t(b.name)} wert={b.Marke && <b.Marke />} weiter={t("neu.oeffnen")} onKlick={() => rahmen.oeffnen(b.id)} />
            ))}
          </Liste>
          {!fensterBetrieb() && <AktualisierungKnopf />}
          <Knopf zweit onKlick={zurAlten}>
            {t("neu.zurAlten")}
          </Knopf>
        </Blatt>
      )}
    </RahmenKontext.Provider>
  );
}

/** Der ehrliche Platz für etwas, das hier noch nicht gebaut ist. */
function NochNicht({ bereich }: { bereich: BereichId }) {
  const { t } = useTranslation();
  const { altOeffnen } = useRahmen();
  return (
    <div className="n-zustand">
      <b>{t("neu.nochNicht.titel")}</b>
      <p className="n-leise">{t("neu.nochNicht.text")}</p>
      <Knopf onKlick={() => altOeffnen(bereich)}>{t("neu.nochNicht.knopf")}</Knopf>
    </div>
  );
}

/**
 * Seitenwahl und Wischen beieinander halten: ein Tipp auf die Seitenwahl schiebt die Seite
 * herein, ein Wisch wählt sie.
 */
function useWischen({ bereich, stelle, nebeneinander, onStelle }: { bereich: string; stelle: number; nebeneinander: boolean; onStelle: (stelle: number) => void }) {
  const ref = useRef<HTMLElement>(null);
  // Solange die Seite von selbst gleitet, meldet das Scrollen auf dem Weg noch die alte
  // Stelle; ohne die Merke spränge die Seitenwahl hin und zurück. Greift jemand ein, gilt er.
  const unterwegsZu = useRef<number | null>(null);
  const war = useRef<{ bereich: string; nebeneinander: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || nebeneinander) {
      war.current = { bereich, nebeneinander };
      return;
    }
    const gleiten = war.current?.bereich === bereich && war.current.nebeneinander === nebeneinander;
    war.current = { bereich, nebeneinander };
    const ziel = stelle * el.clientWidth;
    if (Math.abs(el.scrollLeft - ziel) < 2) return;
    const ruhig = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    unterwegsZu.current = ziel;
    el.scrollTo?.({ left: ziel, behavior: gleiten && !ruhig ? "smooth" : "instant" });
  }, [bereich, stelle, nebeneinander]);

  // Dreht jemand das Handy, ist die Seite anders breit und die Stelle dazwischen.
  useEffect(() => {
    const beiGroesse = () => {
      const el = ref.current;
      if (el && !nebeneinander) el.scrollTo?.({ left: stelle * el.clientWidth, behavior: "instant" });
    };
    window.addEventListener("resize", beiGroesse);
    return () => window.removeEventListener("resize", beiGroesse);
  }, [stelle, nebeneinander]);

  return {
    ref,
    beiGriff: () => {
      unterwegsZu.current = null;
    },
    beiScroll: () => {
      const el = ref.current;
      if (!el || nebeneinander || !el.clientWidth) return;
      if (unterwegsZu.current !== null) {
        if (Math.abs(el.scrollLeft - unterwegsZu.current) < 2) unterwegsZu.current = null;
        return;
      }
      const neu = Math.round(el.scrollLeft / el.clientWidth);
      if (neu !== stelle) onStelle(neu);
    },
  };
}
