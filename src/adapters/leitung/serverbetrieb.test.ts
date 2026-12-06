// Jeder ausgeschlossene Aufruf hat im Server-Betrieb genau eine Seite: lokal oder nicht da.

import { describe, expect, it } from "vitest";
import { AUSGESCHLOSSEN, ERLAUBT } from "./aufrufe";
import { LOKAL_IM_SERVERBETRIEB, NICHT_DA_IM_SERVERBETRIEB, seiteImServerbetrieb } from "./serverbetrieb";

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

  it("die Zuordnung im Einzelnen: Passphrase und Updater lokal, Bank und Export nicht da", () => {
    expect(seiteImServerbetrieb("zugangsstand")).toBe("lokal");
    expect(seiteImServerbetrieb("zeitsperre")).toBe("lokal");
    expect(seiteImServerbetrieb("aktualisierungInstallieren")).toBe("lokal");
    expect(seiteImServerbetrieb("bankAbrufen")).toBe("nichtDa");
    expect(seiteImServerbetrieb("bankzugaenge")).toBe("nichtDa");
    expect(seiteImServerbetrieb("bestandExport")).toBe("nichtDa");
    expect(seiteImServerbetrieb("konfigurationExport")).toBe("nichtDa");
  });

  it("jeder Eintrag nennt einen Grund", () => {
    for (const grund of [...Object.values(LOKAL_IM_SERVERBETRIEB), ...Object.values(NICHT_DA_IM_SERVERBETRIEB)]) {
      expect(grund.length).toBeGreaterThan(20);
    }
  });
});
