// Eine Kategorie ändern, mit Kennung und Änderung: was nicht genannt ist, bleibt. Geprüft und
// geschrieben wird dort, wo auch angelegt wird (Name, kein Kreis im Baum).

import { FachlicherFehler, type Charakter, type Kategorie } from "../../core";
import type { KategorieRepository } from "../ports";
import { kategorieAnlegen } from "./kategorieAnlegen";

export interface Kategorieaenderung {
  readonly name?: string;
  /** `null`: sie steht danach ganz oben. */
  readonly elternId?: string | null;
  readonly charakter?: Charakter;
}

export async function kategorieAendern(repo: KategorieRepository, id: string, a: Kategorieaenderung): Promise<Kategorie> {
  const alle = await repo.alle();
  const k = alle.find((x) => x.id === id);
  if (!k || (a.elternId && !alle.some((x) => x.id === a.elternId))) throw new FachlicherFehler("kategorie.unbekannt");
  const elternId = a.elternId === undefined ? k.elternId : (a.elternId ?? undefined);
  return kategorieAnlegen(repo, { name: a.name ?? k.name, elternId, defaultCharakter: a.charakter ?? k.defaultCharakter }, id);
}
