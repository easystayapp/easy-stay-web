/**
 * Firestore adapter (Admin SDK) over the document format shared with the
 * EasyStay Android app — see ./schema.ts for the layout and the mapping.
 * Services never see this format: they get and give domain entities.
 */
import { FieldValue, type DocumentSnapshot, type Firestore } from "firebase-admin/firestore";
import { mapLink, parseRole, roleAfterRequest } from "@/lib/domain/owner";
import { summarize } from "@/lib/domain/rating";
import type { SearchFilters } from "@/lib/domain/search";
import type { ContactEvent, DailyViews, Property, Rating, SavedProperty, User } from "@/lib/domain/types";
import { adminDb } from "../../firebase-admin";
import type { NewProperty, PropertyPatch, Repositories, UserPatch } from "../types";
import { firestoreBatch, firestoreDocStore } from "../docstore";
import { ttlCache } from "../ttl-cache";
import { cacheEnabled, cachedRead, TAGS } from "../../cache";
import { createFirestoreContent } from "./content";
import {
  APP_OWNER_DEFAULTS,
  COLLECTIONS,
  cityIndex,
  contactOut,
  contactedIds,
  ms,
  ownerOut,
  ownerRequestOut,
  phoneOut,
  propertyIn,
  propertyOut,
  ratingIn,
  ratingOut,
  ratingSummaryOut,
  reviewId,
  savedIds,
  STATUS,
  tintFor,
  userIn,
  utcDayKey,
  type CityIndex,
  type Doc,
} from "./schema";

export { COLLECTIONS } from "./schema";

/**
 * How long one read of the live listings is reused on one server instance when the shared cache
 * can't hold it (outside Next, or too big) or for the sitemap's long list.
 */
export const CANDIDATES_TTL_MS = 30_000;

/** Lists up to this long go through the shared cache (tag `listings`); longer ones are read here. */
export const SHARED_CANDIDATES_MAX = 1000;
/** Fallback lifetime of the shared list, in case an invalidation is lost (each refresh reads it all). */
const CANDIDATES_REVALIDATE_S = 3600;
/** After a list was too big to share, how long to keep it per instance before trying again. */
const TOO_BIG_RETRY_MS = 10 * 60_000;

const firestore = (): Firestore => adminDb();

