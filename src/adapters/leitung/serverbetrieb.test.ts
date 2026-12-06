// Jeder ausgeschlossene Aufruf hat im Server-Betrieb genau eine Seite: lokal, nicht da oder als Auftrag.

import { describe, expect, it } from "vitest";
import { AUSGESCHLOSSEN, ERLAUBT } from "./aufrufe";
import { AUFTRAG_IM_SERVERBETRIEB, LOKAL_IM_SERVERBETRIEB, NICHT_DA_IM_SERVERBETRIEB, seiteImFenster, seiteImServerbetrieb } from "./serverbetrieb";

describe("Seiten im Server-Betrieb", () => {
  it("jeder ausgeschlossene Aufruf steht in genau einer der drei Listen", () => {
    for (const name of Object.keys(AUSGESCHLOSSEN)) {
      const treffer = [name in LOKAL_IM_SERVERBETRIEB, name in NICHT_DA_IM_SERVERBETRIEB, name in AUFTRAG_IM_SERVERBETRIEB].filter(Boolean).length;
      expect(treffer, `${name}: in ${treffer} Listen`).toBe(1);
    }
  });

  it("jeder Eintrag zeigt auf einen ausgeschlossenen Aufruf", () => {
    for (const name of [...Object.keys(LOKAL_IM_SERVERBETRIEB), ...Object.keys(NICHT_DA_IM_SERVERBETRIEB), ...Object.keys(AUFTRAG_IM_SERVERBETRIEB)]) {
      expect(name in AUSGESCHLOSSEN, name).toBe(true);
    }
  });

  it("erlaubte Aufrufe gehen zum Server", () => {
    for (const name of ERLAUBT) expect(seiteImServerbetrieb(name), name).toBe("server");
  });

  it("die Zuordnung im Einzelnen: Passphrase und Updater lokal, der Bankabruf als Auftrag, Adapter und Export nicht da", () => {
    expect(seiteImServerbetrieb("zugangsstand")).toBe("lokal");
    expect(seiteImServerbetrieb("zeitsperre")).toBe("lokal");
    expect(seiteImServerbetrieb("aktualisierungInstallieren")).toBe("lokal");
    // Der Abruf und die Prüfung eines Zugangs laufen seit 3c als Auftrag auf dem Server.
    expect(seiteImServerbetrieb("bankAbrufen")).toBe("auftrag");
    expect(seiteImServerbetrieb("bankzugangPruefen")).toBe("auftrag");
    for (const n of ["abrufAdapterFuer", "bankAbrufenMit", "bankzugangPruefenMit"]) expect(seiteImServerbetrieb(n), n).toBe("nichtDa");
    // Die Bankzugänge und ihre Zuordnungen gehen seit 3b zum Server.
    for (const n of ["bankzugaenge", "bankzugangSpeichern", "bankzugangLoeschen", "kontozuordnungen", "kontozuordnungenNachZugang", "kontozuordnungSpeichern", "kontozuordnungLoeschen"]) {
      expect(seiteImServerbetrieb(n), n).toBe("server");
    }
    expect(seiteImServerbetrieb("bestandExport")).toBe("nichtDa");
    expect(seiteImServerbetrieb("konfigurationExport")).toBe("nichtDa");
  });

  it("jeder Eintrag nennt einen Grund", () => {
    for (const grund of [...Object.values(LOKAL_IM_SERVERBETRIEB), ...Object.values(NICHT_DA_IM_SERVERBETRIEB), ...Object.values(AUFTRAG_IM_SERVERBETRIEB)]) {
      expect(grund.length).toBeGreaterThan(20);
    }
  });
});

describe("Seiten im Fenster (Browser, vom Server ausgeliefert)", () => {
  it("erlaubte Aufrufe gehen zum Server", () => {
    for (const name of ERLAUBT) expect(seiteImFenster(name), name).toBe("server");
  });

  it("es gibt kein „lokal“: jeder ausgeschlossene Aufruf ist dort nicht da — ausser dem Abruf, der als Auftrag läuft", () => {
    for (const name of Object.keys(AUSGESCHLOSSEN)) {
      expect(seiteImFenster(name), name).toBe(name in AUFTRAG_IM_SERVERBETRIEB ? "auftrag" : "nichtDa");
    }
  });

  it("im Einzelnen: Updater, Passphrase und Zeitsperre (im Server-Betrieb lokal) und Export fehlen; der Bankabruf ist ein Auftrag", () => {
    for (const name of ["aktualisierungInstallieren", "aktualisierungSuchen", "zugangsstand", "zugangEntsperren", "zeitsperre", "zeitsperreSetzen"]) {
      expect(seiteImServerbetrieb(name)).toBe("lokal");
      expect(seiteImFenster(name), name).toBe("nichtDa");
    }
    for (const name of ["abrufAdapterFuer", "bestandExport", "konfigurationExport"]) {
      expect(seiteImFenster(name), name).toBe("nichtDa");
    }
    for (const name of ["bankAbrufen", "bankzugangPruefen"]) expect(seiteImFenster(name), name).toBe("auftrag");
  });
});
