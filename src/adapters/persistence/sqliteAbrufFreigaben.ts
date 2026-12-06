// Die offenen Freigaben des täglichen Abrufs, nur LESEND.
//
// Geschrieben wird die Tabelle allein vom Server (`server/zeitplan.ts`): nur er ruft ohne
// Menschen ab und merkt, dass die Bank eine Freigabe verlangte. Die Desktop-App legt die
// Tabelle mit an (Migration 96) und liest sie — leer — mit derselben Sicht wie ein Gerät am
// Server; so gibt es EINE Sicht auf den Abrufstand und keine Fallunterscheidung in der UI.

import type { FreigabenLeser } from "../../application/fints/abrufstand";
import { getDb } from "./db";

export const sqliteAbrufFreigabenLeser: FreigabenLeser = {
  async offene() {
    const db = await getDb();
    const zeilen = await db.select<{ zugang_id: string; freigabe_seit: string }[]>(
      "SELECT zugang_id, freigabe_seit FROM server_zeitplan_zugang WHERE freigabe_seit IS NOT NULL",
    );
    return zeilen.map((z) => ({ zugangId: z.zugang_id, seit: z.freigabe_seit }));
  },
};
