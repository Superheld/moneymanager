// Einen Bankzugang prüfen: anmelden, Bankparameter und Profil festhalten, je Konto den
// Saldo holen, die Hinweise der Bank einsammeln.
//
// Das stand bis hierher doppelt in der Oberfläche — in `BankzugaengeScreen.pruefen` und in
// `KontoAnlegenModal.verbinden` — und war damit Ablauf in einer Komponente, der nur dort
// lief. Als Use-Case läuft derselbe Ablauf in der Desktop-App (lokal) und auf dem Server
// (`server/abruf.ts`, für ein Gerät, das selbst keine Bank erreicht).
//
// **Read-only gegenüber den Buchungen:** geschrieben werden nur die Bankparameter und das
// Profil des Zugangs. Umsätze holt der Abruf (`abrufAusfuehren`).
//
// **Die PIN wird durchgereicht und nirgends abgelegt** — auch nicht in der Antwort. Die
// Antwort trägt bewusst NICHT den Zugang selbst: er kann einen Ausweis (`token`) tragen,
// und die Bankparameter sind gross und für die Anzeige ohne Wert. Wer sie braucht, liest
// den Zugang aus seinem Speicher.

import type { Abrufadapter, Bankkonto, Bankprofil, Bankzugang, TanFrager } from "./abrufPort";
import type { BankzugangRepository } from "./bankzugangPort";

/** Was eine Prüfung ergeben hat. */
export interface Bankzugangspruefung {
  /** Die Konten, wie die Bank sie meldet — samt Fähigkeitsmatrix. */
  readonly konten: readonly Bankkonto[];
  /**
   * Der Saldo je Konto in Cent, Schlüssel ist `Bankkonto.schluessel`. Ein Konto ohne Eintrag
   * hat keinen geliefert (nicht angeboten oder abgelehnt) — ein abgelehnter Saldo kippt die
   * Prüfung nicht, die Kontenliste ist die Hauptsache.
   */
  readonly salden: Readonly<Record<string, number>>;
  /** Rückmeldungen der Bank im Klartext (Code + Text), auch die harmlosen. */
  readonly hinweise: readonly string[];
  /** Nachrichten der Bank an den Nutzer. */
  readonly bankNachrichten: readonly string[];
  /** Name des benutzten TAN-Verfahrens, für die Anzeige. */
  readonly tanVerfahren?: string;
  /** Was diese Bank kann — dasselbe, was am Zugang gespeichert wurde. */
  readonly profil: Bankprofil;
}

export interface PruefungDeps {
  readonly adapter: Abrufadapter;
  readonly zugangRepo: BankzugangRepository;
}

export async function bankzugangPruefen(
  zugang: Bankzugang,
  pin: string,
  frageTan: TanFrager,
  deps: PruefungDeps,
): Promise<Bankzugangspruefung> {
  const sitzung = await deps.adapter.anmelden(zugang, pin, frageTan);

  // Das Profil geht mit: es ist aus denselben Parametern abgeleitet und wäre sonst genau
  // dann veraltet, wenn sich etwas geändert hat. Gespeichert wird VOR den Salden — ein
  // Abbruch dort soll die frischen Parameter nicht verwerfen.
  await deps.zugangRepo.speichern({
    ...zugang,
    bankparameter: sitzung.bankparameter(),
    profil: JSON.stringify(sitzung.profil),
  });

  const salden: Record<string, number> = {};
  for (const konto of sitzung.konten) {
    try {
      const s = await sitzung.saldo(konto);
      if (s) salden[konto.schluessel] = s.betrag;
    } catch {
      // Ein abgelehnter Saldo ist kein Grund, die Kontenliste nicht zu zeigen.
    }
  }

  return {
    konten: sitzung.konten,
    salden,
    hinweise: sitzung.hinweise,
    bankNachrichten: sitzung.bankNachrichten,
    tanVerfahren: sitzung.tanVerfahren,
    profil: sitzung.profil,
  };
}
