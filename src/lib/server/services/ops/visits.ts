/**
 * Visit requests, for the team: who asked to see which place, when, and where it stands. Seekers
 * and owners move a visit between themselves (the website and the app write `visits` directly),
 * so the team only reads; a super admin can remove one, with a reason, for a test or abuse.
 */
import { DomainError } from "@/lib/domain/errors";
import type { AdminVisit, AdminVisits } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { requireSuperAdmin } from "./admin-team";
import { audit, requireAdmin } from "./guard";
import { ms, str, text, usersRaw, type Raw } from "./team-shared";

const LIMIT = 300;
const store = (r: Repositories) => r.docs<Raw>("visits");

/** `filter.propertyId` or `filter.ownerId` narrows the list; otherwise the latest across EasyStay. */
export async function listAdminVisits(repos: Repositories, auth: AuthUser, filter: { propertyId?: string | null; ownerId?: string | null }): Promise<AdminVisits> {
  await requireAdmin(repos, auth);
  const by = filter.propertyId?.trim() ? (["propertyId", filter.propertyId.trim()] as const) : filter.ownerId?.trim() ? (["ownerId", filter.ownerId.trim()] as const) : null;
  // A narrowed list is sorted here, so it needs no composite index.
  const raw = by ? await store(repos).query({ where: [[by[0], "==", by[1]]], limit: LIMIT }) : await store(repos).query({ orderBy: ["createdAt", "desc"], limit: LIMIT });
  const owners = new Map((await usersRaw(repos).getMany([...new Set(raw.map((v) => str(v.ownerId)).filter((x): x is string => !!x))])).map((u) => [u.id, str(u.name)]));
  const items = raw
    .map((v): AdminVisit => {
      const ownerId = str(v.ownerId) ?? "";
      return {
        id: v.id,
        propertyId: str(v.propertyId) ?? "",
        propertyName: str(v.propertyName) ?? "",
        ownerId,
        ownerName: owners.get(ownerId) ?? null,
        seekerId: str(v.seekerUid) ?? "",
        seekerName: str(v.seekerName) ?? "",
        seekerPhone: str(v.seekerPhone) ?? "",
        date: ms(v.date) ?? 0,
        slot: str(v.slot) ?? "",
        note: str(v.note) ?? "",
        status: str(v.status) ?? "",
        lastBy: v.lastBy === "OWNER" ? "owner" : "seeker",
        createdAt: ms(v.createdAt) ?? 0,
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
  return { items, capped: raw.length >= LIMIT };
}

/** Body: { reason }. Super admin only. Neither side is told. */
export async function deleteAdminVisit(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>) {
  await requireSuperAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (!reason) throw new DomainError("invalid_input", "Say why this is being deleted.", { reason: "required" });
  const v = await store(repos).get(id);
  if (!v) throw new DomainError("not_found", "Visit not found.");
  await store(repos).delete(id);
  await audit(repos, { actorId: auth.uid, action: "visit.delete", targetType: "property", targetId: str(v.propertyId) ?? id, before: { seekerUid: v.seekerUid ?? null, ownerId: v.ownerId ?? null, status: v.status ?? null, date: v.date ?? null }, after: null, note: reason });
  return { ok: true };
}
