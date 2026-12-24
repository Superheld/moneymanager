/** @vitest-environment jsdom */
// Keine Karte in einer Karte.
//
// `Card` trägt die Fläche der App — Hintergrund, Haarlinien-Rahmen, Innenabstände. Steckt
// eine in der anderen, liegen zwei Rahmen um dieselbe Sache, der Inhalt rückt zweimal ein,
// und die Trennung, die eine Karte leisten soll, wird zur Verschachtelung.
//
// Der Test steht hier, weil es beim Aufklappen zweimal passiert ist: eine Detailliste
// unter eine Tabelle zu setzen ist naheliegend — und die Tabelle steckt selbst schon in
// einer Karte, was man ihr im Code nicht ansieht. Geprüft wird am gerenderten DOM und
// nicht am Quelltext: die Verschachtelung entsteht erst dort, oft über zwei Dateien
// hinweg.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { frischeDb, pluginApi, rendere, sqlLaden } from "../../testwerkzeug/harness";
import { seedEinspielen } from "../../testwerkzeug/seedDaten";
import { Card } from "./bausteine";
import { TrainingBereich } from "./training/TrainingBereich";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  seedEinspielen(db, new Date(2026, 5, 15));
});

/**
 * Karten erkennt man an ihrer Fläche, nicht an einer Klasse: `Card` setzt sie als
 * Inline-Stil. Eine Klassenprüfung ginge daneben, sobald jemand die Karte umbaut — und
 * genau dann soll dieser Test noch stimmen.
 *
 * **Die Fläche allein reicht als Merkmal NICHT.** `var(--surface)` steht auch an Dingen,
 * die keine Karte sind und in einer stehen dürfen, etwa ein Kasten mit heller Fläche und
 * Rahmen. Der Radius entscheidet: `--r-xl` (18 px)
 * trägt im ganzen Projekt ausschliesslich `Card`, alles andere ist `--r-md` oder kleiner.
 * Mit der Fläche allein meldete dieser Test eine Verschachtelung, die keine war — und ein
 * Wächter, der schon bei richtigem Code rot ist, wird abgeschaltet.
 */
function alleKarten(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("div")].filter((d) => {
    const stil = d.getAttribute("style") ?? "";
    return stil.includes("var(--surface)") && stil.includes("var(--r-xl)");
  });
}
function verschachtelteKarten(): number {
  const karten = alleKarten();
  return karten.filter((k) => karten.some((andere) => andere !== k && andere.contains(k))).length;
}

describe("Karten liegen nebeneinander, nicht ineinander", () => {
  it("in jedem Register des Trainings", async () => {
    const nutzer = userEvent.setup();
    rendere(<TrainingBereich />);
    const reiter = await screen.findAllByRole("tab");
    expect(reiter.length).toBeGreaterThan(1);
    let karten = 0;
    for (const r of reiter) {
      await nutzer.click(r);
      await waitFor(() => expect(alleKarten().length).toBeGreaterThan(0));
      karten += alleKarten().length;
      expect(verschachtelteKarten(), r.textContent ?? "").toBe(0);
    }
    expect(karten).toBeGreaterThanOrEqual(reiter.length);
  });

  it("findet eine, wo eine steckt", () => {
    rendere(<Card title="Aussen"><Card title="Innen">x</Card></Card>);
    return waitFor(() => expect(verschachtelteKarten()).toBe(1));
  });
});
