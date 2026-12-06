// „Heute" für den Agenten: das Datum in Berlin, nicht in UTC.
//
// Der Container läuft in UTC. Zwischen 0:00 und 1:00 bzw. 2:00 Uhr deutscher Zeit ist es in
// UTC noch der Vortag — „der laufende Monat" und „was heute fällig ist" wären an jedem
// Monatsersten und jedem Abend um eine Nacht falsch. Die App rechnet auf dem Rechner des
// Nutzers in dessen Ortszeit; der Server tut es hier für Berlin, die Zeitzone des Haushalts
// (die App kennt keine andere Region, siehe `core/basis/region.ts`).
//
// Die Uhr kommt von aussen (`LeitungOptionen.jetzt`): ein Test stellt sie auf 23:30 UTC und
// sieht den nächsten Tag.

const ZEITZONE = "Europe/Berlin";

const format = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZEITZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** `YYYY-MM-DD` in Berlin. */
export function heuteInBerlin(jetzt: Date): string {
  const teile = Object.fromEntries(format.formatToParts(jetzt).map((t) => [t.type, t.value]));
  return `${teile.year}-${teile.month}-${teile.day}`;
}

const uhrFormat = new Intl.DateTimeFormat("en-GB", { timeZone: ZEITZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** `HH:MM` in Berlin — für den Zeitplan des täglichen Abrufs (`server/zeitplan.ts`). */
export function uhrzeitInBerlin(jetzt: Date): string {
  const teile = Object.fromEntries(uhrFormat.formatToParts(jetzt).map((t) => [t.type, t.value]));
  return `${teile.hour}:${teile.minute}`;
}
