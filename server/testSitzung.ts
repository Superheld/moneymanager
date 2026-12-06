// Nur für Tests: Gerät und Sitzung in EINER Zeichenkette führen und beim Senden zerlegen.
//
// Seit die Sitzung im Kopf `x-mm-sitzung` statt in einem Cookie reist, gehörten Cookie und
// Kopf getrennt in jede Anfrage. Die Tests führen beides als `mm_geraet=…; sitzung=<token>`
// (ein Wert je entsperrtem Fenster), und diese Funktion macht daraus die Köpfe, wie der
// Browser sie schickte: das Gerät als Cookie, die Sitzung im Kopf. Ein Eintrag
// `mm_sitzung=…` bleibt dabei ein Cookie — genau so ein altes mitgeschicktes Cookie soll der
// Server nicht mehr als Sitzung gelten lassen.

import { KOPF_SITZUNG } from "./sitzung";

const SITZUNG = /^\s*sitzung=([^;]+)\s*$/;

export function koepfeMit(cookieUndSitzung: string): Record<string, string> {
  const cookies: string[] = [];
  let sitzung: string | null = null;
  for (const teil of cookieUndSitzung.split(";")) {
    const treffer = SITZUNG.exec(teil);
    if (treffer) sitzung = treffer[1]!;
    else if (teil.trim()) cookies.push(teil.trim());
  }
  return { ...(cookies.length > 0 ? { cookie: cookies.join("; ") } : {}), ...(sitzung ? { [KOPF_SITZUNG]: sitzung } : {}) };
}

/** Die Sitzung aus dem Körper einer erfolgreichen Antwort als `sitzung=<token>`; `null`, wo es keine gibt. */
export async function sitzungAusAntwort(antwort: Response): Promise<string | null> {
  if (antwort.status !== 200) return null;
  const k = (await antwort.clone().json()) as { sitzung?: unknown };
  return typeof k.sitzung === "string" ? `sitzung=${k.sitzung}` : null;
}
