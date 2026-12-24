// Sammelbearbeitung — dieselbe Änderung an vielen Buchungen.
//
// Der Fall, für den es das gibt: nach einem Import stehen dreissig Zeilen desselben
// Händlers ohne Kategorie da. Einzeln durch den Dialog sind das dreissig Mal fünf Klicks.
//
// Zwei Regeln, die den Use-Case von einer Schleife über `buchungBearbeiten` unterscheiden:
//
//   1. **Nur gesetzte Felder wirken.** `undefined` heisst „nicht anfassen", nicht „leeren".
//      Sonst löschte eine Sammeländerung der Kategorie nebenbei alle Notizen. Die
//      Kategorie zu LEEREN bleibt möglich — dafür steht `kategorieId: null`, ein anderer
//      Wert als „nicht angegeben".
//   2. **Betrag, Datum und Konto sind nicht dabei.** Sie sind je Buchung verschieden;
//      ein gemeinsamer Wert wäre in fast allen Fällen falsch. Wer sie ändern will, öffnet
//      die einzelne Buchung.
//
// Der Charakter wird NICHT mitgesetzt: er folgt der Kategorie, und
// eine Buchung, deren Kategorie sich ändert, erbt ihn hier genauso.

import { FachlicherFehler, type IstBuchung, type Kategorie } from "../../core";
import type { BuchungenNachId, BuchungenSammelspeichern, KategorieRepository, LedgerPort } from "../ports";

export interface SammelAenderung {
  /** Neue Kategorie; `null` leert sie ausdrücklich, `undefined` lässt sie stehen. */
  kategorieId?: string | null;
  /** Neue Bezeichnung/Notiz; leerer String leert sie, `undefined` lässt sie stehen. */
  notiz?: string;
}

/**
 * Kann eine Kategorie an dieser Buchung stehen? Ein Umbuchungs-Bein verschiebt nur eigenes
 * Geld; eine Kategorie daran stünde gegen seinen Charakter `Umschichtung`.
 */
const traegtKategorie = (b: IstBuchung): boolean => !b.transferId;

/** Die Buchung mit dieser Kategorie; ohne `kategorie` mit keiner. Alles Übrige bleibt. */
function mitKategorie(b: IstBuchung, kategorie: Kategorie | undefined): IstBuchung {
  const wechselt = kategorie?.id !== b.kategorieId;
  return {
    ...b,
    kategorieId: kategorie?.id,
    // Die Herkunft beschreibt die KATEGORIE: sie springt nur um, wenn die sich tatsächlich
    // ändert. Wer nur die Bezeichnung setzt, trifft keine Kategorie-Entscheidung — und
    // entzieht die Buchung damit auch nicht der Automatik.
    kategorieHerkunft: wechselt ? "manuell" : b.kategorieHerkunft,
    // Der Charakter folgt der Kategorie, wie im Einzeldialog, auch an einer getrennten
    // Umbuchung: sie heisst bis dahin noch Umschichtung. Eine verbundene kommt nicht hierher
    // (`traegtKategorie`).
    charakter: wechselt && kategorie ? kategorie.defaultCharakter : b.charakter,
  };
}

/**
 * Setzt die Kategorie von Buchungen und hakt sie ab: wer sagt, wofür eine Zahlung war, hat
 * sie angesehen. `kategorieId` null heisst ausdrücklich keine (ungeplant).
 *
 * Dieselbe Änderung wie bei `buchungenSammelbearbeiten` (`mitKategorie`), mit zwei
 * Unterschieden, die beide am Aufrufer hängen: hinein kommen nur Kennungen, gelesen wird der
 * frische Stand — ein Bildschirm, der seit Minuten offen ist, schreibt so nichts Veraltetes
 * zurück. Und es gilt alles oder nichts: eine Umbuchung wird deshalb abgewiesen statt
 * übersprungen, sonst meldete der Aufruf Erfolg, ohne zugeordnet zu haben.
 */
