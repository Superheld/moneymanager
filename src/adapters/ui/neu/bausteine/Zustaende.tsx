// Wird geholt, nichts da, hat nicht geklappt: die drei Zustände, in denen es keine Zahlen
// gibt, und `Geladenes`, das sie aus `useNachladen` zusammensetzt.

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Nachgeladen } from "../../bausteine/useNachladen";
import { Knopf } from "./Knopf";

export function Laedt() {
  const { t } = useTranslation();
  return (
    <p className="n-leise" role="status">
      {t("neu.laedt")}
    </p>
  );
}

/** Ein Satz, was hierher gehört, und der Knopf für den nächsten Schritt. */
export function Leer({ titel, children, aktion }: { titel: ReactNode; children?: ReactNode; aktion?: ReactNode }) {
  return (
    <div className="n-zustand">
      <b>{titel}</b>
      {children && <p className="n-leise">{children}</p>}
      {aktion}
    </div>
  );
}

/** Der Grund steht als Meldung da (`fehlerMelden`); hier steht, dass etwas fehlt. */
export function Fehlgeschlagen({ onNochmal }: { onNochmal?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="n-zustand" role="alert">
      <b>{t("neu.fehler.titel")}</b>
      <p className="n-leise">{t("neu.fehler.text")}</p>
      {onNochmal && (
        <Knopf zweit amOrt onKlick={onNochmal}>
          {t("neu.fehler.nochmal")}
        </Knopf>
      )}
    </div>
  );
}

/** Zeichnet, was `useNachladen` geholt hat; dazwischen und bei einem Fehler den Zustand. */
export function Geladenes<T>({ stand, onNochmal, children }: { stand: Nachgeladen<T>; onNochmal?: () => void; children: (wert: T) => ReactNode }) {
  if (stand.wert !== null) return <>{children(stand.wert)}</>;
  return stand.laedt ? <Laedt /> : <Fehlgeschlagen onNochmal={onNochmal} />;
}
