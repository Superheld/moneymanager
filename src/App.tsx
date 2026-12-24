import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell, type ScreenId } from "./adapters/ui/bausteine/AppShell";
import { UebersichtScreen } from "./adapters/ui/uebersicht/UebersichtScreen";
import { AnalyseScreen } from "./adapters/ui/analyse/AnalyseScreen";
import { KontenScreen } from "./adapters/ui/kontoauszug/KontenScreen";
import { KontenVerwaltungScreen } from "./adapters/ui/kontenverwaltung/KontenVerwaltungScreen";
import { EinstellungenScreen } from "./adapters/ui/einstellungen/EinstellungenScreen";
import { VertraegeScreen } from "./adapters/ui/vertraege/VertraegeScreen";
import { BudgetsScreen } from "./adapters/ui/budgets/BudgetsScreen";
import { RuecklagenScreen } from "./adapters/ui/ruecklagen/RuecklagenScreen";
import { VermoegenScreen } from "./adapters/ui/vermoegen/VermoegenScreen";
import { ImportBereich } from "./adapters/ui/review/ImportBereich";
import { TrainingBereich } from "./adapters/ui/training/TrainingBereich";
import { EinstellungenProvider } from "./adapters/ui/bausteine/EinstellungenProvider";
import { useExperimente } from "./adapters/ui/bausteine/einstellungenKontext";
import { beiSperrfrist } from "./adapters/ui/bausteine/sperrfrist";
import { useOberflaeche } from "./adapters/ui/bausteine/oberflaechenwahl";
import { AlterBesuch } from "./adapters/ui/neu/AlterBesuch";
import { TrainingBesuch } from "./adapters/ui/neu/TrainingBesuch";
import { useOrt } from "./adapters/ui/neu/bausteine/verlauf";
import { NeueOberflaeche } from "./adapters/ui/neu/NeueOberflaeche";
import { Fehlergrenze } from "./adapters/ui/bausteine/Fehlergrenze";
import { Sperrbildschirm } from "./adapters/ui/zugang/Sperrbildschirm";
import { useZeitsperre } from "./adapters/ui/zugang/useZeitsperre";
import { ServerStoerung } from "./adapters/ui/bausteine/ServerStoerung";
import { FensterAnmeldung } from "./adapters/ui/zugang/FensterAnmeldung";
import { FensterSperre, type SperrZustand } from "./adapters/ui/zugang/FensterSperre";
import {
  appStarten,
  beiLeitungsstoerung,
  betriebLaden,
  fensterBetrieb,
  fensterSperren,
  fensterStand,
  LeitungFehler,
  zeitsperre,
  zugangEinrichten,
  zugangEntsperren,
  zugangMitCode,
  zugangsstand,
  zugangSperren,
} from "./adapters/dienstzugang";
import "./adapters/ui/zugang/zugang.css";

/** So lange darf das Fenster im Hintergrund sein, bevor es wieder gesperrt ist. */
const FENSTER_SPERRE_NACH_MS = 3 * 60 * 1000;

/**
 * **Das Tor steht vor allem anderen.**
 *
 * Solange die Datenbank zu ist, wird kein Screen gerendert und kein Bootstrap gefahren —
 * nicht, weil es hübscher wäre, sondern weil jeder Screen sofort Daten lädt und damit
 * gegen eine geschlossene Datenbank liefe.
 *
 * Der Zustand kommt aus RUST, nicht aus dem Browser-Speicher: nach einem Neuladen des
 * Webviews weiss die Oberfläche nicht mehr, ob entsperrt wurde, der Rust-Teil aber schon.
 * Ein Zustand im Frontend wäre zudem eine Sperre, die sich mit F5 aufheben liesse.
 */
