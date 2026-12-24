// Das Blatt: eine Sache ansehen oder ändern. Am Handy und auf dem Tablet hochkant kommt es von
// unten und sperrt, was darunter liegt. In zwei Spalten steht es rechts an der Stelle der
// Details und sperrt nichts: links bleibt bedienbar (`blattwechsel.ts`). Wer es zeichnet, hat
// es offen; geschlossen wird es über `onSchliessen`.
//
// Beide Formen sind EIN Dialog am selben Platz im Baum, nur `modal` oder nicht: wer das Tablet
// dreht, behält, was er gerade eingibt. Wo es steht, sagt `neu.css`.
//
// Mechanik von Base UI `Dialog` (Fokusfalle, Escape, Fokus zurück an den Auslöser), nicht
// `Drawer`: der brächte vor allem das Wegwischen nach unten, und das kennt der Entwurf nicht.
// In einem langen Blatt läge es zudem auf derselben Geste wie das Scrollen.
//
// Schliessen steht oben neben dem Titel, und der Kopf bleibt beim Scrollen stehen: ein langes Blatt
// geht zu, ohne dass jemand bis ans Ende muss.
//
// Ein Blatt in einem Blatt (Ändern aus dem Ansehen heraus) wird IM äusseren gezeichnet, dann
// gehört Escape nur dem oberen. Der Zurück-Knopf schliesst es ebenso (`verlauf.ts`).

import { Dialog } from "@base-ui/react/dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useTouch } from "../../bausteine/useTouch";
import { ImBlatt } from "./blattwechsel";
import { useForm, zweispaltig } from "./form";
import { Rundknopf } from "./Knopf";
import { useBlattImVerlauf } from "./verlauf";
import { Zeichen } from "./Zeichen";

export function Blatt({
  titel,
  onSchliessen,
  onBearbeiten,
  stelle,
  children,
}: {
  titel: string;
  onSchliessen: () => void;
  /** Mit der Angabe steht der Stift neben dem Titel. */
  onBearbeiten?: () => void;
  /** Welche Sache zu sehen ist. Wechselt sie im offenen Blatt, beginnt es wieder oben. */
  stelle?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const touch = useTouch();
  const daneben = zweispaltig(useForm());
  const kasten = useRef<HTMLDivElement>(null);
  // Schon beim ersten Zeichnen: gleich danach sind die Details gesperrt, und ein Auslöser darin
  // hat den Fokus verloren, bevor der Dialog nachsieht.
  const [ausloeser] = useState(() => document.activeElement);
  useBlattImVerlauf(onSchliessen);

  // Der Knopf, der die andere Sache geholt hat, ist danach weg, und mit ihm der Fokus.
  const war = useRef(stelle);
  useEffect(() => {
    if (war.current === stelle) return;
    war.current = stelle;
    if (kasten.current) kasten.current.scrollTop = 0;
    kasten.current?.focus();
  }, [stelle]);

  // Mit dem Finger geht der Fokus auf das Blatt selbst: ein Schreibfeld liesse die
  // Bildschirmtastatur aufspringen und verdeckte, was man gerade geöffnet hat. Am Rechner
  // ins erste Feld; ohne Feld wieder aufs Blatt, nicht auf „Schließen" im Kopf.
  const ersterFokus = () => {
    const feld = touch ? null : kasten.current?.querySelector<HTMLElement>('input:not([disabled]):not([aria-hidden="true"]):not([tabindex="-1"])');
    return feld ?? kasten.current ?? true;
  };

  // Neben dem Blatt bleibt der Fokus, wo ihn ein Klick links hingesetzt hat. Sonst geht er an den
  // Auslöser zurück, und gibt es den nicht mehr (die Zeile ist erledigt), an die linke Seite.
  const letzterFokus = () => {
    const da = document.activeElement;
    if (da && da !== document.body && !kasten.current?.contains(da)) return false;
    if (ausloeser instanceof HTMLElement && ausloeser !== document.body && ausloeser.isConnected) return ausloeser;
    return document.querySelector<HTMLElement>(".n-seite") ?? true;
  };

  return (
    <ImBlatt value>
      <Dialog.Root
        open
        modal={!daneben}
        // Ein Klick links wechselt das Blatt oder tut dort etwas; schliessen soll es davon nicht.
        disablePointerDismissal={daneben}
        onOpenChange={(offen) => {
          if (!offen) onSchliessen();
        }}
      >
        <Dialog.Portal>
          {/* Auch über einem anderen Blatt: ohne den Grund dazwischen lesen sich beide als eines. */}
          {!daneben && <Dialog.Backdrop forceRender className="n-blatt-grund" />}
          <Dialog.Popup ref={kasten} className="n-blatt" initialFocus={ersterFokus} finalFocus={daneben ? letzterFokus : undefined}>
            <div className="n-blatt-kopf">
              <Dialog.Title>{titel}</Dialog.Title>
              {onBearbeiten && (
                <Rundknopf name={t("neu.bearbeiten", { name: titel })} onKlick={onBearbeiten}>
                  <Zeichen>
                    <path d="M4 20l1-4L16 5l3 3L8 19z" />
                    <path d="M14 7l3 3" />
                  </Zeichen>
                </Rundknopf>
              )}
              <Rundknopf name={t("neu.schliessen")} onKlick={onSchliessen}>
                <Zeichen>
                  <path d="M6 6l12 12M18 6L6 18" />
                </Zeichen>
              </Rundknopf>
            </div>
            {children}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </ImBlatt>
  );
}
