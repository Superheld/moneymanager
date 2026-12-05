// Modal — der Dialog der App. Mechanik von Base UI `Dialog`, Aussehen in `app.css`
// (`.dialog-*`). Wer ihn rendert, hat ihn offen; geschlossen wird er, indem der Aufrufer
// ihn nicht mehr rendert (`onClose`).
//
// **Warum Base UI darunter (seit 2026-11-10).** Der Eigenbau davor hatte Escape, Klick auf
// den Hintergrund und ein Portal — und sonst nichts von dem, was einen Dialog für die
// Tastatur benutzbar macht: der Fokus blieb beim Öffnen draussen stehen, die Tabulatortaste
// lief hinter den Dialog in die Seite, und beim Schliessen landete der Fokus auf `<body>`.
// Base UI bringt Fokusfalle, Fokusrückgabe, Seitensperre, Escape und die Beschriftung über
// den Titel mit. Was hier bleibt, sind die Entscheidungen.
//
// **Der Layer hängt an `document.body`, nicht dort, wo er im Baum steht.** Ein Modal wird
// an der Stelle gerendert, an der es aufgeht — im Zweifel in einer Tabellenzelle. Steht
// über ihm irgendwo eine `opacity` (die Konten-Tabelle dämpft damit zukünftige Zeilen),
// erbt ein `position: fixed`-Kind sie: der Dialog erscheint durchscheinend, liegt im
// Stapel der Zeile statt über der Seite, und der Scrim deckt nur die Tabelle ab. Das
// Portal von Base UI nimmt ihn heraus, wie vorher das eigene.
//
// **Escape schliesst nur den OBERSTEN Dialog.** Der Eigenbau führte dafür einen Stapel
// offener Nummern, vergeben beim ersten Render (React rendert von aussen nach innen, die
// Effekte laufen umgekehrt — ein Stapel aus Effekten stand auf dem Kopf). Base UI kennt
// verschachtelte Dialoge selbst, wenn der innere IM äusseren gerendert wird, und gibt die
// Taste nur dem obersten. `Modal.test.tsx` hält beides fest, an einem verschachtelten
// Aufbau, weil ein einzelner Dialog sich in jedem Fall richtig verhält.

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useTouch } from "./useTouch";

/** Was als erstes Ziel für die Tastatur taugt — im INHALT, nicht im Kopf. */
const FOKUSZIEL =
  'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]):not([aria-disabled="true"]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * `input`-Arten, in die man nichts SCHREIBT: Kästchen, Knöpfe, Regler. Alles andere
 * (Text, Zahl, Passwort, Suche, auch ein `input` ganz ohne `type`) ist ein Eingabefeld.
 * Als Ausschlussliste geführt, weil die Arten zum Schreiben die offene Menge sind — ein
 * unbekannter `type` ist für den Browser ein Textfeld.
 */
const KEIN_SCHREIBFELD = new Set(["hidden", "checkbox", "radio", "button", "submit", "reset", "file", "image", "range", "color"]);

/**
 * Ein Feld, in das jemand schreiben kann — das Ziel des ersten Fokus.
 *
 * `tabindex="-1"` und `aria-hidden` fallen heraus, weil Base UI neben seine Bedienteile
 * (Auswahl, Kästchen) ein unsichtbares `input` für den Formularwert hängt: es ist ein
 * `input`, aber niemand schreibt hinein. `hidden` und `inert` an einem Vorfahren, weil
 * ein Feld in einem zugeklappten Abschnitt den Fokus nicht annimmt — er bliebe dann
 * draussen stehen.
 */
function istSchreibfeld(el: Element): boolean {
  if (el instanceof HTMLInputElement) {
    if (KEIN_SCHREIBFELD.has(el.type) || el.disabled || el.readOnly) return false;
  } else if (el instanceof HTMLTextAreaElement) {
    if (el.disabled || el.readOnly) return false;
  } else {
    return false;
  }
  if (el.tabIndex < 0) return false;
  return !el.closest('[hidden], [inert], [aria-hidden="true"]');
}

/**
 * Ein Feld, in dem Enter von sich aus NICHTS tut — nur dort darf der Dialog die Taste
 * als „fertig" lesen.
 *
 * Kein `textarea` (Enter ist dort ein Zeilenumbruch). Kein `input` mit eigener Rolle
 * (`combobox`, `switch` …): Enter wählt dort einen Vorschlag oder schaltet um. Und keins,
 * das gerade eine Liste offen hält (`aria-expanded`).
 */
