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
import { cacheEnabled, cachedRead } from "../../cache";
import { candidatesEntry, readCandidates } from "./candidates";
import { createFirestoreContent } from "./content";
import { withIndexFallback } from "./index-fallback";
import {
  amenitiesOut,
  COLLECTIONS,
  cityIndex,
  contactOut,
  contactedIds,
  date,
  ms,
  ownerRequestOut,
  ownerSettingsStored,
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

/** Lists up to this long go through the shared cache (see ./candidates.ts for its tags); longer ones are read here. */
export const SHARED_CANDIDATES_MAX = 1000;
/**
 * How long a shared list lives when the notice that a listing changed never arrives: a paused or
 * blocked listing is off every list within five minutes whatever was lost. Each refresh reads the
 * whole list again (up to its limit, per city), and only a list someone asks for is refreshed.
 */
export const CANDIDATES_REVALIDATE_S = 300;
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

  /** Full listing (with private contact), whether published or a web draft. `stored` is the document as it is. */
  async function load(id: string): Promise<{ property: Property; draft: boolean; stored: Doc } | null> {
    const [snap, contact, idx] = await Promise.all([props.doc(id).get(), contactRef(id).get(), cities()]);
    if (snap.exists) {
      const p = propertyIn(id, snap.data()!, contact.exists ? contact.data()! : null, idx);
      return p ? { property: p, draft: false, stored: snap.data()! } : null;
    }
    const d = await drafts.doc(id).get();
    const p = d.exists ? propertyIn(id, d.data()!, null, idx) : null;
    return p ? { property: p, draft: true, stored: d.data()! } : null;
  }

  /** The listing without `private/contact` (one read less), whether published or a web draft. */
  async function loadPublic(id: string): Promise<Property | null> {
    const [snap, idx] = await Promise.all([props.doc(id).get(), cities()]);
    const found = snap.exists ? snap : await drafts.doc(id).get();
    const p = found.exists ? propertyIn(id, found.data()!, null, idx) : null;
    // A draft keeps its contact inline: blank it too, so every caller gets the same shape.
    return p && { ...p, contact: { phone: "", whatsapp: null, method: "both" } };
  }

  const candidates = ttlCache<Property[]>(CANDIDATES_TTL_MS);
  const tooBigUntil = new Map<string, number>();

  const draftDoc = (p: Omit<Property, "id">, idx: CityIndex) => ({ ...propertyOut(p, idx), contact: contactOut(p) });

  async function writeUser(id: string, patch: UserPatch) {
    const data: Doc = {};
    if (patch.displayName !== undefined) data.name = patch.displayName;
    if (patch.email !== undefined) data.email = patch.email;
    if (patch.phone !== undefined) data.phone = phoneOut(patch.phone);
    if (patch.photoUrl !== undefined) data.photoUrl = patch.photoUrl;
    if (patch.updatedAt !== undefined) data.updatedAt = ms(patch.updatedAt);
    const owner = patch.owner;
    if (owner === undefined) {
      await users.doc(id).set(data, { merge: true });
      return;
    }
    // Android treats any `ownerSettings` as "owner tools on", so turned-off settings are parked
    // aside: the whole stored map, read in the same transaction, so the app's own fields (which
    // the web has no setting for) are still there when tools are turned on again.
    const ref = users.doc(id);
    await fs.runTransaction(async (tx) => {
      const stored = owner ? ownerSettingsStored((await tx.get(ref)).data(), owner, owner.enabled) : null;
      data.ownerSettings = stored && owner?.enabled ? stored : FieldValue.delete();
      data.ownerSettingsOff = stored && !owner?.enabled ? stored : FieldValue.delete();
      tx.set(ref, data, { merge: true });
    });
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
      async delete(id) {
        await users.doc(id).delete();
      },
      async saveOwnerRequest(id, { request, owner, at }) {
        const ref = users.doc(id);
        return fs.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const role = parseRole(snap.get("role"));
          const next = roleAfterRequest(role);
          // Always a merge: a full overwrite would drop `role`, `saved` and the app's fields.
          const data: Doc = {
            phone: phoneOut(request.phone),
            // Settings parked while tools were off come back whole. App-only switches get their
            // defaults once, never overwriting a choice made in the app.
            ownerSettings: ownerSettingsStored(snap.data(), owner, true),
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
      getPublic: loadPublic,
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
        const { property: current, draft, stored } = found;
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
        // Amenity codes the web doesn't know (a newer app's) stay on the listing.
        if ("amenities" in changed) changed.amenities = amenitiesOut(next.amenities, stored.amenities);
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
      async expireIfDue(id, now) {
        const ref = props.doc(id);
        return fs.runTransaction(async (tx) => {
          const d = (await tx.get(ref)).data();
          // Checked on what is stored now, not on the caller's copy: a repost made meanwhile stands.
          const expiresAt = date(d?.expiresAt);
          const due = !!d && STATUS.in(d.status) === "active" && !d.unitId && !!expiresAt && expiresAt.getTime() <= now.getTime();
          if (due) tx.update(ref, { status: STATUS.out("expired") });
          return due;
        });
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
      async findCandidates(_f: SearchFilters, limit, citySpellings = []) {
        // Read by city (the stored `city` is one of the spellings) and by nothing else: text is
        // matched in memory, as Android stores no search tokens. So the query depends on the city
        // and `limit` alone, and home, featured, top owners, search and suggestions of one city
        // share one read of it, kept in the shared cache until a listing of that city changes.
        // These documents carry no contact numbers (those are in `private/contact`, which this
        // never loads). Visibility (expiry) and the city are checked by each caller after this read.
        const entry = candidatesEntry(limit, citySpellings);
        const read = async () => fromSnaps((await readCandidates(props, limit, citySpellings)).docs);
        const shared = cacheEnabled() && limit <= SHARED_CANDIDATES_MAX && (tooBigUntil.get(entry.id) ?? 0) < Date.now();
        const list = shared
          ? await cachedRead(
              {
                key: entry.key,
                tags: entry.tags,
                revalidate: CANDIDATES_REVALIDATE_S,
                onTooBig: () => tooBigUntil.set(entry.id, Date.now() + TOO_BIG_RETRY_MS),
              },
              read,
            )
          : await candidates.get(entry.id, read);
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
        // The latest 100, not any 100: needs the composite index (propertyId asc, updatedAt desc)
        // from firestore.indexes.json. Until it is built, the plain query still answers.
        const of = reviews.where("propertyId", "==", propertyId);
        const snap = await withIndexFallback(
          "reviews by propertyId, updatedAt desc",
          () => of.orderBy("updatedAt", "desc").limit(100).get(),
          () => of.limit(100).get(),
        );
        const list = snap.docs.map((d) => ratingIn(d.id, d.data())).filter((r): r is Rating => !!r);
        return list.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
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
        // `days` are UTC days ("YYYY-MM-DD"), the same days `recordUnique` and the app count under ("yyyyMMdd").
        const daily = ((await props.doc(propertyId).get()).get("dailyViews") as Record<string, number> | undefined) ?? {};
        return days.map<DailyViews>((date) => ({ propertyId, date, count: daily[date.replace(/-/g, "")] ?? 0 }));
      },
    },
  };
}
