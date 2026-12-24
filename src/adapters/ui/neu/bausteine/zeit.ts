// Heute und Monate. Die Uhr gehört der Oberfläche (der Kern hat keine), und gefragt wird sie
// bei jedem Laden neu: eine App, die über Mitternacht offen bleibt, soll nicht von gestern rechnen.

import { useMemo } from "react";
import { toIso } from "../../../../application";
import { useEinstellungen } from "../../bausteine/einstellungenKontext";

const tag = (n: Date) => toIso({ y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() });

/** Der heutige Tag dieses Geräts, ISO. */
export function heute(): string {
  return tag(new Date());
}

/** Der Tag eines gespeicherten Zeitpunkts (UTC) auf diesem Gerät. */
export function tagVon(zeitpunkt: string): string {
  return tag(new Date(zeitpunkt));
}

/** Der Monat davor oder danach, „YYYY-MM". */
export function monatVersetzt(monat: string, um: -1 | 1): string {
  const [j, m] = monat.split("-").map(Number);
  const n = j * 12 + (m - 1) + um;
  return toIso({ y: Math.floor(n / 12), m: (n % 12) + 1, d: 1 }).slice(0, 7);
}

/** Ein Monat („YYYY-MM") in der Sprache des Haushalts: „Dezember 2026", „Dez. 2026", „Dez". */
export function useMonat(): { mitJahr: (monat: string) => string; kurzMitJahr: (monat: string) => string; name: (monat: string) => string; kurz: (monat: string) => string } {
  const { locale } = useEinstellungen();
  return useMemo(() => {
    const form = (o: Intl.DateTimeFormatOptions) => {
      const f = new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...o });
      return (monat: string) => {
        const [j, m] = monat.split("-").map(Number);
        return f.format(new Date(Date.UTC(j, m - 1, 1)));
      };
    };
    return { mitJahr: form({ month: "long", year: "numeric" }), kurzMitJahr: form({ month: "short", year: "numeric" }), name: form({ month: "long" }), kurz: form({ month: "short" }) };
  }, [locale]);
}