function enterIstFrei(el: EventTarget): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement) || KEIN_SCHREIBFELD.has(el.type)) return false;
  return !el.hasAttribute("role") && el.getAttribute("aria-expanded") !== "true";
}

const GESPERRT = '[disabled], [aria-disabled="true"], [data-disabled]';

/**
 * Die EINE Hauptaktion eines Dialogs: der einzige `primary`-Knopf im Fuss, ersatzweise
 * im Inhalt (ein Dialog ohne Fuss).
 *
 * Bei zweien wird nicht geraten, und ein gesperrter wird nicht umgangen — auch nicht
 * durch den Griff in den Inhalt: steht im Fuss eine Hauptaktion, die gerade nicht geht,
 * dann geht sie auch mit Enter nicht.
 */
function hauptaktion(bereiche: readonly (HTMLElement | null)[]): HTMLElement | null {
  for (const bereich of bereiche) {
    const knoepfe = bereich?.querySelectorAll<HTMLElement>(".btn--primary") ?? [];
    if (knoepfe.length === 0) continue;
    return knoepfe.length === 1 && !knoepfe[0].matches(GESPERRT) ? knoepfe[0] : null;
  }
  return null;
}

export function Modal({
  title,
  subtitle,
  onClose,
  footer,
  children,
  z = 50,
  warnung = false,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  /**
   * z-Index der Ebene. Verschachtelte Dialoge brauchen ihn nicht mehr zwingend — der
   * innere hängt später im Dokument und liegt damit oben —, er bleibt für die Stellen,
   * die ihn ausdrücklich setzen.
   */
  z?: number;
  /**
   * Eine Rückfrage vor etwas, das nicht zurückgeht (`Loeschfrage`). Base UI `AlertDialog`
   * statt `Dialog`: die Vorlesehilfe meldet eine Warnung (`alertdialog`), und ein Klick
   * NEBEN den Kasten schliesst ihn nicht — ein Fehlklick soll die Frage nicht still
   * verwerfen, sondern sie stehen lassen. Escape und der Schliessknopf gehen weiter.
   */
  warnung?: boolean;
}) {
  const { t } = useTranslation();
  const popup = useRef<HTMLDivElement>(null);
  const inhalt = useRef<HTMLDivElement>(null);
  const fuss = useRef<HTMLDivElement>(null);

  // Wohin der Fokus beim Öffnen geht. Base UI nimmt ohne Angabe das erste fokussierbare
  // Element im Dialog — und das ist bei uns der Schliessknopf im Kopf. Wer einen Dialog
  // öffnet, um etwas einzutragen, landete damit auf „schliessen".
  //
  // Deshalb: trägt ein Feld `data-erstes-feld` (und lässt sich beschreiben), geht der Fokus
  // dorthin. Sonst das erste FELD ZUM SCHREIBEN im Inhalt — nicht das erste Ziel überhaupt:
  // das ist oft ein Knopf (eine Auswahl, ein Umschalter, eine Optionsgruppe), und dann stand
  // der Zeiger beim Öffnen in keinem Feld, obwohl es eines gab. Erst ohne Feld das erste
  // Ziel, und erst wenn auch dort keins ist, der Standard.
  //
  // Steht das gemeinte Feld nicht vorn (ein vorbelegtes Datum vor dem Betrag), sagt der
  // Dialog es mit `data-erstes-feld` — die Reihenfolge hier rät nicht, was gemeint ist.
  // Kein `autoFocus` dafür: React setzt es beim Einhängen, vor jeder Regel hier, und liesse
  // sich nur an jeder Stelle einzeln bedingen.
  //
  // **Mit dem Finger als Hauptbedienung geht der Fokus auf den Dialog selbst.** Ein
  // fokussiertes Schreibfeld lässt die Bildschirmtastatur aufspringen, und die verdeckt den
  // Inhalt — beim Kategorie-Wähler die Liste, aus der man antippen will. Tastatur und
  // Vorlesehilfe bleiben im Dialog (Escape schliesst, Tab geht hinein); wer schreiben will,
  // tippt das Feld an. Entschieden an der Bedienart (`useTouch`), nicht an der Breite: ein
  // schmales Fenster am Rechner hat eine Tastatur.
  const touch = useTouch();
  const ersterFokus = () => {
    if (touch) return popup.current ?? true;
    const aktiv = document.activeElement;
    if (aktiv instanceof HTMLElement && popup.current?.contains(aktiv)) return aktiv;
    const gemeint = Array.from(inhalt.current?.querySelectorAll<HTMLElement>("[data-erstes-feld]") ?? []).find(istSchreibfeld);
    if (gemeint) return gemeint;
    const feld = Array.from(inhalt.current?.querySelectorAll<HTMLElement>("input, textarea") ?? []).find(istSchreibfeld);
    return feld ?? inhalt.current?.querySelector<HTMLElement>(FOKUSZIEL) ?? true;
  };

  // Enter in einem Eingabefeld löst die Hauptaktion aus. Die Dialoge sind kein `<form>`
  // (ein Formular in einem Modal lädt beim Absenden die Seite neu, wenn jemand das
  // `preventDefault` vergisst), also gibt es das Absenden per Enter nicht geschenkt — und
  // einzeln an jedem Feld fehlte es an fast allen. Deshalb einmal hier.
  //
  // Vier Dinge, die dabei gelten:
  //
  //   • **Wer Enter selbst verbraucht, behält sie** (`defaultPrevented`): die Suche im
  //     Kategorie-Wähler, ein PIN-Feld mit `beiEnter`, der Kalender.
  //   • **Nur aus dem EIGENEN Kasten.** Ein Dialog, der aus diesem aufgeht, hängt im
  //     Portal woanders im Dokument, aber React reicht seine Tasten den Komponentenbaum
  //     hinauf bis hierher. Die gehören dem inneren.
  //   • **Nur aus einem Feld, in dem Enter sonst nichts tut** (`enterIstFrei`). Auf einem
  //     Knopf drückt Enter den Knopf — auch „Abbrechen".
  //   • **Ausgelöst wird NACH dem Ereignis, und der Knopf wird dann erst gesucht.** Ein
  //     Feld, das bei Enter selbst erst übernimmt (`Datumsfeld`), hat seinen Wert bis
  //     dahin im State, und React hat neu gerendert: der Klick trifft den Handler, der
  //     den neuen Wert kennt. Sofort geklickt, speicherte der Dialog den Stand von vor
  //     dem Tippen. Ein Klick statt eines eigenen `onBestaetigen`, weil der Knopf schon
  //     alles weiss, was dazugehört — auch, ob er gerade gesperrt ist.
  const beiTaste = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || e.defaultPrevented || e.repeat) return;
    if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing) return;
    if (!enterIstFrei(e.target) || !popup.current?.contains(e.target)) return;
    setTimeout(() => hauptaktion([fuss.current, inhalt.current])?.click(), 0);
  };

  // Base UI meldet jede Art des Schliessens hierher: Escape, Klick daneben, der
  // Schliessknopf. Geöffnet wird nie von innen — der Aufrufer rendert uns.
  const offenGeaendert = (offen: boolean) => {
    if (!offen) onClose();
  };

  // Die beiden Wurzeln unterscheiden sich nur im Verhalten; alle Teile darunter sind bei
  // Base UI dieselben (`AlertDialog.Popup` IST `Dialog.Popup`).
  const ebene = (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className="dialog-scrim" style={{ zIndex: z }} />
      <BaseDialog.Viewport className="dialog-viewport" style={{ zIndex: z }}>
        <BaseDialog.Popup ref={popup} className="dialog-kasten" initialFocus={ersterFokus} onKeyDown={beiTaste}>
          <div className="dialog-kopf">
            <div className="dialog-titelblock">
              <BaseDialog.Title className="dialog-titel">{title}</BaseDialog.Title>
              {subtitle && (
                <BaseDialog.Description className="dialog-untertitel" render={<div />}>
                  {subtitle}
                </BaseDialog.Description>
              )}
            </div>
            {/* Der Name kommt aus i18n: „✕" allein liest eine Vorlesehilfe als
                „Multiplikationszeichen". */}
            <BaseDialog.Close className="dialog-schliessen" aria-label={t("shell.dialogSchliessen")}>
              ✕
            </BaseDialog.Close>
          </div>
          {/* Der einzige Teil, der schmal scrollt (siehe `.dialog-inhalt` in app.css). */}
          <div ref={inhalt} className="dialog-inhalt">
            {children}
          </div>
          {footer && <div ref={fuss} className="dialog-fuss">{footer}</div>}
        </BaseDialog.Popup>
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  );

  return warnung ? (
    <AlertDialog.Root open onOpenChange={offenGeaendert}>{ebene}</AlertDialog.Root>
  ) : (
    <BaseDialog.Root open onOpenChange={offenGeaendert}>{ebene}</BaseDialog.Root>
  );
}
