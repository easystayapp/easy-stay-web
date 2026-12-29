import type { AuthUser } from "../auth";
import type { Repositories } from "../repositories/types";
import { assertActive } from "./ops/guard";
import { buildingSlugs } from "./slugs";
import { buildingFromFirestore } from "@/lib/manage/mappers";

type Raw = { id: string } & Record<string, unknown>;
const MAX = 500;
/** A uid that is safe as one segment of `members.<uid>` (see ops/access.ts). */
const PATH_SAFE = /^[^.*~/[\]]+$/;

/** The link name of every property the caller owns or is a caretaker of, by building id. */
export async function propertyLinks(repos: Repositories, auth: AuthUser): Promise<{ slugs: Record<string, string> }> {
  await assertActive(repos, auth);
  const store = repos.docs<Raw>("buildings");
  const [own, kept] = await Promise.all([
    store.query({ where: [["ownerId", "==", auth.uid]], limit: MAX }),
    PATH_SAFE.test(auth.uid) ? store.query({ where: [[`members.${auth.uid}`, "==", "caretaker"]], limit: MAX }) : [],
  ]);
  const byId = new Map([...own, ...kept].map((d) => [d.id, d]));
  const buildings = [...byId.values()].flatMap((d) => buildingFromFirestore(d.id, d) ?? []);
  return { slugs: Object.fromEntries(await buildingSlugs(repos, buildings)) };
}