export async function kategorieSetzen(
  deps: { readonly ledger: BuchungenNachId & BuchungenSammelspeichern; readonly kategorieRepo: KategorieRepository },
  istbuchungIds: readonly string[],
  kategorieId: string | null,
): Promise<void> {
  // Kommt im Server-Betrieb von aussen.
  if (!Array.isArray(istbuchungIds) || istbuchungIds.some((id) => typeof id !== "string")) {
    throw new Error("Ungültige Liste von Buchungen");
  }
  if (kategorieId !== null && typeof kategorieId !== "string") throw new Error("Ungültige Kategorie");
  const ids = [...new Set(istbuchungIds)];
  const [buchungen, kategorien] = await Promise.all([deps.ledger.nachIds(ids), kategorieId === null ? [] : deps.kategorieRepo.alle()]);
  const kategorie = kategorien.find((k) => k.id === kategorieId);
  if (kategorieId !== null && !kategorie) throw new FachlicherFehler("kategorie.waehlen");
  const gefunden = new Set(buchungen.map((b) => b.id));
  const fehlt = ids.find((id) => !gefunden.has(id));
  if (fehlt !== undefined) throw new FachlicherFehler("buchung.fehlt", { id: fehlt });
  if (!buchungen.every(traegtKategorie)) throw new FachlicherFehler("kategorie.umbuchung");
  // Was schon so dasteht, braucht keinen Eintrag im Journal: zwei Geräte ordnen dieselbe Liste zu.
  const zuSchreiben = buchungen.filter((b) => b.zuPruefen || b.kategorieId !== kategorie?.id);
  if (zuSchreiben.length > 0) {
    await deps.ledger.speichernViele(zuSchreiben.map((b) => ({ ...mitKategorie(b, kategorie), zuPruefen: undefined })));
  }
}

/**
 * Wendet `aenderung` auf alle `buchungen` an und speichert jede einzeln.
 *
 * Kein „alles oder nichts": das Repository schreibt Zeile für Zeile, und eine Klammer
 * darüber gäbe es hier so wenig wie bei den Migrationen (siehe CLAUDE.md — der Pool
 * verteilt jedes execute auf eine eigene Verbindung). Bricht es in der Mitte ab, ist der
 * Teil davor geschrieben; das ist der ehrlichere Zustand als eine Transaktion, die nur
 * so aussieht.
 *
 * Umbuchungs-Beine bleiben AUSSEN VOR: sie tragen keine Kategorie (sie verschieben nur
 * eigenes Geld), und eine ihnen aufgezwungene Kategorie stünde gegen den Charakter
 * `Umschichtung`. Sie werden übersprungen, nicht als Fehler gemeldet — wer dreissig
 * Zeilen markiert, hat vielleicht eine Umbuchung mitgegriffen, und deshalb soll nicht
 * die ganze Aktion scheitern.
 */
export async function buchungenSammelbearbeiten(
  ledger: LedgerPort,
  buchungen: readonly IstBuchung[],
  aenderung: SammelAenderung,
  kategorien: readonly Kategorie[],
): Promise<{ geaendert: number; uebersprungen: number }> {
  const setztKategorie = aenderung.kategorieId !== undefined;
  const setztNotiz = aenderung.notiz !== undefined;
  if (!setztKategorie && !setztNotiz) throw new FachlicherFehler("sammel.nichtsGewaehlt");

  const kategorie = aenderung.kategorieId
    ? kategorien.find((k) => k.id === aenderung.kategorieId)
    : undefined;
  if (aenderung.kategorieId && !kategorie) throw new FachlicherFehler("kategorie.waehlen");

  let geaendert = 0;
  let uebersprungen = 0;
  for (const b of buchungen) {
    if (setztKategorie && !traegtKategorie(b)) {
      uebersprungen++;
      continue;
    }
    await ledger.speichern({
      ...(setztKategorie ? mitKategorie(b, kategorie) : b),
      notiz: setztNotiz ? aenderung.notiz!.trim() || undefined : b.notiz,
    });
    geaendert++;
  }
  return { geaendert, uebersprungen };
}

