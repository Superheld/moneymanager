// Das Blatt: eine Sache ansehen oder ändern. Am Handy kommt es von unten, breit als Spalte
// von rechts. Wer es zeichnet, hat es offen; geschlossen wird es über `onSchliessen`.
//
// Mechanik von Base UI `Dialog` (Fokusfalle, Escape, Fokus zurück an den Auslöser), nicht
// `Drawer`: der brächte vor allem das Wegwischen nach unten, und das kennt der Entwurf nicht.
// In einem langen Blatt läge es zudem auf derselben Geste wie das Scrollen.
//
// Ein Blatt in einem Blatt (Ändern aus dem Ansehen heraus) wird IM äusseren gezeichnet, dann
// gehört Escape nur dem oberen. Der Zurück-Knopf schliesst es ebenso (`verlauf.ts`).

import { Dialog } from "@base-ui/react/dialog";
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useTouch } from "../../bausteine/useTouch";
import { Knopf, Rundknopf } from "./Knopf";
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
  const kasten = useRef<HTMLDivElement>(null);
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
  // ins erste Feld; ohne Feld wieder aufs Blatt, nicht auf „Schließen" am Ende.
  const ersterFokus = () => {
    const feld = touch ? null : kasten.current?.querySelector<HTMLElement>('input:not([disabled]):not([aria-hidden="true"]):not([tabindex="-1"])');
    return feld ?? kasten.current ?? true;
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(offen) => {
        if (!offen) onSchliessen();
      }}
    >
      <Dialog.Portal>
        {/* Auch über einem anderen Blatt: ohne den Grund dazwischen lesen sich beide als eines. */}
        <Dialog.Backdrop forceRender className="n-blatt-grund" />
        <Dialog.Popup ref={kasten} className="n-blatt" initialFocus={ersterFokus}>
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
          </div>
          {children}
          <Knopf zweit onKlick={onSchliessen}>
            {t("neu.schliessen")}
          </Knopf>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
