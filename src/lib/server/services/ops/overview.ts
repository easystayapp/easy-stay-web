/**
 * The EasyStay-wide overview for the admin home page (admin guide §4.5).
 * Every number is a Firestore count aggregation on the raw collections the app
 * writes, so no documents are read. The filters stick to one range per query and
 * otherwise equality, which Firestore serves without composite indexes; a count
 * that still fails (say, a missing index) comes back as null on its own.
 */
import { DEFAULT_OVERVIEW_RANGE, istBuckets, istMonthRange, overviewBucket, type OverviewRange } from "@/lib/domain/overview";
import type { AdminAttentionCounts, AdminOverview, Count } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories, Where } from "../../repositories/types";
import { adminStats } from "./cases";
import { requireAdmin } from "./guard";
import { memoized } from "./memo";

/** The whole overview is kept five minutes per range; the queue badges, which the sidebar polls, 30 seconds. */
const TTL_MS = 5 * 60_000;
const ATTENTION_TTL_MS = 30_000;
const DAY_MS = 86_400_000;

type Options = { now?: Date; fresh?: boolean };

const counter = (repos: Repositories) => (path: string, where: Where[] = []): Promise<Count> =>
  repos.docs(path).count(where).catch((e: unknown) => {
    console.error(`overview: count ${path} ${JSON.stringify(where)} failed:`, e);
    return null;
  });

/**
 * The overview for the last `days` days (7, 28 or 90). Kept five minutes per range, and callers
 * arriving together share one count; `fresh` counts again. The queues come from the attention
 * counts (30 seconds, recounted after each action), so a queue cleared a minute ago shows as cleared.
 */
export async function platformOverview(
  repos: Repositories,
  auth: AuthUser,
  { now = new Date(), fresh = false, days = DEFAULT_OVERVIEW_RANGE }: Options & { days?: OverviewRange } = {},
): Promise<AdminOverview> {
  await requireAdmin(repos, auth);
  const [overview, queues] = await Promise.all([
    memoized(`overview:${days}`, TTL_MS, () => countEverything(repos, now, days), { now: now.getTime(), fresh }),
    attention(repos, auth, now, fresh),
  ]);
  return { ...overview, attention: queues.attention, queuesCapped: queues.queuesCapped };
}

/**
 * Only the queues that need someone (the sidebar's badges): six counts instead of the whole
 * overview. Kept 30 seconds; `fresh` (right after an action) counts again.
 */
export async function platformAttention(repos: Repositories, auth: AuthUser, { now = new Date(), fresh = false }: Options = {}): Promise<AdminAttentionCounts> {
  await requireAdmin(repos, auth);
  return attention(repos, auth, now, fresh);
}

const attention = (repos: Repositories, auth: AuthUser, now: Date, fresh: boolean) =>
  memoized("attention", ATTENTION_TTL_MS, () => countAttention(repos, auth, now, fresh), { now: now.getTime(), fresh });

async function countAttention(repos: Repositories, auth: AuthUser, now: Date, fresh: boolean): Promise<AdminAttentionCounts> {
  const count = counter(repos);
  const [ownerRequests, planRequests, openReports, queues] = await Promise.all([
    count("users", [["role", "==", "pending"]]),
    count("planRequests"),
    count("reports", [["status", "==", "OPEN"]]),
    adminStats(repos, auth, { fresh }).catch((e: unknown) => {
      console.error("overview: web queues failed:", e);
      return null;
    }),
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
  };
}

async function countEverything(repos: Repositories, now: Date, days: OverviewRange): Promise<Omit<AdminOverview, "attention" | "queuesCapped">> {
  const t = now.getTime();
  const since = t - days * DAY_MS;
  const [monthStart, monthEnd] = istMonthRange(now);
  const count = counter(repos);
  const listings = (status: string) => count("properties", [["status", "==", status]]);

  const cities = await repos.content.listCities().catch(() => []);
  const [
    users, owners, signedInInRange, blocked,
    allListings, live, paused, rented, expired, adminBlocked, postedInRange,
    allStays, current, linked, activePlans, trialsEnding,
    perCity, trend,
  ] = await Promise.all([
    count("users"),
    count("users", [["role", "in", ["owner", "admin"]]]),
    count("users", [["lastSignInAt", ">=", since]]),
    count("users", [["role", "==", "blocked"]]),
    count("properties"),
    listings("ACTIVE"),
    listings("PAUSED"),
    listings("RENTED"),
    listings("EXPIRED"),
    count("properties", [["adminBlocked", "==", true]]),
    count("properties", [["publishedAt", ">=", since]]),
    count("tenancies"),
    count("tenancies", [["leftAt", "==", null]]),
    count("tenancies", [["leftAt", "==", null], ["linkedUid", "!=", null]]),
    count("users", [["plan.activeUntil", ">", t]]),
    count("users", [["trialEndsAt", ">=", monthStart], ["trialEndsAt", "<", monthEnd]]),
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
    // One range on one field per count, so no composite index is needed. Eight counts per point:
    // 56 for 7 days, 224 for 28, and 104 for 90 (13 weekly points).
    Promise.all(istBuckets(now, days).map(async ({ day, start, end }) => {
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
    days,
    bucket: overviewBucket(days),
    people: { users, owners, signedInInRange, blocked },
    listings: { total: allListings, live, paused, rented, expired, blocked: adminBlocked, postedInRange },
    stays: { total: allStays, current, linked },
    plans: { active: activePlans, trialsEndingThisMonth: trialsEnding },
    trend,
    cities: perCity.sort((a, b) => (b.live ?? -1) - (a.live ?? -1) || (b.total ?? -1) - (a.total ?? -1) || a.label.localeCompare(b.label)),
  };
}
