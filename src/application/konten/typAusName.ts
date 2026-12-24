// Die Art eines Kontos aus seinem Namen: ein Etikett, an dem keine Rechnung hängt, und deshalb
// darf es geraten sein. Wofür das Konto DA ist, wird gefragt und nie geraten.

import type { Kontotyp } from "../../core";

export function typAusName(name: string | undefined): Kontotyp {
  const n = (name ?? "").toLowerCase();
  if (n.includes("kreditkarte") || n.includes("credit")) return "Kreditkarte";
  if (n.includes("tagesgeld")) return "Tagesgeld";
  if (n.includes("bargeld") || n.includes("kasse")) return "Bargeld";
  return "Giro";
}