/** Firestore document ids can't contain "/"; keep keys readable and bounded. */
const safeKey = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 120);
const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function createFirestoreRepositories(): Repositories {
  const fs = firestore();
  const users = fs.collection(COLLECTIONS.users);
  const props = fs.collection(COLLECTIONS.properties);
  const drafts = fs.collection(COLLECTIONS.drafts);
  const reviews = fs.collection(COLLECTIONS.reviews);
  const contactRef = (id: string) => props.doc(id).collection("private").doc("contact");
  const content = createFirestoreContent(fs);

  // City names on listings are translated through the `cities` collection (cached briefly).
  let citiesCache: { at: number; idx: Promise<CityIndex> } | null = null;
  const cities = () => {
    if (!citiesCache || Date.now() - citiesCache.at > 60_000) {
      const idx = content.listCities().then(cityIndex);
      idx.catch(() => (citiesCache = null));
      citiesCache = { at: Date.now(), idx };
    }
    return citiesCache.idx;
  };

  async function getAll(refs: FirebaseFirestore.DocumentReference[]) {
    const out: DocumentSnapshot[] = [];
    for (const part of chunks(refs, 100)) if (part.length) out.push(...(await fs.getAll(...part)));
    return out;
  }

  const fromSnaps = async (snaps: DocumentSnapshot[]) => {
    const idx = await cities();
    return snaps.filter((s) => s.exists).map((s) => propertyIn(s.id, s.data()!, null, idx)).filter((p): p is Property => !!p);
  };

  /** Full listing (with private contact), whether published or a web draft. */
  async function load(id: string): Promise<{ property: Property; draft: boolean } | null> {
    const [snap, contact, idx] = await Promise.all([props.doc(id).get(), contactRef(id).get(), cities()]);
    if (snap.exists) {
      const p = propertyIn(id, snap.data()!, contact.exists ? contact.data()! : null, idx);
      return p ? { property: p, draft: false } : null;
    }
    const d = await drafts.doc(id).get();
    const p = d.exists ? propertyIn(id, d.data()!, null, idx) : null;
    return p ? { property: p, draft: true } : null;
  }

  const candidates = ttlCache<Property[]>(CANDIDATES_TTL_MS);
  const tooBigUntil = new Map<number, number>();

  const draftDoc = (p: Omit<Property, "id">, idx: CityIndex) => ({ ...propertyOut(p, idx), contact: contactOut(p) });

  async function writeUser(id: string, patch: UserPatch) {
    const data: Doc = {};
    if (patch.displayName !== undefined) data.name = patch.displayName;
    if (patch.email !== undefined) data.email = patch.email;
    if (patch.phone !== undefined) data.phone = phoneOut(patch.phone);
    if (patch.photoUrl !== undefined) data.photoUrl = patch.photoUrl;
    if (patch.updatedAt !== undefined) data.updatedAt = ms(patch.updatedAt);
    if (patch.owner !== undefined) {
      // Android treats any `ownerSettings` as "owner tools on", so turned-off settings are parked aside.
      const o = patch.owner ? ownerOut(patch.owner) : null;
      data.ownerSettings = o && patch.owner?.enabled ? o : FieldValue.delete();
      data.ownerSettingsOff = o && !patch.owner?.enabled ? o : FieldValue.delete();
    }
    await users.doc(id).set(data, { merge: true });
  }

  return {
    docs: (path) => firestoreDocStore(fs, path),
    batch: (ops) => firestoreBatch(fs, ops),
    content,
    users: {
      async get(id) {
        const s = await users.doc(id).get();
        return s.exists ? userIn(id, s.data()!) : null;
      },
      async getMany(ids) {
        const snaps = await getAll([...new Set(ids)].filter(Boolean).map((id) => users.doc(id)));
        return snaps.filter((s) => s.exists).map((s) => userIn(s.id, s.data()!));
      },
      async createIfMissing(user: User) {
        const ref = users.doc(user.id);
        return fs.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (snap.exists) return userIn(user.id, snap.data()!);
          tx.set(ref, {
            name: user.displayName,
            email: user.email,
            photoUrl: user.photoUrl,
            phone: phoneOut(user.phone),
            lastSignInAt: Date.now(),
            createdAt: ms(user.createdAt),
            updatedAt: ms(user.updatedAt),
          });
          return user;
        });
      },
      update: writeUser,
      async saveOwnerRequest(id, { request, owner, at }) {
        const ref = users.doc(id);
        return fs.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const role = parseRole(snap.get("role"));
          const next = roleAfterRequest(role);
          // Always a merge: a full overwrite would drop `role`, `saved` and the app's fields.
          const data: Doc = {
            phone: phoneOut(request.phone),
            // App-only switches get their defaults once, never overwriting a choice made in the app.
            ownerSettings: { ...(snap.get("ownerSettings") ? {} : APP_OWNER_DEFAULTS), ...ownerOut(owner) },
            ownerSettingsOff: FieldValue.delete(),
            ownerRequest: ownerRequestOut(request, mapLink(request.geo)),
            updatedAt: at.getTime(),
          };
          if (next !== role) {
            // The Worker sends the admins a notice and changes this to "sent".
            Object.assign(data, { role: next, ownerRequestedAt: at.getTime(), approvalNotice: "waiting" });
          }
          tx.set(ref, data, { merge: true });
          return next;
        });
      },
    },

    properties: {
      async get(id) {
        return (await load(id))?.property ?? null;
      },
      async getMany(ids) {
        const unique = [...new Set(ids)].filter(Boolean);
        return fromSnaps(await getAll(unique.map((id) => props.doc(id))));
      },
      async create(input: NewProperty) {
        const idx = await cities();
        if (input.status === "draft") {
          const ref = drafts.doc();
          await ref.set({ ...draftDoc(input, idx), tint: tintFor(ref.id) });
          return { ...input, id: ref.id };
        }
        const ref = props.doc();
        const batch = fs.batch();
        batch.set(ref, { ...propertyOut(input, idx), tint: tintFor(ref.id), totalViews: input.viewCount, periodViews: 0, dailyViews: {} });
        batch.set(contactRef(ref.id), contactOut(input));
        await batch.commit();
        return { ...input, id: ref.id };
      },
      async update(id, patch: PropertyPatch) {
        const found = await load(id);
        if (!found) throw new Error(`Property ${id} not found`);
        const { property: current, draft } = found;
        const next = { ...current, ...patch };
        const idx = await cities();

        if (draft && next.status !== "draft") {
          // Publishing a draft: it becomes a regular listing Android can see.
          const batch = fs.batch();
          batch.set(props.doc(id), { ...propertyOut(next, idx), tint: tintFor(id), totalViews: 0, periodViews: 0, dailyViews: {} });
          batch.set(contactRef(id), contactOut(next));
          batch.delete(drafts.doc(id));
          await batch.commit();
          return;
        }
        if (draft) {
          await drafts.doc(id).set(draftDoc(next, idx), { merge: true });
          return;
        }

        const before = propertyOut(current, idx);
        const after = propertyOut(next, idx);
        const changed: Doc = {};
        for (const [k, v] of Object.entries(after)) if (!sameValue(before[k], v)) changed[k] = v;
        // Android-only fields only move when the web value really changed.
        if ("houseNumber" in changed && !("landmark" in changed)) changed.landmark = "";
        if ("city" in changed) changed.state = after.state;
        if (patch.publishedAt !== undefined && !sameValue(ms(current.publishedAt), ms(next.publishedAt))) {
          changed.periodViews = 0; // a new 15-day window, as Android's repost does
        }
        const batch = fs.batch();
        if (Object.keys(changed).length) batch.update(props.doc(id), changed);
        if (!sameValue(contactOut(current), contactOut(next))) batch.set(contactRef(id), contactOut(next));
        await batch.commit();
      },
      async delete(id) {
        const batch = fs.batch();
        batch.delete(contactRef(id));
        batch.delete(props.doc(id));
        batch.delete(drafts.doc(id));
        await batch.commit();
      },
      async listByOwner(ownerId) {
        const [live, unpublished] = await Promise.all([
          props.where("ownerId", "==", ownerId).get(),
          drafts.where("ownerId", "==", ownerId).get(),
        ]);
        return [...(await fromSnaps(live.docs)), ...(await fromSnaps(unpublished.docs))];
      },
      async linkUnit(id, unitId, availableBeds) {
        await props.doc(id).update({ unitId, availableBeds });
      },
      async setSlug(id, slug) {
        await props.doc(id).update({ slug });
      },
      async transferOwner(fromOwnerId, toOwnerId) {
        const [live, unpublished] = await Promise.all([
          props.where("ownerId", "==", fromOwnerId).get(),
          drafts.where("ownerId", "==", fromOwnerId).get(),
        ]);
        // Two writes a listing; a batch holds 500. One person's listings are far fewer.
        if (live.size * 2 + unpublished.size > 450) throw new Error(`Too many listings to move at once (${live.size + unpublished.size})`);
        const batch = fs.batch();
        const at = Date.now();
        for (const d of live.docs) {
          batch.update(d.ref, { ownerId: toOwnerId, updatedAt: at });
          batch.set(contactRef(d.id), { ownerId: toOwnerId }, { merge: true });
        }
        for (const d of unpublished.docs) batch.update(d.ref, { ownerId: toOwnerId, "contact.ownerId": toOwnerId, updatedAt: at });
        await batch.commit();
        return [...live.docs, ...unpublished.docs].map((d) => d.id);
      },
      async findCandidates(_f: SearchFilters, limit) {
        // City and text are matched in memory: Android stores display names
        // ("Mumbai Metropolitan Region (MMR)") and no search tokens. So the query depends on
        // `limit` alone, and home, featured, top owners, search, suggestions and the landing
        // pages all share one read of it, kept in the shared cache until a listing changes.
        // These documents carry no contact numbers (those are in `private/contact`, which this
        // never loads). Visibility (expiry) is checked by each caller after this read.
        const read = async () => {
          const snap = await props.where("status", "==", STATUS.out("active")).orderBy("publishedAt", "desc").limit(limit).get();
          return fromSnaps(snap.docs);
        };
        const shared = cacheEnabled() && limit <= SHARED_CANDIDATES_MAX && (tooBigUntil.get(limit) ?? 0) < Date.now();
        const list = shared
          ? await cachedRead(
              {
                key: ["candidates", "v1", String(limit)],
                tags: [TAGS.listings],
                revalidate: CANDIDATES_REVALIDATE_S,
                onTooBig: () => tooBigUntil.set(limit, Date.now() + TOO_BIG_RETRY_MS),
              },
              read,
            )
          : await candidates.get(String(limit), read);
        return [...list]; // each caller sorts and slices a list of its own
      },
      async refreshRatingSummary(id) {
        // Live: the Worker owns `rating` (the shared rules refuse it from clients too).
        // Emulators have no Worker, so the server stands in for it there.
        if (!process.env.FIRESTORE_EMULATOR_HOST) return;
        const snap = await reviews.where("propertyId", "==", id).get();
        const list = snap.docs.map((d) => ratingIn(d.id, d.data())).filter((r): r is Rating => !!r);
        await props.doc(id).update({ rating: ratingSummaryOut(summarize(list)) });
      },
    },

    ratings: {
      async get(propertyId, userId) {
        const s = await reviews.doc(reviewId(propertyId, userId)).get();
        return s.exists ? ratingIn(s.id, s.data()!) : null;
      },
      async upsert(rating) {
        const id = reviewId(rating.propertyId, rating.userId);
        // A full overwrite, so a stored `verified` goes with it; the Worker checks the stay again.
        await reviews.doc(id).set(ratingOut(rating));
        return { ...rating, id, verified: false };
      },
      async listByProperty(propertyId) {
        // Equality filter only (no composite index); newest-first sorting happens in the service.
        const snap = await reviews.where("propertyId", "==", propertyId).limit(100).get();
        return snap.docs.map((d) => ratingIn(d.id, d.data())).filter((r): r is Rating => !!r);
      },
      async listByUser(userId) {
        const snap = await reviews.where("userId", "==", userId).get();
        return snap.docs.map((d) => ratingIn(d.id, d.data())).filter((r): r is Rating => !!r);
      },
      async listRecent(limit) {
        const snap = await reviews.orderBy("updatedAt", "desc").limit(limit).get();
        return snap.docs.map((d) => ratingIn(d.id, d.data())).filter((r): r is Rating => !!r);
      },
      async delete(propertyId, userId) {
        const ref = reviews.doc(reviewId(propertyId, userId));
        if (!(await ref.get()).exists) return false;
        await ref.delete();
        return true;
      },
    },

    contacts: {
      async get(propertyId, userId) {
        const s = await users.doc(userId).get();
        if (!contactedIds(s.data()).includes(propertyId)) return null;
        // Android keeps only the list of contacted listings, not when or how.
        const at = new Date(0);
        const event: ContactEvent = { id: `${propertyId}_${userId}`, propertyId, ownerId: "", userId, channels: [], count: 1, firstAt: at, lastAt: at };
        return event;
      },
      async record({ propertyId, userId }) {
        // `users.contacted` is also what the shared rules check before a rating.
        await users.doc(userId).set({ contacted: FieldValue.arrayUnion(propertyId) }, { merge: true });
      },
    },

    stays: {
      async stayedAt(unitId, userId) {
        const buildingId: unknown = (await fs.collection(COLLECTIONS.units).doc(unitId).get()).get("buildingId");
        if (typeof buildingId !== "string" || !buildingId) return false;
        const uids: unknown = (await fs.collection(COLLECTIONS.buildings).doc(buildingId).get()).get("tenantUids");
        return Array.isArray(uids) && uids.includes(userId);
      },
    },

    saved: {
      async listByUser(userId) {
        const d = (await users.doc(userId).get()).data();
        const times = (d?.savedAt as Record<string, number> | undefined) ?? {};
        // Android appends to `saved`; without a web timestamp, list order stands in for time.
        return savedIds(d).map<SavedProperty>((propertyId, i) => ({
          id: `${userId}_${propertyId}`,
          userId,
          propertyId,
          createdAt: new Date(times[propertyId] ?? i),
        }));
      },
      async save(userId, propertyId, at) {
        await users.doc(userId).set({ saved: FieldValue.arrayUnion(propertyId), savedAt: { [propertyId]: at.getTime() } }, { merge: true });
      },
      async remove(userId, propertyId) {
        await users.doc(userId).set({ saved: FieldValue.arrayRemove(propertyId), savedAt: { [propertyId]: FieldValue.delete() } }, { merge: true });
      },
    },

    views: {
      async recordUnique(propertyId, viewerKey, day, at) {
        const viewRef = fs.collection(COLLECTIONS.views).doc(`${propertyId}_${safeKey(viewerKey)}_${day}`);
        return fs.runTransaction(async (tx) => {
          if ((await tx.get(viewRef)).exists) return false;
          tx.create(viewRef, { propertyId, viewerKey, date: day, createdAt: at.getTime() });
          // Same counters Android's Details screen bumps.
          tx.update(props.doc(propertyId), {
            totalViews: FieldValue.increment(1),
            periodViews: FieldValue.increment(1),
            [`dailyViews.${utcDayKey(at)}`]: FieldValue.increment(1),
          });
          return true;
        });
      },
      async dailyCounts(propertyId, days) {
        const daily = ((await props.doc(propertyId).get()).get("dailyViews") as Record<string, number> | undefined) ?? {};
        return days.map<DailyViews>((date) => ({ propertyId, date, count: daily[date.replace(/-/g, "")] ?? 0 }));
      },
    },
  };
}
