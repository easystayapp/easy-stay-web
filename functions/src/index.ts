/**
 * cacheSync: keeps the website's shared cache in step with Firestore.
 *
 * Every write to a document the website caches (from the website, the Android app, the Worker
 * or the console) triggers one of these functions. It works out which cache tags the write
 * changed (./tags.ts) and sends them, signed, to the website's POST /api/cache/invalidate, which
 * expires them. A failed send throws, so the event is retried; an event older than MAX_EVENT_AGE
 * is dropped instead, as the cache's fallback lifetime has covered it by then.
 *
 * Parameters (asked for on the first deploy, kept in functions/.env.<project> and Secret Manager):
 *   SITE_URL           the website's origin, e.g. https://easystay.example
 *   CACHE_SYNC_SECRET  shared with the website's CACHE_SYNC_SECRET
 */
import { logger } from "firebase-functions";
import { defineSecret, defineString } from "firebase-functions/params";
import { onDocumentWritten, type Change, type DocumentSnapshot, type FirestoreEvent } from "firebase-functions/v2/firestore";
import { signCacheSync } from "./sign";
import { forOlderSite, tagsFor, type Write } from "./tags";

const SITE_URL = defineString("SITE_URL", { description: "The website's origin, e.g. https://easystay.example (no trailing slash)" });
const CACHE_SYNC_SECRET = defineSecret("CACHE_SYNC_SECRET");

/** Retries stop after this: by then the cache's fallback lifetime has refreshed the data. */
const MAX_EVENT_AGE_MS = 60 * 60_000;
const TIMEOUT_MS = 10_000;

/** Same region as the Firestore database (a trigger must be). */
const options = {
  region: "asia-south1",
  retry: true,
  secrets: [CACHE_SYNC_SECRET],
  memory: "256MiB" as const,
  timeoutSeconds: 30,
  maxInstances: 10,
  concurrency: 20,
};

async function post(tags: string[]): Promise<Response> {
  const body = JSON.stringify({ tags });
  const at = Date.now();
  const url = `${SITE_URL.value().replace(/\/+$/, "")}/api/cache/invalidate`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-cache-sync-at": String(at),
      // Trimmed, as the website trims its copy: a newline pasted with the secret must not break every signature.
      "x-cache-sync-signature": signCacheSync(CACHE_SYNC_SECRET.value().trim(), at, body),
    },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return res;
}

async function send(tags: string[]): Promise<void> {
  let res = await post(tags);
  // 400: a tag the website doesn't know. A website deployed before the city tags (or rolled back
  // to then) refuses the whole request, the listing's own page included: send it what it knows.
  const older = res.status === 400 ? forOlderSite(tags) : null;
  if (older) {
    logger.warn("cacheSync: the website refused the city tags, sending the tag for every list", { tags });
    res = await post(older);
  }
  if (!res.ok) throw new Error(`invalidate answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

type Event = FirestoreEvent<Change<DocumentSnapshot> | undefined, Record<string, string>>;

function handler(write: (params: Record<string, string>) => Write) {
  return async (event: Event) => {
    const age = Date.now() - new Date(event.time).getTime();
    const w = write(event.params);
    const tags = tagsFor(w, event.data?.before.data(), event.data?.after.data());
    if (!tags.length) return;
    if (age > MAX_EVENT_AGE_MS) {
      logger.warn("cacheSync: dropping an old event", { kind: w.kind, id: w.id, ageMs: age, tags });
      return;
    }
    await send(tags);
    logger.debug("cacheSync: expired", { kind: w.kind, id: w.id, tags });
  };
}

const on = (document: string, write: (params: Record<string, string>) => Write) =>
  onDocumentWritten({ ...options, document }, handler(write));

export const cacheSyncProperty = on("properties/{id}", (p) => ({ kind: "property", id: p.id }));
export const cacheSyncPropertyContact = on("properties/{id}/private/contact", (p) => ({ kind: "propertyPrivate", id: p.id }));
export const cacheSyncUser = on("users/{id}", (p) => ({ kind: "user", id: p.id }));
export const cacheSyncReview = on("reviews/{id}", (p) => ({ kind: "review", id: p.id }));
export const cacheSyncSafety = on("propertySafety/{id}", (p) => ({ kind: "safety", id: p.id }));
export const cacheSyncCity = on("cities/{id}", (p) => ({ kind: "city", id: p.id }));
export const cacheSyncConfig = on("config/{id}", (p) => ({ kind: "content", id: p.id }));
export const cacheSyncContent = on("content/{id}", (p) => ({ kind: "content", id: p.id }));
