// Welches Konto beide Seiten zeigen, und die Auswahl dafür.
//
// **Gewählt ist, was als Angabe am Ort steht** (`rahmenKontext`): die beiden Seiten sind
// eigene Komponenten und müssen dasselbe Konto meinen, breit stehen sie nebeneinander. Dort
// steht die Auswahl nur links, und rechts der Name des Kontos.
//
// **Die Liste der Konten bringt der Stand mit.** Die Seite „Buchungen" fragt sie nur, wenn sie
// noch niemand hat: `kontostand` rechnet jeden Abzug, und auf dem kleinen Server ist das zu
// spüren. Gehalten wird sie nur, solange eine der beiden Seiten da ist — nach dem Verlassen
// (und nach dem Sperren) steht nichts mehr im Speicher.

import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { Kontowahl as Konto } from "../../../../application";
import { Auswahl } from "../../bausteine/Auswahl";
import { Wahlknoepfe } from "../bausteine/Bedienung";
import { useRahmen } from "../bausteine/rahmenKontext";

let konten: readonly Konto[] | null = null;
let seiten = 0;
const hoerer = new Set<() => void>();

function setzen(neu: readonly Konto[] | null): void {
  konten = neu;
  for (const h of [...hoerer]) h();
}

export function useKontenliste(): { readonly konten: readonly Konto[] | null; readonly merken: (neu: readonly Konto[]) => void } {
  useEffect(() => {
    seiten++;
    return () => {
      if (--seiten === 0) setzen(null);
    };
  }, []);
  const liste = useSyncExternalStore(
    (h) => {
      hoerer.add(h);
      return () => hoerer.delete(h);
    },
    () => konten,
  );
  return { konten: liste, merken: setzen };
}

/** Bis zu so vielen Konten stehen alle als Knöpfe da, darüber eine Liste zum Aufklappen. */
const ALS_KNOEPFE = 4;

export function Kontowahl({ konten, wert, immerListe = false }: { konten: readonly Konto[]; wert: string; /** Wo der Platz den Buchungen gehört. */ immerListe?: boolean }) {
  const { t } = useTranslation();
  const { angabeSetzen } = useRahmen();
  const optionen = konten.map((k) => ({ wert: k.id, text: k.stillgelegt ? t("neu.konten.stillgelegtName", { name: k.name }) : k.name }));
  if (konten.length <= ALS_KNOEPFE && !immerListe) return <Wahlknoepfe name={t("neu.konten.waehlen")} wert={wert} optionen={optionen} onWahl={angabeSetzen} />;
  return (
    <div className="n-feld">
      <Auswahl ariaLabel={t("neu.konten.waehlen")} wert={wert} optionen={optionen} aufAenderung={angabeSetzen} />
    </div>
  );
}