export default function App() {
  const [screen, setScreen] = useState<ScreenId>("uebersicht");
  const [stand, setStand] = useState<
    | { art: "laedt" }
    | { art: "einrichten"; altbestand: boolean }
    | { art: "entsperren" }
    // Nur im Fenster: dieser Browser ist noch nicht freigegeben und wird angemeldet.
    | { art: "anmelden" }
    // Nur im Fenster: freigegeben, aber nicht entsperrt (Passkey einrichten oder bestätigen).
    | { art: "gesperrt"; zustand: SperrZustand }
    | { art: "offen" }
  >({ art: "laedt" });
  const [bereit, setBereit] = useState(false);
  const [minuten, setMinuten] = useState(0);
  // Die Leitung zum Server hat versagt: dann gibt es keine Screens, sondern den Zustand
  // „nicht erreichbar“ (kein stiller Rückfall auf den Bestand dieses Rechners).
  const [stoerung, setStoerung] = useState<LeitungFehler | null>(null);
  // Hochgezählt, damit „Erneut versuchen“ die Screens neu aufbaut und sie neu laden.
  const [versuch, setVersuch] = useState(0);
  // Der Hörer unten entsteht vor `standHolen`; er ruft es über diese Hülle.
  const standHolenRef = useRef<() => Promise<void>>(async () => {});
  useEffect(
    () =>
      beiLeitungsstoerung((fehler) => {
        // Im Fenster heisst „nicht angemeldet“ (Gerät widerrufen, Cookie weg): neu anmelden,
        // nicht „Server nicht erreichbar“ — der Server ist ja da, er kennt dieses Gerät nur nicht.
        if (fensterBetrieb() && fehler.art === "nichtAngemeldet") {
          setBereit(false);
          setStand({ art: "anmelden" });
          return;
        }
        // Die Sitzung ist abgelaufen (oder zurückgesetzt): sofort zum Sperrbildschirm, die Daten
        // im Speicher gehen mit den Screens. Der Server sagt, ob entsperrt oder erst eingerichtet wird.
        if (fensterBetrieb() && fehler.art === "appGesperrt") {
          setBereit(false);
          setStand({ art: "gesperrt", zustand: "gesperrt" });
          void standHolenRef.current();
          return;
        }
        setStoerung(fehler);
      }),
    [],
  );

  const standHolen = useCallback(async () => {
    if (fensterBetrieb()) {
      // Im Fenster gibt es keine Passphrase und kein Tor der App: der Server ist mit seiner
      // Schlüsseldatei offen, und dieses Gerät weist sich per Cookie aus. Die einzige Frage
      // ist, ob der Server es kennt und freigegeben hat.
      try {
        const f = await fensterStand();
        setStand(f === "offen" ? { art: "offen" } : f === "anmelden" ? { art: "anmelden" } : { art: "gesperrt", zustand: f });
      } catch (fehler) {
        // Der Server antwortet nicht: der Zustand dafür, nicht eine Fehlerseite.
        if (fehler instanceof LeitungFehler) setStoerung(fehler);
        else throw fehler;
      }
      return;
    }
    const s = await zugangsstand();
    if (!s.eingerichtet) return setStand({ art: "einrichten", altbestand: s.altbestand });
    if (!s.offen) return setStand({ art: "entsperren" });
    setStand({ art: "offen" });
  }, []);

  /**
   * Scheitert schon die erste Frage an Rust, gäbe es sonst gar nichts zu sehen: der
   * Zustand bliebe „lädt", und „lädt" zeichnet `null`. Der Fehler wird deshalb gemerkt
   * und beim Zeichnen geworfen — so landet er in der Fehlergrenze um die App und hat
   * dieselbe Anzeige wie jeder andere.
   */
  const [startfehler, setStartfehler] = useState<Error | null>(null);

  useEffect(() => {
    standHolenRef.current = standHolen;
    standHolen().catch((e: unknown) => setStartfehler(e instanceof Error ? e : new Error(String(e))));
  }, [standHolen]);

  // Im Fenster: kehrt die App nach einigen Minuten aus dem Hintergrund zurück, ist sie wieder
  // gesperrt. Der Server beendet die Sitzung nach 15 Minuten ohnehin (`server/sitzung.ts`);
  // das hier ist die kürzere Frist, die man am Handy erwartet — wer den Bildschirm sperrt
  // und eine Minute später zurückkommt, soll nicht neu bestätigen, wer ihn eine Stunde
  // liegen lässt, schon. Die Daten verschwinden mit den Screens aus dem Speicher.
  useEffect(() => {
    if (!fensterBetrieb() || stand.art !== "offen") return;
    let verstecktSeit: number | null = null;
    const beiSichtbarkeit = () => {
      if (document.visibilityState === "hidden") {
        verstecktSeit = Date.now();
        return;
      }
      const lang = verstecktSeit !== null && Date.now() - verstecktSeit > FENSTER_SPERRE_NACH_MS;
      verstecktSeit = null;
      if (!lang) return;
      setBereit(false);
      setStand({ art: "gesperrt", zustand: "gesperrt" });
      // Der Server soll es auch wissen; scheitert das, endet die Sitzung von selbst.
      void fensterSperren().catch(() => {});
    };
    document.addEventListener("visibilitychange", beiSichtbarkeit);
    return () => document.removeEventListener("visibilitychange", beiSichtbarkeit);
  }, [stand.art]);

  // Bootstrap und Zeitsperre-Einstellung erst NACH dem Entsperren — beide reden mit der
  // Datenbank.
  useEffect(() => {
    if (stand.art !== "offen") return;
    let abgebrochen = false;
    void (async () => {
      // Zuerst: mit welchem Bestand arbeitet diese Sitzung? Steht im LOKALEN Bestand und
      // gilt, bevor irgendein Screen etwas lädt. Ein Fehler hier heisst lokal — der
      // Schalter ist ein Zusatz, die App muss ohne ihn starten.
      // Im Fenster steht der Betrieb schon (`main.tsx`), und eine Zeitsperre gibt es nicht.
      if (!fensterBetrieb()) await betriebLaden().catch(() => {});
      await appStarten().catch(() => {});
      const m = fensterBetrieb() ? 0 : await zeitsperre().catch(() => 0);
      if (!abgebrochen) {
        setMinuten(m);
        setBereit(true);
      }
    })();
    return () => {
      abgebrochen = true;
    };
  }, [stand.art]);

  const sperren = useCallback(() => {
    void (async () => {
      if (fensterBetrieb()) {
        // Im Fenster endet die Sitzung am Server; das Gerät bleibt angemeldet.
        await fensterSperren().catch(() => {});
        setBereit(false);
        setStand({ art: "gesperrt", zustand: "gesperrt" });
        return;
      }
      await zugangSperren();
      setBereit(false);
      setStand({ art: "entsperren" });
    })();
  }, []);

  // Wer die Frist in den Einstellungen ändert, bekommt sie sofort und nicht erst nach dem
  // nächsten Entsperren.
  useEffect(() => beiSperrfrist(setMinuten), []);

  useZeitsperre(stand.art === "offen" ? minuten : 0, sperren);

  if (startfehler) throw startfehler;

  // Im Fenster kann schon die erste Frage an den Server scheitern; dann gibt es noch keinen
  // Zustand, aber den Zustand „nicht erreichbar“ trotzdem.
  if (stoerung && stand.art !== "offen") {
    return <ServerStoerung fehler={stoerung} onErneut={async () => { setStoerung(null); await standHolen().catch(() => {}); }} />;
  }
  if (stand.art === "laedt") return null;

  if (stand.art === "anmelden") return <FensterAnmeldung onFreigegeben={() => void standHolen()} />;

  if (stand.art === "gesperrt") {
    return <FensterSperre zustand={stand.zustand} onEntsperrt={() => void standHolen()} onErneut={() => void standHolen()} />;
  }

  if (stand.art !== "offen") {
    return (
      <Sperrbildschirm
        grund={stand.art === "einrichten" ? "einrichten" : "entsperren"}
        altbestand={stand.art === "einrichten" && stand.altbestand}
        onEinrichten={async (p) => {
          const e = await zugangEinrichten(p);
          return e.art === "fertig"
            ? { ok: true, code: e.wiederherstellungscode }
            : { ok: false, befund: e.befund };
        }}
        onEntsperren={zugangEntsperren}
        onMitCode={async (code, neue) => {
          const r = await zugangMitCode(code, neue);
          return r.art === "fertig"
            ? { ok: true }
            : { ok: false, befund: r.art === "abgelehnt" ? r.befund : undefined };
        }}
        onFertig={() => void standHolen()}
      />
    );
  }

  if (!bereit) return null;

  if (stoerung) {
    return (
      <ServerStoerung
        fehler={stoerung}
        onErneut={async () => {
          setStoerung(null);
          // Der Start gehört zur Sitzung; scheitert er wieder, meldet die Leitung es erneut.
          await appStarten().catch(() => {});
          setVersuch((v) => v + 1);
        }}
      />
    );
  }

  return (
    <EinstellungenProvider key={versuch}>
      <Arbeitsflaeche screen={screen} setScreen={setScreen} sperren={sperren} />
    </EinstellungenProvider>
  );
}

