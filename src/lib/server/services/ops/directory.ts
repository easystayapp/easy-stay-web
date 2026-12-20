/**
 * Read-only directories for the admin Owners and Tenants pages. Owners come from
 * `users` by role (admin guide §3); stays from `tenancies`, which only the app
 * writes (rooms and tenancies change together in its transactions), so nothing
 * here writes. Queries use one filter each and no composite index; sorting
 * happens in memory over at most LIST_LIMIT rows.
 */
import { DomainError } from "@/lib/domain/errors";
import type { AdminCappedList, AdminTenancyRow, AdminUserList, AdminUserListRow, AdminUserRow } from "@/types/api";
import type { AuthUser } from "../../auth";
import { PATHS, type Repositories, type Where } from "../../repositories/types";
import { accessFacts, accessFields } from "./access";
import { requireAdmin } from "./guard";
import { ms, str, userRow, usersRaw, type Raw } from "./team-shared";

export const LIST_LIMIT = 200;

const OWNER_ROLES = { approved: ["owner", "admin"], blocked: ["blocked"], rejected: ["rejected"] } as const;
export type OwnerStatus = keyof typeof OWNER_ROLES;

export async function listOwners(repos: Repositories, auth: AuthUser, status: unknown): Promise<AdminCappedList<AdminUserRow>> {
  await requireAdmin(repos, auth);
  if (typeof status !== "string" || !(status in OWNER_ROLES)) throw new DomainError("invalid_input", "Choose approved, blocked or rejected.");
  const roles = OWNER_ROLES[status as OwnerStatus];
  const where: Where = roles.length > 1 ? ["role", "in", [...roles]] : ["role", "==", roles[0]];
  const rows = await usersRaw(repos).query({ where: [where], limit: LIST_LIMIT + 1 });
  const items = rows.slice(0, LIST_LIMIT).map(userRow).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { items, capped: rows.length > LIST_LIMIT };
}

/** All users reads at most this many accounts in one go; the page filters and sorts them. */
export const USERS_LIMIT = 2000;

/**
 * Every account for the All users table, with its role (seeker, tenant, caretaker, owner or super admin),
 * when it joined and last signed in, and whether it is banned (`userMeta`). A seeker has no role, which Firestore can't query,
 * so filtering by role, plan and dates happens on the page over these rows.
 */
export async function listUsers(repos: Repositories, auth: AuthUser, { now = Date.now() }: { now?: number } = {}): Promise<AdminUserList> {
  await requireAdmin(repos, auth);
  const [rows, banned, facts] = await Promise.all([
    usersRaw(repos).query({ limit: USERS_LIMIT + 1 }),
    repos.docs<Raw>(PATHS.userMeta).query({ where: [["banned", "==", true]], limit: USERS_LIMIT }),
    accessFacts(repos, undefined, { now }),
  ]);
  const bannedIds = new Set(banned.map((m) => m.id));
  const items = rows.slice(0, USERS_LIMIT).map((u): AdminUserListRow => {
    const lastSignInAt = ms(u.lastSignInAt);
    return { ...userRow(u), ...accessFields(u, facts), joinedAt: ms(u.createdAt) ?? lastSignInAt, lastSignInAt, banned: bannedIds.has(u.id) };
  });
  items.sort((a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0) || a.id.localeCompare(b.id));
  return { items, capped: rows.length > USERS_LIMIT, rolesCapped: facts.capped };
}

export type StayStatus = "current" | "past";

export async function listTenancies(
  repos: Repositories,
  auth: AuthUser,
  status: unknown,
  { now = Date.now() }: { now?: number } = {},
): Promise<AdminCappedList<AdminTenancyRow>> {
  await requireAdmin(repos, auth);
  if (status !== "current" && status !== "past") throw new DomainError("invalid_input", "Choose current or past.");
  const rows = await repos.docs<Raw>("tenancies").query(
    status === "current"
      ? { where: [["leftAt", "==", null]], limit: LIST_LIMIT + 1 }
      : { where: [["leftAt", ">", 0]], orderBy: ["leftAt", "desc"], limit: LIST_LIMIT + 1 },
  );
  const page = rows.slice(0, LIST_LIMIT);
  const ids = (field: string) => [...new Set(page.map((r) => str(r[field])).filter((v): v is string => v !== null))];
  const [owners, buildings, units] = await Promise.all([
    usersRaw(repos).getMany(ids("ownerId")),
    repos.docs<Raw>("buildings").getMany(ids("buildingId")),
    repos.docs<Raw>("units").getMany(ids("unitId")),
  ]);
  const byId = (docs: Raw[]) => new Map(docs.map((d) => [d.id, d]));
  const [ownerOf, buildingOf, unitOf] = [byId(owners), byId(buildings), byId(units)];

  const items = page.map((t): AdminTenancyRow => {
    const joinedAt = ms(t.joinedAt);
    const leftAt = ms(t.leftAt);
    const notice = t.notice as Record<string, unknown> | null | undefined;
    const noticeDate = ms(notice?.date);
    const current = leftAt === null;
    return {
      id: t.id,
      name: str(t.name) ?? "",
      phone: str(t.phone),
      ownerId: String(t.ownerId ?? ""),
      ownerName: str(ownerOf.get(String(t.ownerId))?.name),
      buildingId: buildingOf.has(String(t.buildingId)) ? String(t.buildingId) : null,
      building: str(buildingOf.get(String(t.buildingId))?.name),
      unit: str(unitOf.get(String(t.unitId))?.number),
      bed: str(t.bed),
      rent: Number(t.rent ?? 0),
      deposit: Number(t.deposit ?? 0),
      joinedAt,
      leftAt,
      dueDay: rentDueDay(t.dueDay, joinedAt),
      linkedUid: str(t.linkedUid),
      notice: current && noticeDate !== null ? { date: noticeDate, byTenant: notice?.by === "TENANT", confirmed: notice?.confirmed === true } : null,
      unpaid: current ? unpaidMonths(t, joinedAt, now) : [],
      endReason: str(t.endReason),
    };
  });
  if (status === "current") items.sort((a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0));
  return { items, capped: rows.length > LIST_LIMIT };
}

const IST_MS = 5.5 * 3_600_000;

/** Calendar month in India, as the app keys rent payments: "202612". */
export function monthKey(at: number): string {
  const d = new Date(at + IST_MS);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const nextMonth = (key: string) => {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(4));
  return m === 12 ? `${y + 1}01` : `${y}${String(m + 1).padStart(2, "0")}`;
};

/** Same rule as the app: the set due day, else the day they joined (at most the 28th). */
function rentDueDay(dueDay: unknown, joinedAt: number | null): number | null {
  if (typeof dueDay === "number" && dueDay >= 1 && dueDay <= 28) return dueDay;
  return joinedAt === null ? null : Math.min(28, new Date(joinedAt + IST_MS).getUTCDate());
}

/** Months from when the stay was added to EasyStay up to now that aren't marked paid, newest first (the app's `unpaid`). */
function unpaidMonths(t: Raw, joinedAt: number | null, now: number): string[] {
  const start = Math.max(joinedAt ?? 0, ms(t.createdAt) ?? 0);
  if (!start) return [];
  const paid = (t.payments ?? {}) as Record<string, unknown>;
  const end = monthKey(now);
  const out: string[] = [];
  for (let m = monthKey(start); m <= end; m = nextMonth(m)) if (!(m in paid)) out.push(m);
  return out.reverse();
}
