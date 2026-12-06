// Jeder ausgeschlossene Aufruf hat im Server-Betrieb genau eine Seite: lokal oder nicht da.

import { describe, expect, it } from "vitest";
import { AUSGESCHLOSSEN, ERLAUBT } from "./aufrufe";
import { LOKAL_IM_SERVERBETRIEB, NICHT_DA_IM_SERVERBETRIEB, seiteImFenster, seiteImServerbetrieb } from "./serverbetrieb";

describe("Seiten im Server-Betrieb", () => {
  it("jeder ausgeschlossene Aufruf steht in genau einer der beiden Listen", () => {
    for (const name of Object.keys(AUSGESCHLOSSEN)) {
      const lokal = name in LOKAL_IM_SERVERBETRIEB;
      const nichtDa = name in NICHT_DA_IM_SERVERBETRIEB;
      expect(lokal !== nichtDa, `${name}: lokal=${lokal}, nichtDa=${nichtDa}`).toBe(true);
    }
  });

  it("jeder Eintrag zeigt auf einen ausgeschlossenen Aufruf", () => {
    for (const name of [...Object.keys(LOKAL_IM_SERVERBETRIEB), ...Object.keys(NICHT_DA_IM_SERVERBETRIEB)]) {
      expect(name in AUSGESCHLOSSEN, name).toBe(true);
    }
  });

  it("erlaubte Aufrufe gehen zum Server", () => {
    for (const name of ERLAUBT) expect(seiteImServerbetrieb(name), name).toBe("server");
  });

  it("die Zuordnung im Einzelnen: Passphrase und Updater lokal, Bankabruf und Export nicht da", () => {
    expect(seiteImServerbetrieb("zugangsstand")).toBe("lokal");
    expect(seiteImServerbetrieb("zeitsperre")).toBe("lokal");
    expect(seiteImServerbetrieb("aktualisierungInstallieren")).toBe("lokal");
    expect(seiteImServerbetrieb("bankAbrufen")).toBe("nichtDa");
    expect(seiteImServerbetrieb("abrufAdapterFuer")).toBe("nichtDa");
    // Die Bankzugänge und ihre Zuordnungen gehen seit 3b zum Server.
    for (const n of ["bankzugaenge", "bankzugangSpeichern", "bankzugangLoeschen", "kontozuordnungen", "kontozuordnungenNachZugang", "kontozuordnungSpeichern", "kontozuordnungLoeschen"]) {
      expect(seiteImServerbetrieb(n), n).toBe("server");
    }
    expect(seiteImServerbetrieb("bestandExport")).toBe("nichtDa");
    expect(seiteImServerbetrieb("konfigurationExport")).toBe("nichtDa");
  });

  it("jeder Eintrag nennt einen Grund", () => {
    for (const grund of [...Object.values(LOKAL_IM_SERVERBETRIEB), ...Object.values(NICHT_DA_IM_SERVERBETRIEB)]) {
      expect(grund.length).toBeGreaterThan(20);
    }
  });
});

describe("Seiten im Fenster (Browser, vom Server ausgeliefert)", () => {
  it("erlaubte Aufrufe gehen zum Server", () => {
    for (const name of ERLAUBT) expect(seiteImFenster(name), name).toBe("server");
  });

  it("es gibt kein „lokal“: jeder ausgeschlossene Aufruf ist dort nicht da", () => {
    for (const name of Object.keys(AUSGESCHLOSSEN)) expect(seiteImFenster(name), name).toBe("nichtDa");
  });

  it("im Einzelnen: Updater, Passphrase und Zeitsperre (im Server-Betrieb lokal) und Bank und Export fehlen", () => {
    for (const name of ["aktualisierungInstallieren", "aktualisierungSuchen", "zugangsstand", "zugangEntsperren", "zeitsperre", "zeitsperreSetzen"]) {
      expect(seiteImServerbetrieb(name)).toBe("lokal");
      expect(seiteImFenster(name), name).toBe("nichtDa");
    }
    for (const name of ["bankAbrufen", "abrufAdapterFuer", "bestandExport", "konfigurationExport"]) {
      expect(seiteImFenster(name), name).toBe("nichtDa");
    }
  });
});
