/** @vitest-environment jsdom */
// Der Modal-Layer. Die ersten Zusicherungen waren alle schon einmal gebrochen und werden
// nur an einem VERSCHACHTELTEN Aufbau sichtbar — ein einzelner Dialog auf leerer Seite
// verhält sich in jedem Fall richtig; deshalb hat es lange niemand gemerkt. Sie stammen
// aus der Zeit des Eigenbaus und gelten unverändert, seit Base UI darunter liegt: genau
// dafür sind sie da.

import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n/i18n";
import { Modal } from "./Modal";
import { Button } from "./Button";
import { Datumsfeld } from "./Datumsfeld";
import { beiEnter } from "./beiEnter";

describe("Modal", () => {
  it("hängt am body und nicht dort, wo es im Baum steht", () => {
    // Der Rahmen steht für eine Tabellenzeile mit `opacity`: ein `position: fixed`-Kind
    // erbt sie, liegt im Stapel der Zeile statt über der Seite, und der Scrim deckt nur
    // die Tabelle ab. Ein Portal nimmt den Layer aus dem Baum — geprüft wird deshalb, dass
    // er ausserhalb des Rahmens landet.
    const { container } = render(
      <div style={{ opacity: 0.55 }} data-testid="zeile">
        <Modal title="Innen" onClose={() => {}}>Inhalt</Modal>
      </div>,
    );

    const dialog = screen.getByRole("dialog");
    expect(container.querySelector('[data-testid="zeile"]')?.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
  });

  it("schliesst mit Escape nur den obersten Dialog, nie den auslösenden", async () => {
    const geschlossen: string[] = [];
    const nutzer = userEvent.setup();

    // Der innere wird IM äusseren gerendert — genau so entsteht die Verschachtelung in
    // der App (ein Dialog, der einen zweiten öffnet).
    render(
      <Modal title="Aussen" onClose={() => geschlossen.push("aussen")}>
        <Modal title="Innen" onClose={() => geschlossen.push("innen")} z={60}>
          Inhalt
        </Modal>
      </Modal>,
    );

    await nutzer.keyboard("{Escape}");

    // Beim ersten Eigenbau hörte jeder Layer selbst am Fenster mit, und ein Tastendruck
    // schloss beide.
    expect(geschlossen).toEqual(["innen"]);
  });

  it("gibt Escape wieder an den darunter weiter, sobald der obere weg ist", async () => {
    const geschlossen: string[] = [];
    const nutzer = userEvent.setup();

    function Stapel() {
      const [innen, setInnen] = useState(true);
      return (
        <Modal title="Aussen" onClose={() => geschlossen.push("aussen")}>
          {innen && (
            <Modal title="Innen" onClose={() => { geschlossen.push("innen"); setInnen(false); }}>
              Inhalt
            </Modal>
          )}
        </Modal>
      );
    }
    render(<Stapel />);

    // Der innere geht — der äussere muss danach die nächste Escape bekommen, sonst wartet
    // er für immer auf eine Taste, die nie bei ihm ankommt.
    await nutzer.keyboard("{Escape}");
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    await nutzer.keyboard("{Escape}");

    expect(geschlossen).toEqual(["innen", "aussen"]);
  });

  it("schliesst über den Knopf, und der trägt einen Namen", async () => {
    const geschlossen: string[] = [];
    render(<Modal title="Titel" onClose={() => geschlossen.push("zu")}>Inhalt</Modal>);
    // Vorher hiess er für die Vorlesehilfe nur „✕".
    await userEvent.click(screen.getByRole("button", { name: i18n.t("shell.dialogSchliessen") }));
    expect(geschlossen).toEqual(["zu"]);
  });

  it("schliesst bei einem Klick neben den Kasten, aber nicht bei einem hinein", async () => {
    const geschlossen: string[] = [];
    render(<Modal title="Titel" onClose={() => geschlossen.push("zu")}><p>Inhalt</p></Modal>);

    // Der Fall, der sonst Eingaben kostet: ein Klick IM Dialog darf ihn nicht schliessen.
    await userEvent.click(screen.getByText("Inhalt"));
    await userEvent.click(screen.getByRole("heading", { name: "Titel" }));
    expect(geschlossen).toEqual([]);

    await userEvent.click(document.querySelector(".dialog-viewport") as HTMLElement);
    expect(geschlossen).toEqual(["zu"]);
  });

  it("ist über seinen Titel benannt", () => {
    render(<Modal title="Vertrag anlegen" subtitle="Schritt eins" onClose={() => {}}>Inhalt</Modal>);
    // Ohne Namen meldet eine Vorlesehilfe nur „Dialog". Der Eigenbau hatte keinen.
    expect(screen.getByRole("dialog", { name: "Vertrag anlegen" })).toBeInTheDocument();
    expect(screen.getByText("Schritt eins")).toBeInTheDocument();
  });

  it("zeigt kein Plus im Kopf — es stand auch beim Bearbeiten da", () => {
    render(<Modal title="Bearbeiten" onClose={() => {}}>Inhalt</Modal>);
    expect(screen.getByRole("dialog").textContent).not.toContain("+");
  });
});

describe("Modal — Warnung", () => {
  it("meldet sich als Warnung und bleibt bei einem Klick daneben stehen", async () => {
    const geschlossen: string[] = [];
    render(<Modal warnung title="Löschen?" onClose={() => geschlossen.push("zu")}>Weg ist weg</Modal>);
    expect(screen.getByRole("alertdialog", { name: "Löschen?" })).toBeInTheDocument();

    await userEvent.click(document.querySelector(".dialog-viewport") as HTMLElement);
    expect(geschlossen).toEqual([]);

    // Escape bleibt der ausdrückliche Weg hinaus.
    await userEvent.keyboard("{Escape}");
    expect(geschlossen).toEqual(["zu"]);
  });
});

describe("Modal — Fokus", () => {
  it("setzt den Fokus beim Öffnen ins erste Feld, nicht auf den Schliessknopf", async () => {
    render(
      <Modal title="Titel" onClose={() => {}}>
        <input aria-label="Betrag" />
      </Modal>,
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Betrag")));
  });

  it("nimmt das erste Feld zum Schreiben, auch wenn ein Knopf davor steht", async () => {
    // Der Fall, der gemeldet wurde: vorn steht eine Auswahl oder ein Umschalter (ein
    // Knopf), und der bekam den Fokus — beim Öffnen stand der Zeiger in keinem Feld.
    render(
      <Modal title="Titel" onClose={() => {}}>
        <button>Art wählen</button>
        <input type="checkbox" aria-label="Ankreuzen" />
        <input aria-label="Gesperrt" disabled />
        <input aria-label="Nur lesen" readOnly value="fest" onChange={() => {}} />
        {/* So hängt Base UI den Formularwert neben eine Auswahl: ein `input`, in das
            niemand schreibt. */}
        <input aria-hidden="true" tabIndex={-1} />
        <div hidden><input aria-label="Zugeklappt" /></div>
        <input aria-label="Betrag" />
      </Modal>,
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Betrag")));
  });

  it("nimmt auch ein mehrzeiliges Feld als Feld zum Schreiben", async () => {
    render(
      <Modal title="Titel" onClose={() => {}}>
        <button>Davor</button>
        <textarea aria-label="Notiz" />
      </Modal>,
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Notiz")));
  });

  it("nimmt ohne Feld das erste Ziel im Inhalt, nicht den Schliessknopf", async () => {
    render(
      <Modal title="Titel" onClose={() => {}} footer={<button>Im Fuss</button>}>
        <button>Erste Antwort</button>
        <button>Zweite Antwort</button>
      </Modal>,
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Erste Antwort" })));
  });

  it("nimmt das Feld mit data-erstes-feld, auch wenn ein anderes davor steht", async () => {
    render(
      <Modal title="Titel" onClose={() => {}}>
        <input aria-label="Erstes" />
        <input aria-label="Gemeint" data-erstes-feld />
      </Modal>,
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Gemeint")));
  });

  it("überspringt ein gesperrtes data-erstes-feld und nimmt das erste Feld zum Schreiben", async () => {
    render(
      <Modal title="Titel" onClose={() => {}}>
        <input aria-label="Gesperrt" data-erstes-feld disabled />
        <input aria-label="Frei" />
      </Modal>,
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Frei")));
  });

  describe("mit dem Finger als Hauptbedienung", () => {
    afterEach(() => {
      Reflect.deleteProperty(window, "matchMedia");
    });

    function touchStellen() {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: (media: string) => ({
          matches: media.includes("pointer: coarse"), media, onchange: null,
          addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
          addListener() {}, removeListener() {},
        }),
      });
    }

    it("fokussiert kein Schreibfeld, damit keine Tastatur aufspringt — der Fokus bleibt im Dialog", async () => {
      touchStellen();
      render(
        <Modal title="Titel" onClose={() => {}}>
          <input aria-label="Erstes" />
          <input aria-label="Gemeint" data-erstes-feld />
        </Modal>,
      );
      const dialog = await screen.findByRole("dialog");
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      expect(document.activeElement).not.toBe(screen.getByLabelText("Erstes"));
      expect(document.activeElement).not.toBe(screen.getByLabelText("Gemeint"));
    });

    it("schliesst mit Escape wie sonst", async () => {
      touchStellen();
      const zu = vi.fn();
      render(
        <Modal title="Titel" onClose={zu}>
          <input aria-label="Feld" />
        </Modal>,
      );
      await screen.findByRole("dialog");
      await userEvent.keyboard("{Escape}");
      expect(zu).toHaveBeenCalled();
    });
  });

  it("gibt den Fokus beim Schliessen an den Knopf zurück, der ihn geöffnet hat", async () => {
    // Vorher landete er auf <body>: wer mit der Tastatur arbeitet, fing oben neu an.
    function Seite() {
      const [offen, setOffen] = useState(false);
      return (
        <>
          <button onClick={() => setOffen(true)}>Öffnen</button>
          {offen && (
            <Modal title="Titel" onClose={() => setOffen(false)}>
              <input aria-label="Feld" />
            </Modal>
          )}
        </>
      );
    }
    const nutzer = userEvent.setup();
    render(<Seite />);
    const oeffnen = screen.getByRole("button", { name: "Öffnen" });
    await nutzer.click(oeffnen);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Feld")));
    await nutzer.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(oeffnen));
  });

  it("hält die Tabulatortaste im Dialog", async () => {
    const nutzer = userEvent.setup();
    render(
      <>
        <button>Dahinter</button>
        <Modal title="Titel" onClose={() => {}} footer={<button>Speichern</button>}>
          <input aria-label="Feld" />
        </Modal>
      </>,
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Feld")));
    // Base UI fängt den Fokus über Wächter-Elemente am Rand des Dialogs ab und leitet ihn
    // einen Tick später zurück — deshalb `waitFor` statt einer sofortigen Prüfung.
    for (let i = 0; i < 5; i++) {
      await nutzer.tab();
      await waitFor(() => expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull());
      expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "Dahinter", hidden: true }));
    }
  });
});

describe("Modal — Aufbau", () => {
  // Schmal füllt der Dialog den Bildschirm und wird zu drei Teilen, von denen nur der
  // mittlere scrollt (`.dialog-inhalt` in app.css). jsdom wendet keine Medienabfragen an;
  // geprüft wird deshalb, dass die drei Teile als solche dastehen — die Regeln selbst
  // stehen im Stylesheet.
  it("steht in drei Teilen: Kopf, Inhalt, Fuss", () => {
    render(<Modal title="Buchung" onClose={() => {}} footer={<button>Speichern</button>}>Feld</Modal>);
    const kasten = screen.getByRole("dialog");
    const teile = Array.from(kasten.children).map((k) => k.className);
    expect(teile).toEqual(["dialog-kopf", "dialog-inhalt", "dialog-fuss"]);
  });

  it("lässt den Fuss weg, wenn es keinen gibt", () => {
    render(<Modal title="Buchung" onClose={() => {}}>Feld</Modal>);
    expect(document.querySelector(".dialog-fuss")).toBeNull();
  });
});

describe("Modal — Enter löst die Hauptaktion aus", () => {
  /** Eine Pause, in der ein verzögerter Klick gefallen wäre — für die Fälle, in denen keiner fallen darf. */
  const abwarten = () => new Promise((fertig) => setTimeout(fertig, 30));

  it("speichert bei Enter in einem Eingabefeld", async () => {
    const gespeichert: string[] = [];
    function Dialog() {
      const [name, setName] = useState("");
      return (
        <Modal
          title="Titel"
          onClose={() => {}}
          footer={
            <>
              <Button variant="primary" onClick={() => gespeichert.push(name)}>Speichern</Button>
              <Button variant="link" onClick={() => gespeichert.push("abgebrochen")}>Abbrechen</Button>
            </>
          }
        >
          <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        </Modal>
      );
    }
    const nutzer = userEvent.setup();
    render(<Dialog />);
    await nutzer.type(screen.getByLabelText("Name"), "Vibora{Enter}");
    await waitFor(() => expect(gespeichert).toEqual(["Vibora"]));
  });

  it("hat den Wert eines Datumsfelds beim Speichern schon übernommen", async () => {
    // Das Datumsfeld übernimmt erst bei Enter (oder beim Verlassen). Löste der Dialog im
    // selben Ereignis aus, speicherte er den Stand von vor dem Tippen.
    const gespeichert: string[] = [];
    function Dialog() {
      const [datum, setDatum] = useState("2026-01-01");
      return (
        <Modal title="Titel" onClose={() => {}} footer={<Button variant="primary" onClick={() => gespeichert.push(datum)}>Speichern</Button>}>
          <Datumsfeld ariaLabel="Stichtag" wert={datum} aufAenderung={setDatum} />
        </Modal>
      );
    }
    const nutzer = userEvent.setup();
    render(<Dialog />);
    const feld = screen.getByLabelText("Stichtag");
    await nutzer.clear(feld);
    await nutzer.type(feld, "05.03.2026{Enter}");
    await waitFor(() => expect(gespeichert).toEqual(["2026-03-05"]));
  });

  it("lässt Enter in einem mehrzeiligen Feld einen Zeilenumbruch sein", async () => {
    const gespeichert: string[] = [];
    const nutzer = userEvent.setup();
    render(
      <Modal title="Titel" onClose={() => {}} footer={<Button variant="primary" onClick={() => gespeichert.push("ja")}>Speichern</Button>}>
        <textarea aria-label="Notiz" />
      </Modal>,
    );
    await nutzer.type(screen.getByLabelText("Notiz"), "eins{Enter}zwei");
    await abwarten();
    expect(gespeichert).toEqual([]);
    expect(screen.getByLabelText("Notiz")).toHaveValue("eins\nzwei");
  });

  it("gibt Enter aus einem verschachtelten Dialog nicht an den äusseren weiter", async () => {
    // Der innere hängt im Portal, aber React reicht seine Tasten den Komponentenbaum
    // hinauf — ohne die Prüfung speicherte die Suche im Kategorie-Wähler die Buchung.
    const gespeichert: string[] = [];
    const nutzer = userEvent.setup();
    render(
      <Modal title="Aussen" onClose={() => {}} footer={<Button variant="primary" onClick={() => gespeichert.push("aussen")}>Speichern</Button>}>
        <input aria-label="Aussenfeld" />
        <Modal title="Innen" onClose={() => {}} z={60}>
          <input aria-label="Innenfeld" />
        </Modal>
      </Modal>,
    );
    await nutzer.type(screen.getByLabelText("Innenfeld"), "x{Enter}");
    await abwarten();
    expect(gespeichert).toEqual([]);
  });

  it("löst die Hauptaktion des inneren Dialogs aus, wenn er eine hat", async () => {
    const gespeichert: string[] = [];
    const nutzer = userEvent.setup();
    render(
      <Modal title="Aussen" onClose={() => {}} footer={<Button variant="primary" onClick={() => gespeichert.push("aussen")}>Speichern</Button>}>
        <Modal title="Innen" onClose={() => {}} z={60} footer={<Button variant="primary" onClick={() => gespeichert.push("innen")}>Übernehmen</Button>}>
          <input aria-label="Innenfeld" />
        </Modal>
      </Modal>,
    );
    await nutzer.type(screen.getByLabelText("Innenfeld"), "x{Enter}");
    await waitFor(() => expect(gespeichert).toEqual(["innen"]));
    await abwarten();
    expect(gespeichert).toEqual(["innen"]);
  });

  it("tut nichts, solange die Hauptaktion gesperrt ist", async () => {
    const gespeichert: string[] = [];
    const nutzer = userEvent.setup();
    render(
      <Modal title="Titel" onClose={() => {}} footer={<Button variant="primary" laeuft onClick={() => gespeichert.push("ja")}>Speichern</Button>}>
        <input aria-label="Name" />
        {/* Der Griff in den Inhalt gilt nur OHNE Hauptaktion im Fuss — sonst umginge er die Sperre. */}
        <Button variant="primary" onClick={() => gespeichert.push("inhalt")}>Anlegen</Button>
      </Modal>,
    );
    await nutzer.type(screen.getByLabelText("Name"), "x{Enter}");
    await abwarten();
    expect(gespeichert).toEqual([]);
  });

  it("rät nicht zwischen zwei Hauptaktionen", async () => {
    const gespeichert: string[] = [];
    const nutzer = userEvent.setup();
    render(
      <Modal
        title="Titel"
        onClose={() => {}}
        footer={
          <>
            <Button variant="primary" onClick={() => gespeichert.push("eins")}>Eins</Button>
            <Button variant="primary" onClick={() => gespeichert.push("zwei")}>Zwei</Button>
          </>
        }
      >
        <input aria-label="Name" />
      </Modal>,
    );
    await nutzer.type(screen.getByLabelText("Name"), "x{Enter}");
    await abwarten();
    expect(gespeichert).toEqual([]);
  });

  it("nimmt ohne Fuss die eine Hauptaktion im Inhalt", async () => {
    const gespeichert: string[] = [];
    const nutzer = userEvent.setup();
    render(
      <Modal title="Titel" onClose={() => {}}>
        <input aria-label="Name" />
        <Button variant="primary" onClick={() => gespeichert.push("inhalt")}>Anlegen</Button>
      </Modal>,
    );
    await nutzer.type(screen.getByLabelText("Name"), "x{Enter}");
    await waitFor(() => expect(gespeichert).toEqual(["inhalt"]));
  });

  it("lässt Enter dem Feld, das sie selbst verbraucht — auch wenn es gerade ablehnt", async () => {
    // Ein TAN-Feld mit `beiEnter`: leer tut Enter nichts, gefüllt bestätigt sie GENAU
    // einmal. Unverbraucht schickte der Dialog die leere Eingabe trotzdem ab.
    const bestaetigt: string[] = [];
    function Dialog() {
      const [tan, setTan] = useState("");
      const senden = () => bestaetigt.push(tan);
      return (
        <Modal title="Titel" onClose={() => {}} footer={<Button variant="primary" onClick={senden}>Bestätigen</Button>}>
          <input aria-label="TAN" value={tan} onChange={(e) => setTan(e.target.value)} onKeyDown={beiEnter(senden, !!tan.trim())} />
        </Modal>
      );
    }
    const nutzer = userEvent.setup();
    render(<Dialog />);
    await nutzer.type(screen.getByLabelText("TAN"), "{Enter}");
    await abwarten();
    expect(bestaetigt).toEqual([]);

    await nutzer.type(screen.getByLabelText("TAN"), "4711{Enter}");
    await abwarten();
    expect(bestaetigt).toEqual(["4711"]);
  });

  it("lässt Enter auf einem Knopf dem Knopf", async () => {
    const gedrueckt: string[] = [];
    const nutzer = userEvent.setup();
    render(
      <Modal
        title="Titel"
        onClose={() => {}}
        footer={
          <>
            <Button variant="primary" onClick={() => gedrueckt.push("speichern")}>Speichern</Button>
            <Button variant="link" onClick={() => gedrueckt.push("abbrechen")}>Abbrechen</Button>
          </>
        }
      >
        <input type="checkbox" aria-label="Ankreuzen" />
      </Modal>,
    );
    screen.getByRole("button", { name: "Abbrechen" }).focus();
    await nutzer.keyboard("{Enter}");
    await abwarten();
    expect(gedrueckt).toEqual(["abbrechen"]);

    // Und ein Kästchen ist kein Eingabefeld: Enter darin speichert nicht.
    screen.getByLabelText("Ankreuzen").focus();
    await nutzer.keyboard("{Enter}");
    await abwarten();
    expect(gedrueckt).toEqual(["abbrechen"]);
  });
});