/**
 * Navigation und Bereiche — INNERHALB des Einstellungs-Kontexts.
 *
 * Bis 2026-11-12 las `App` die Experimente einmal beim Start in einen eigenen Zustand,
 * neben dem Kontext, den der Schalter in den Einstellungen ändert. Zwei Kopien desselben
 * Stands: wer „Training" einschaltete, sah den Bereich erst nach einem Neustart. Jetzt
 * liest die Navigation dieselbe Quelle wie der Schalter. Aufblitzen kann dabei nichts —
 * der Provider zeichnet erst, wenn die Experimente geladen sind.
 */
function Arbeitsflaeche({
  screen,
  setScreen,
  sperren,
}: {
  screen: ScreenId;
  setScreen: (s: ScreenId) => void;
  sperren: () => void;
}) {
  const experimente = useExperimente();
  // Die Weiche zwischen alter und neuer Oberfläche steht HINTER dem Tor: Passphrase, Passkey,
  // Serverstörung und Zeitsperre gelten für beide, und keine der beiden kennt sie.
  const neu = useOberflaeche() === "neu";
  const ort = useOrt();
  // Der Schalter steht in den Einstellungen; ist er aus, führt auch „Vorwärts" nicht mehr hin.
  if (neu && ort.training && experimente.training) {
    return (
      <TrainingBesuch>
        <Fehlergrenze ruecksetzenBei="training">
          <TrainingBereich />
        </Fehlergrenze>
      </TrainingBesuch>
    );
  }
  if (neu && !ort.alt) return <NeueOberflaeche sperren={sperren} onAlterScreen={setScreen} />;
  const alte = (
    <>
      {/* Das Training ist ein EXPERIMENT (Wunsch 2026-08-31): es ist eine Werkbank,
          kein fertiger Bereich — man greift dort in die Merkmale ein, misst Varianten
          und trainiert neu. Ausgeliefert wird ein fertiges Modell; wer es selbst
          anfassen will, schaltet den Bereich in den Einstellungen zu. */}
      <AppShell
        current={screen}
        onNavigate={setScreen}
        versteckt={experimente.training ? [] : ["training"]}
      >
        {/* Um den INHALT, nicht um den Rahmen: zeichnet ein Screen nicht, bleibt die
            Navigation stehen, und ein Wechsel räumt die Meldung weg. */}
        <Fehlergrenze ruecksetzenBei={screen}>
        {screen === "uebersicht" && <UebersichtScreen onNavigate={setScreen} />}
        {screen === "analyse" && <AnalyseScreen onNavigate={setScreen} />}
        {screen === "konten" && <KontenScreen onNavigate={setScreen} />}
        {screen === "ruecklagen" && <RuecklagenScreen />}
        {screen === "vermoegen" && <VermoegenScreen />}
        {screen === "budgets" && <BudgetsScreen onNavigate={setScreen} />}
        {screen === "vertraege" && <VertraegeScreen onNavigate={setScreen} />}
        {screen === "kontenverwaltung" && <KontenVerwaltungScreen onNavigate={setScreen} />}
        {screen === "import" && <ImportBereich onNavigate={setScreen} />}
        {screen === "training" && <TrainingBereich />}
        {screen === "einstellungen" && <EinstellungenScreen onSperren={sperren} />}
        </Fehlergrenze>
      </AppShell>
    </>
  );
  return neu ? <AlterBesuch>{alte}</AlterBesuch> : alte;
}
