# Architecture Summary

## System Purpose
Make EasyStay's public pages fast and cheap to serve while keeping them in step with Firestore, which three writers change: the website, the Android app and the Worker.

## Repo Archetype
full_stack_product: one Next.js app on Vercel with server-side data access over a shared Firestore database, plus a new Cloud Function.

## Primary Containers or Modules
- Website (Next.js): renders public pages from cached reads and expires cache tags after its own writes.
- Vercel Data Cache: shared, tagged store of public read results.
- Vercel CDN: short (~10 s) edge copies of public JSON.
- Cache sync function: turns Firestore document changes into tags and sends them to the website.
- Cloud Firestore: system of record.

## Critical Flows
- Public read: CDN miss → website → Data Cache hit, or Firestore on miss → fill tagged entry.
- App or Worker write: Firestore → onDocumentWritten → cache sync function → signed POST /api/cache/invalidate → revalidateTag(expire 0) → next request reads fresh.
- Website write: write service → Firestore, then expire tags directly (the trigger arrives later and is harmless).

## Key Decisions
- [DEC-001] Use unstable_cache with tags on Vercel's shared Data Cache, not 'use cache' (which needs cacheComponents and is per-instance memory on serverless). | covers: data-cache,web-cached-reads,r-cached-datacache,component-web-app
- [DEC-002] Firestore onDocumentWritten Cloud Function is the sync source, so app and Worker writes expire the cache too. | covers: cache-sync-fn,r-firestore-fn,r-fn-web,r-fn-route,container
- [DEC-003] The invalidate endpoint requires an HMAC-SHA256 signature with a timestamp and accepts only known tag shapes. | covers: web-invalidate-route,r-fn-route
- [DEC-004] Website writes expire their tags immediately instead of waiting for the trigger. | covers: web-write-services,web-invalidator,r-writes-invalidator,r-invalidator-datacache
- [DEC-005] CDN keeps public listing JSON ~10 s (it can't be expired by tag); the Data Cache does the long-lived caching. | covers: cdn,r-cdn-web,r-seeker-cdn
- [DEC-006] Fallback lifetime on every cached read heals a missed signal (listings 5 min, catalog 1 h). | covers: web-cached-reads,data-cache
- [DEC-007] Only public, viewer-independent data is cached; signed-in and owner/admin reads stay uncached. | covers: web-public-reads,web-cached-reads

## Data Ownership Notes
- Listings, users, ratings, content: Cloud Firestore is the system of record; caches hold copies only.
- Derived fields (rating, featuredUntil): written by the Worker in Firestore.

## Major Risks or Unknowns
- Blaze plan needed for Cloud Functions.
- Candidate-set entry vs Vercel's 2 MB item limit as listings grow.
- A Function outage leaves app/Worker changes stale until the fallback lifetime.

## Recommended Next Reads
- `src/lib/server/repositories/firestore/index.ts`: today's per-instance candidate cache.
- `src/lib/server/http.ts`: CDN cache headers on public routes.

## Artifact Index
- `architecture/model.yaml`: canonical architecture model
- `architecture/views/system-context.yaml`: system context view
- `architecture/views/container.yaml`: caching and sync containers
- `architecture/views/component-web-app.yaml`: inside the website
