/**
 * The EasyStay-wide overview for the admin home page (admin guide §4.5).
 * Every number is a Firestore count aggregation on the raw collections the app
 * writes, so no documents are read. The filters stick to one range per query and
 * otherwise equality, which Firestore serves without composite indexes; a count
 * that still fails (say, a missing index) comes back as null on its own.
 */
import { istLastDays, istMonthRange } from "@/lib/domain/overview";
import type { AdminOverview, Count } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories, Where } from "../../repositories/types";
import { adminStats } from "./cases";
import { requireAdmin } from "./guard";

const TTL_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

const g = globalThis as unknown as { __easyStayOverview?: { at: number; value: AdminOverview } };

export async function platformOverview(
  repos: Repositories,
  auth: AuthUser,
  { now = new Date(), fresh = false }: { now?: Date; fresh?: boolean } = {},
): Promise<AdminOverview> {
  await requireAdmin(repos, auth);
  const hit = g.__easyStayOverview;
  if (!fresh && hit && now.getTime() - hit.at < TTL_MS) return hit.value;
  const value = await countEverything(repos, auth, now);
  g.__easyStayOverview = { at: now.getTime(), value };
  return value;
}

async function countEverything(repos: Repositories, auth: AuthUser, now: Date): Promise<AdminOverview> {
  const t = now.getTime();
  const weekAgo = t - 7 * DAY_MS;
  const [monthStart, monthEnd] = istMonthRange(now);
  const count = (path: string, where: Where[] = []): Promise<Count> =>
    repos.docs(path).count(where).catch((e: unknown) => {
      console.error(`overview: count ${path} ${JSON.stringify(where)} failed:`, e);
      return null;
    });
  const listings = (status: string) => count("properties", [["status", "==", status]]);

  const cities = await repos.content.listCities().catch(() => []);
  const [
    users, owners, signedIn7d, blocked, ownerRequests,
    allListings, live, paused, rented, expired, adminBlocked, posted7d,
    allStays, current, linked, activePlans, trialsEnding, planRequests, openReports,
    queues, perCity, trend,
  ] = await Promise.all([
    count("users"),
    count("users", [["role", "in", ["owner", "admin"]]]),
    count("users", [["lastSignInAt", ">=", weekAgo]]),
    count("users", [["role", "==", "blocked"]]),
    count("users", [["role", "==", "pending"]]),
    count("properties"),
    listings("ACTIVE"),
    listings("PAUSED"),
    listings("RENTED"),
    listings("EXPIRED"),
    count("properties", [["adminBlocked", "==", true]]),
    count("properties", [["publishedAt", ">=", weekAgo]]),
    count("tenancies"),
    count("tenancies", [["leftAt", "==", null]]),
    count("tenancies", [["leftAt", "==", null], ["linkedUid", "!=", null]]),
    count("users", [["plan.activeUntil", ">", t]]),
    count("users", [["trialEndsAt", ">=", monthStart], ["trialEndsAt", "<", monthEnd]]),
    count("planRequests"),
    count("reports", [["status", "==", "OPEN"]]),
    adminStats(repos, auth).catch((e: unknown) => {
      console.error("overview: web queues failed:", e);
      return null;
    }),
    // Equality filters only (city and status), which Firestore serves without a composite index.
    Promise.all(
      cities.map(async (c) => {
        const inCity = (status?: string): Where[] => [["city", "==", c.name], ...(status ? ([["status", "==", status]] as Where[]) : [])];
        const [total, live, rented, paused, expired] = await Promise.all([
          count("properties", inCity()),
          count("properties", inCity("ACTIVE")),
          count("properties", inCity("RENTED")),
          count("properties", inCity("PAUSED")),
          count("properties", inCity("EXPIRED")),
        ]);
        return { id: c.id, label: c.label, name: c.name, total, live, rented, paused, expired };
      }),
    ),
    // One range on one field per count, so no composite index is needed.
    Promise.all(istLastDays(now, 7).map(async ({ day, start, end }) => {
      const within = (field: string): Where[] => [[field, ">=", start], [field, "<", end]];
      const [listingsPosted, tenantsAdded, ownerRequests, movedIn, movedOut, visitsBooked, listingsExpired, reportsFiled] = await Promise.all([
        count("properties", within("publishedAt")),
        count("tenancies", within("createdAt")),
        count("users", within("ownerRequestedAt")),
        count("tenancies", within("joinedAt")),
        count("tenancies", within("leftAt")),
        count("visits", within("createdAt")),
        count("properties", within("expiresAt")),
        count("reports", within("createdAt")),
      ]);
      return { day, listingsPosted, tenantsAdded, ownerRequests, movedIn, movedOut, visitsBooked, listingsExpired, reportsFiled };
    })),
  ]);

  return {
    generatedAt: now.toISOString(),
    attention: {
      ownerRequests,
      planRequests,
      openReports,
      pendingVerifications: queues?.pendingVerifications ?? null,
      openCases: queues?.openCases ?? null,
      overdueCases: queues?.overdueCases ?? null,
      takedownsOpen: queues?.takedownsOpen ?? null,
    },
    queuesCapped: queues?.capped ?? false,
    people: { users, owners, signedIn7d, blocked },
    listings: { total: allListings, live, paused, rented, expired, blocked: adminBlocked, posted7d },
    stays: { total: allStays, current, linked },
    plans: { active: activePlans, trialsEndingThisMonth: trialsEnding },
    trend,
    cities: perCity.sort((a, b) => (b.live ?? -1) - (a.live ?? -1) || (b.total ?? -1) - (a.total ?? -1) || a.label.localeCompare(b.label)),
  };
}
