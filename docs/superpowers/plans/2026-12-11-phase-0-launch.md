# Phase 0 (pre-launch) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make today's single Next.js web app follow the EasyStay mobile app's data rules before the 1 January 2027 launch:
- Hide listings EasyStay has blocked.
- Show featured listings first.
- Send reports where the app and admin see them.
- Stop the web-only enquiry chat.
- Publish `/delete-account`, and use the app's texts for `/terms` and `/privacy`.
- Offer Sign in with Apple.

**Architecture:** This works inside the current app: domain (`src/lib/domain`), Firestore mapping (`src/lib/server/repositories/firestore/schema.ts`), services (`src/lib/server/services`) and React pages. Server writes keep using the Admin SDK; the move to the client SDK happens after launch. Every new field and write follows `~/easystay_flutter/project_guide/WEBSITE_DEVELOPER_GUIDE.md`.

**Tech Stack:** Next.js 16, React 19, TypeScript 6, firebase 13 / firebase-admin 13, Vitest (added in Task 1). Tests run against the in-memory data backend (`createMemoryRepositories`).

**Spec:** `docs/superpowers/specs/2026-12-11-three-sites-monorepo-design.md`, §9 Phase 0 step 2 and §12. Read it together with this plan.

## Global Constraints

- The branch is `feat/phase-0-launch`. Commit after each task, and end commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before writing Next.js code, read the relevant guide in `node_modules/next/dist/docs/` (`AGENTS.md`). Next 16 uses `proxy.ts`, not middleware.
- **Times and money:** times in Firestore are epoch milliseconds (numbers) and money is whole rupees.
- **Fields the web reads but never writes:**
  - Worker-owned: `rating`, `unitId`, `availableBeds`, `contactCount`, `featuredUntil`.
  - Set by EasyStay: `adminBlocked`, `adminBlockReason`, `adminBlockNotified`.
- **Visibility:** a listing is publicly visible only when `status == "ACTIVE"`, `expiresAt > now` and `adminBlocked != true` (guide §3).
- **Featured:** a listing is featured while `featuredUntil > Date.now()`. Featured listings come first in search results, in the chosen sort among themselves, with a "Featured" chip (guide §6).
- **`reports/{propertyId}_{uid}` document:** exactly the keys `propertyId`, `ownerId`, `reporterUid`, `reason` (`FAKE` | `WRONG_INFO` | `SCAM` | `OTHER`), `text` (≤ 500 characters), `createdAt` (ms), `status: "OPEN"`. Then send the Worker event `{"type":"report","id":"<propertyId>_<uid>"}`. A person can't report their own listing (`firestore.rules` `match /reports`).
- **Blocked-owner copy:** exactly `Blocked by EasyStay: {adminBlockReason}`.
- **Input needed from Shyam before Task 6 ships:** the values for the `[SQUARE BRACKET]` placeholders in the three legal texts in `~/easystay_flutter/project_guide/website/`:
  - `[SUPPORT EMAIL]`, `[SUPPORT PHONE]`
  - `[LEGAL NAME OF THE BUSINESS]`, `[ADDRESS]`, `[CITY]`
  - `[GRIEVANCE OFFICER NAME]`
  - `[DATE]` (effective date)
  - `[NUMBER]`: the deletion reply time in days in `delete-account.html`, and the phone number in `privacy-policy.html`

  The guide's README says to have the texts checked before publishing; they aren't legal advice.
- **Apple button:** shows only when `NEXT_PUBLIC_APPLE_SIGN_IN === "1"`. The Apple provider isn't enabled in Firebase Auth yet (checked 2026-12-11; only `google.com` is on).

## Review Focus

1. **A blocked listing reached by a direct link** (`/properties/<id>`, saved list, sitemap): seekers get "no longer available", while the owner still sees it with the block notice. The test is in Task 2.
2. **A featured listing that has expired or is paused:** it must not appear at all. Featured status never overrides visibility. The test is in Task 1.
3. **Reporting your own listing, or reporting twice:** an own listing gets refused. A second report replaces the first (same document id) and puts `status` back to `OPEN`. The test is in Task 4.
4. **An old browser tab posting to `/api/enquiries` after the chat is hidden:** it gets a clear refusal, and nothing is written. The test is in Task 5.
5. **`/delete-account` when the `pages/delete-account` document doesn't exist in production:** the page still renders, from the built-in seed text. The test is in Task 6.

**Spec item 2.6, already true (verified 2026-12-11; Task 7 pins the reserved fields with tests):**
- `users` writes merge (`firestore/index.ts:107`, `saveOwnerRequest`). `createIfMissing` writes in full only when the document doesn't exist.
- Listings with a `unitId` are read-only (`properties.ts:202` `MANAGED_IN_APP`). Task 2 adds a test.
- The `listing`, `contact` and `rating` events are sent (`events.ts:67`, `engagement.ts:63`, `engagement.ts:140`).

Not covered: the drafts and HOTEL types stay as they are (dropped after launch, spec §12). Public sign-in is already Google-only, which item 8 of the spec covers (verified: `signInWithEmailAndPassword` only appears in `src/app/admin-site/login/page.tsx`).

---

### Task 1: Test harness + read `adminBlocked` / `featuredUntil`, hide blocked listings, featured first

**Files:**
- Create: `vitest.config.ts`, `src/test/setup.ts`, `src/test/factories.ts`
- Modify: `package.json` (devDependency `vitest`, script `"test": "vitest run"`)
- Modify: `src/lib/domain/types.ts` (`Property`, around lines 185–203)
- Modify: `src/lib/domain/listing.ts:13-20`
- Modify: `src/lib/domain/search.ts:271-283`
- Modify: `src/lib/server/repositories/firestore/schema.ts` (`propertyIn`, around lines 98–150)
- Modify: every place that builds a `Property` literal (`npm run typecheck` lists them, e.g. `src/lib/server/seed/demo.ts`, `src/lib/server/services/properties.ts` `createProperty`)
- Test: `src/lib/domain/listing.test.ts`, `src/lib/domain/search.test.ts`, `src/lib/server/repositories/firestore/schema.test.ts`

**Interfaces:**
- Produces, in `src/lib/domain/types.ts`, on `Property`:
  - `adminBlocked: boolean`
  - `adminBlockReason: string | null`
  - `featuredUntil: Date | null`

  New listings created by the web set these to `false`, `null` and `null`.
- Produces, in `listing.ts`:
  - `isPubliclyVisible(p: Pick<Property, "status" | "expiresAt" | "adminBlocked">, now?: Date): boolean`
  - `isFeatured(p: Pick<Property, "featuredUntil">, now?: Date): boolean`
- Produces, in `search.ts`: `sortProperties(items: Property[], sort: SearchSort, from?: GeoPoint | null, now?: Date): Property[]`. It keeps its current order rules, after a stable featured-first split.
- Produces, in `src/test/factories.ts`: `makeProperty(overrides?: Partial<Property>): Property`. This is a valid live PG listing with `status: "active"`, `expiresAt` 10 days from now, `adminBlocked: false`, `featuredUntil: null`, city `"Hyderabad"`.

- [ ] **Step 1: Add the harness.**
  - Run `npm i -D vitest`.
  - `vitest.config.ts`: `environment: "node"`, `setupFiles: ["src/test/setup.ts"]`, alias `@` → `./src`.
  - `src/test/setup.ts`:
    - Set `process.env.DATA_BACKEND = "memory"`, `process.env.DEMO_SEED = "0"` and `process.env.EASYSTAY_WORKER_URL = "off"`.
    - In `beforeEach`, reset the memory store with `delete (globalThis as any).__easyStayMemory`.
  - Add `"test": "vitest run"` to `package.json`.

- [ ] **Step 2: Write the failing tests.**

```ts
// src/lib/domain/listing.test.ts
test("blocked listing is not public", () => {
  expect(isPubliclyVisible(makeProperty({ adminBlocked: true, adminBlockReason: "Fake photos" }))).toBe(false);
});
test("live unblocked listing is public", () => expect(isPubliclyVisible(makeProperty())).toBe(true));
test("featured only while featuredUntil is in the future", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  expect(isFeatured(makeProperty({ featuredUntil: new Date("2026-12-21T00:00:00Z") }), now)).toBe(true);
  expect(isFeatured(makeProperty({ featuredUntil: new Date("2026-12-19T00:00:00Z") }), now)).toBe(false);
  expect(isFeatured(makeProperty({ featuredUntil: null }), now)).toBe(false);
});

// src/lib/domain/search.test.ts
test("featured come first, chosen sort kept inside each group", () => {
  const now = new Date();
  const soon = new Date(now.getTime() + 86_400_000);
  const a = makeProperty({ id: "a", rent: 9000 });
  const b = makeProperty({ id: "b", rent: 7000, featuredUntil: soon });
  const c = makeProperty({ id: "c", rent: 5000 });
  const d = makeProperty({ id: "d", rent: 8000, featuredUntil: soon });
  expect(sortProperties([a, b, c, d], "rent_asc", null, now).map((p) => p.id)).toEqual(["b", "d", "c", "a"]);
});
test("expired featured listing never matches filters", () => {
  const p = makeProperty({ featuredUntil: new Date(Date.now() + 86_400_000), expiresAt: new Date(Date.now() - 1000) });
  expect(matchesFilters(p, emptyFilters("Hyderabad"))).toBe(false);
});

// src/lib/server/repositories/firestore/schema.test.ts
test("propertyIn reads adminBlocked, adminBlockReason, featuredUntil", () => {
  const idx = cityIndex([{ id: "hyd", name: "Hyderabad", label: "Hyderabad", state: "Telangana" } as any]);
  const p = propertyIn("p1", { type: "PG_HOSTEL", status: "ACTIVE", ownerId: "o1", city: "Hyderabad",
    adminBlocked: true, adminBlockReason: "Fake photos", featuredUntil: 1798761600000 }, null, idx)!;
  expect(p.adminBlocked).toBe(true);
  expect(p.adminBlockReason).toBe("Fake photos");
  expect(p.featuredUntil?.getTime()).toBe(1798761600000);
  const q = propertyIn("p2", { type: "ROOM", status: "ACTIVE", ownerId: "o1", city: "Hyderabad" }, null, idx)!;
  expect([q.adminBlocked, q.adminBlockReason, q.featuredUntil]).toEqual([false, null, null]);
});
```

- [ ] **Step 3: Run `npm test`.** Expected: FAIL, because `isFeatured` isn't exported, `adminBlocked` doesn't exist on `Property`, and so on.

- [ ] **Step 4: Implement.**
  - Add the three fields to `Property`.
  - `propertyIn` sets `adminBlocked: d.adminBlocked === true`, `adminBlockReason: string or null`, and `featuredUntil: date(d.featuredUntil)`.
  - `propertyOut` stays unchanged and must not write these fields; Task 7 tests that.
  - `isPubliclyVisible` returns `false` when `p.adminBlocked`.
  - `sortProperties` sorts as today, then splits stably with featured first, using `isFeatured(p, now)`.
  - Fix every `Property` literal that `npm run typecheck` reports, using `false`/`null`/`null`.

- [ ] **Step 5: Run `npm test && npm run typecheck`.** Expected: all tests pass, with 0 type errors.

- [ ] **Step 6: Commit** with the message `feat: read adminBlocked/featuredUntil, hide blocked listings, featured first`.

### Task 2: Blocked listings, from the seeker's and the owner's side

**Files:**
- Modify: `src/lib/server/services/properties.ts`
  - `getPropertyDetail` (around line 146) and `applyAction` (around line 290)
  - Add an exported constant `BLOCKED_PREFIX = "Blocked by EasyStay: "`
- Modify: `src/lib/server/services/mappers.ts`
  - `toOwnerListing` (line 101) and `toEditable` (line 165)
- Modify: `src/types/api.ts`
  - `OwnerListing` (line 231) and `EditableProperty` (line 256)
- Modify: the owner listing UI. That's `src/components/profile/my-listings-section.tsx` and the listing edit/manage page under `src/app/(site)/my-listings/[id]/`, where Repost, Resume and Publish are shown.
- Test: `src/lib/server/services/properties.test.ts`

**Interfaces:**
- Consumes: `Property.adminBlocked` and `adminBlockReason` (Task 1), plus `makeProperty`.
- Produces:
  - `OwnerListing.adminBlockReason: string | null` and `EditableProperty.adminBlockReason: string | null`. Both are non-null only when the listing is blocked; a blocked listing with no reason gets `"No reason given"`.
  - `applyAction` throws `DomainError("forbidden", \`Blocked by EasyStay: ${reason}\`)` for `publish`, `resume` and `repost` on a blocked listing. `pause`, `mark_rented` and `confirm_available` still work, and so does editing details.

- [ ] **Step 1: Write the failing tests.** They use `createMemoryRepositories()`, a stored owner user (role `owner`, with `ownerSettings`), and an `AuthUser` built as a plain object for that uid.

```ts
test("seeker gets not_found for a blocked listing", async () => {
  /* store makeProperty({ id: "p1", ownerId: "o1", adminBlocked: true, adminBlockReason: "Fake photos" }) */
  await expect(getPropertyDetail(repos, "p1", seekerAuth)).rejects.toMatchObject({ code: "not_found" });
});
test("owner still opens their blocked listing", async () => {
  await expect(getPropertyDetail(repos, "p1", ownerAuth)).resolves.toBeTruthy();
});
test.each(["publish", "resume", "repost"])("%s refused while blocked", async (action) => {
  await expect(applyAction(repos, ownerAuth, "p1", action)).rejects.toThrow("Blocked by EasyStay: Fake photos");
});
test("a listing with a unitId stays read-only", async () => {
  /* store makeProperty({ id: "p2", ownerId: "o1", unitId: "u1" }) */
  await expect(applyAction(repos, ownerAuth, "p2", "pause")).rejects.toThrow(MANAGED_IN_APP);
});
test("pause still allowed while blocked", async () => {
  await expect(applyAction(repos, ownerAuth, "p1", "pause")).resolves.toMatchObject({ adminBlockReason: "Fake photos" });
});
test("owner list shows the block reason", async () => {
  const r = await listOwnerListings(repos, ownerAuth);
  expect(r.items.find((i) => i.id === "p1")?.adminBlockReason).toBe("Fake photos");
});
```

- [ ] **Step 2: Run `npx vitest run src/lib/server/services/properties.test.ts`.** Expected: FAIL. The owner-side assertions fail because `adminBlockReason` is undefined and the actions aren't refused. The seeker test may already pass because of Task 1; that's fine.

- [ ] **Step 3: Implement.**
  - In `applyAction`, run the blocked check after `loadChangeable` and before `assertNotHidden`.
  - Have the mappers set `adminBlockReason`.
  - In the owner UI, a blocked listing shows a red notice reading `Blocked by EasyStay: {reason}` and hides Repost, Resume and Publish. Edit stays available.

- [ ] **Step 4: Run `npm test && npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat: blocked listings hidden from seekers; owners see the reason and can't repost`.

### Task 3: "Featured" chip on listing cards

**Files:**
- Modify: `src/types/api.ts` (`PropertyCard`, line 51)
- Modify: `src/lib/server/services/mappers.ts` (`toCard`, line 41)
- Modify: `src/components/property/property-card.tsx`
- Test: `src/lib/server/services/mappers.test.ts`

**Interfaces:**
- Consumes: `isFeatured` (Task 1).
- Produces: `PropertyCard.featured: boolean`. `PropertyDetail` extends `PropertyCard`, so it inherits it.

- [ ] **Step 1: Write the failing test.**

```ts
test("toCard marks featured listings", () => {
  expect(toCard(makeProperty({ featuredUntil: new Date(Date.now() + 86_400_000) })).featured).toBe(true);
  expect(toCard(makeProperty()).featured).toBe(false);
});
```

- [ ] **Step 2: Run `npx vitest run src/lib/server/services/mappers.test.ts`.** Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `toCard` sets `featured: isFeatured(p)`.
  - The card shows a "Featured" chip next to the existing availability and safety chips, using the existing chip styling in `property-card.tsx`.

- [ ] **Step 4: Run `npm test && npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat: Featured chip on listing cards`.

### Task 4: Reports go to `reports` + the `report` event

**Files:**
- Modify: `src/lib/domain/ops.ts`: add `toAppReportReason` next to `REPORT_REASONS` (line 274).
- Modify: `src/lib/server/services/events.ts`:
  - Add `{ type: "report"; id: string }` to `WorkerEvent` (line 17).
  - Export `workerUrl`.
- Modify: `src/lib/server/services/ops/cases.ts` (`fileCase`, line 18)
- Test: `src/lib/server/services/ops/cases.test.ts`

**Interfaces:**
- Produces:
  - `toAppReportReason(r: ReportReason): "FAKE" | "WRONG_INFO" | "SCAM" | "OTHER"`. It maps `fake` → `FAKE`, `wrong_info` → `WRONG_INFO`, `scam` → `SCAM`, and everything else → `OTHER`.
  - `fileCase` with `kind: "report"` and `targetType: "property"` still writes its `cases` record, because today's admin queue stays (spec §6.5). It also writes `reports/{propertyId}_{uid}` with the exact keys from Global Constraints, then calls `sendEvent(auth, { type: "report", id })`.
  - If `auth.uid` is the listing's `ownerId`, it throws `DomainError("forbidden", "You can't report your own listing.")` and writes nothing.

- [ ] **Step 1: Write the failing tests.** For the event assertion:
  - Set `process.env.EASYSTAY_WORKER_URL = "https://worker.test"`.
  - Stub `fetch` with `vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")))`.
  - Since `after()` throws outside a request, `sendEvent` posts immediately.

```ts
test("report writes the app's reports doc and sends the event", async () => {
  await fileCase(repos, seekerAuth, { kind: "report", targetType: "property", targetId: "p1", reason: "unsafe", details: "No fire exit" });
  const doc = await repos.docs<any>("reports").get("p1_s1");
  expect(doc).toMatchObject({ propertyId: "p1", ownerId: "o1", reporterUid: "s1", reason: "OTHER", text: "No fire exit", status: "OPEN" });
  expect(Object.keys(doc).filter((k) => k !== "id").sort()).toEqual(["createdAt", "ownerId", "propertyId", "reason", "reporterUid", "status", "text"]);
  expect(typeof doc.createdAt).toBe("number");
  const body = JSON.parse((fetch as any).mock.calls.at(-1)[1].body);
  expect(body).toEqual({ type: "report", id: "p1_s1" });
});
test("reporting again replaces the doc and reopens it", async () => {
  await repos.docs("reports").merge("p1_s1", { status: "DONE" });
  await fileCase(repos, seekerAuth, { kind: "report", targetType: "property", targetId: "p1", reason: "fake", details: "" });
  expect(await repos.docs<any>("reports").get("p1_s1")).toMatchObject({ reason: "FAKE", status: "OPEN" });
});
test("owner can't report own listing", async () => {
  await expect(fileCase(repos, ownerAuth, { kind: "report", targetType: "property", targetId: "p1", reason: "fake" })).rejects.toMatchObject({ code: "forbidden" });
  expect(await repos.docs("reports").get("p1_o1")).toBeNull();
});
test("text is cut to 500 characters", async () => {
  await fileCase(repos, seekerAuth, { kind: "report", targetType: "property", targetId: "p1", reason: "scam", details: "x".repeat(800) });
  expect((await repos.docs<any>("reports").get("p1_s1")).text).toHaveLength(500);
});
```

- [ ] **Step 2: Run `npx vitest run src/lib/server/services/ops/cases.test.ts`.** Expected: FAIL, because no `reports` doc is written.

- [ ] **Step 3: Implement.** In `fileCase`, check that the listing exists (`repos.properties.get`) and that its owner isn't the caller before any write. Write the report with `repos.docs("reports").set(id, …)`, which replaces the document.

- [ ] **Step 4: Run `npm test && npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat: listing reports also go to the app's reports collection with the report event`.

### Task 5: Turn off the web-only enquiry chat and web visit booking

**Files:**
- Modify: `src/lib/server/services/ops/enquiries.ts`:
  - `sendEnquiry` (line 90)
  - Add the exported constant `ENQUIRIES_OFF = "Messages are off on EasyStay. Call or WhatsApp the owner instead."`
- Modify: `src/app/(site)/properties/[id]/property-details.tsx`. Remove the "Book a visit" buttons (lines ~202 and ~492), the "Chat" button (~405), "Questions? Ask the owner" (~447), the `EnquiryDialog` render (~509) and its state. WhatsApp and Call stay.
- Modify: `src/app/(site)/profile/page.tsx:134` and `src/app/(site)/owner/page.tsx:~110`, to remove the "Enquiries & visits" and "Direct enquiries" entries.
- Modify: `next.config.ts`: add `redirects()` sending `/inbox` and `/inbox/:id` to `/profile` (`permanent: false`).
- Test: `src/lib/server/services/ops/enquiries.test.ts`

**Interfaces:**
- Produces: `sendEnquiry` always throws `DomainError("conflict", ENQUIRIES_OFF)` before reading or writing anything. Existing threads stay readable until they're deleted after launch.

- [ ] **Step 1: Write the failing test.**

```ts
test("new enquiries are refused and nothing is written", async () => {
  await expect(sendEnquiry(repos, seekerAuth, { propertyId: "p1", message: "Hi" })).rejects.toMatchObject({ code: "conflict", message: ENQUIRIES_OFF });
  expect(await repos.docs("enquiries").query({ where: [], limit: 10 })).toEqual([]);
});
```

- [ ] **Step 2: Run `npx vitest run src/lib/server/services/ops/enquiries.test.ts`.** Expected: FAIL.

- [ ] **Step 3: Implement** the refusal and the UI removals above. Drop the imports that become unused (`CalendarPlus`, `EnquiryDialog`, and so on), so that `npm run lint` passes.

- [ ] **Step 4: Run `npm test && npm run typecheck && npm run lint`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat: turn off web-only enquiry chat and visit booking; contact is call/WhatsApp like the app`.

### Task 6: Legal pages: `/delete-account`, and the app's texts for `/terms` and `/privacy`

**Files:**
- Create: `src/lib/server/seed/legal.ts`:
  - `export const LEGAL = { supportEmail, supportPhone, legalName, address, city, grievanceOfficer, effectiveDate, deletionReplyDays }` (all strings), holding Shyam's values (Global Constraints).
  - `LEGAL_PAGES: Page[]`: `terms`, `privacy`, `delete-account`.
- Modify: `src/lib/server/seed/content.ts`: `SEED_PAGES` takes `terms` and `privacy` from `LEGAL_PAGES` instead of its own drafts.
- Modify: `src/lib/server/services/content.ts` (`getPage`, line 55)
- Create: `src/app/(site)/delete-account/page.tsx`
- Modify: `src/components/layout/site-footer.tsx` (add the link next to Terms and Privacy)
- Modify: `next.config.ts`. Keep `/delete-account` **out of** the noindex list; it must load without signing in.
- Test: `src/lib/server/services/content.test.ts`

**Interfaces:**
- Produces: `getPage(repos, slug)`:
  - For the three legal slugs, it always returns the `LEGAL_PAGES` entry and ignores any stored `pages/{slug}` document. This is Claude's call: the texts must match what the app links to, so they live in code and change through review, not in the CMS.
  - For any other slug, it returns the stored page, or `null`. The `/admin` content editor shows the three legal slugs as read-only, with the note "Managed in code (matches the app)".
- Page copy: a direct translation of the three HTML files in `~/easystay_flutter/project_guide/website/` into `Page { slug, title, intro, sections }`, with every placeholder filled from `LEGAL`. For `delete-account.html`:
  - Title: "Delete your EasyStay account".
  - Intro: the "Uninstalling…" line.
  - Sections: "In the app" (three items), "Without the app" (with `LEGAL.supportEmail` and `LEGAL.deletionReplyDays`), "What is deleted", "What is kept".

- [ ] **Step 1: Write the failing tests.**

```ts
test("delete-account renders with no stored page", async () => {
  memoryStore().pages.delete("delete-account");
  const page = await getPage(repos, "delete-account");
  expect(page?.title).toBe("Delete your EasyStay account");
  expect(JSON.stringify(page)).toContain(LEGAL.supportEmail);
});
test.each(["terms", "privacy", "delete-account"])("%s uses the app's text even if the CMS has an old draft", async (slug) => {
  memoryStore().pages.set(slug, { slug, title: "Old draft", intro: "", sections: [] } as any);
  const page = await getPage(repos, slug);
  expect(page?.title).not.toBe("Old draft");
  expect(JSON.stringify(page)).not.toMatch(/\[[A-Z ]+\]/); // no [PLACEHOLDERS] left
});
test("unknown slug is still null", async () => expect(await getPage(repos, "nope")).toBeNull());
```

- [ ] **Step 2: Run `npx vitest run src/lib/server/services/content.test.ts`.** Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Write `legal.ts`, the `getPage` override and the read-only state in the admin content editor.
  - Build the route the same way as `src/app/(site)/terms/page.tsx`: `revalidate = 60`, `contentMetadata("delete-account")`, `<ContentPage slug="delete-account" />`.
  - Add the footer link.

- [ ] **Step 4: Run `npm test && npm run build`.** Then `npm run start` and run `curl -s -o /dev/null -w '%{http_code}' localhost:3000/delete-account`. Expected: tests pass, the build succeeds, and the page returns `200`. The same check on `/terms` and `/privacy` also returns `200`.

- [ ] **Step 5: Commit** with the message `feat: legal pages match the app; add /delete-account for Google Play`.

### Task 7: Sign in with Apple (behind a flag) + guard the fields the web never writes

**Files:**
- Modify: `src/lib/client/firebase.ts`: add the exported constant `APPLE_SIGN_IN_ENABLED = process.env.NEXT_PUBLIC_APPLE_SIGN_IN === "1"`.
- Modify: `src/components/providers/auth-provider.tsx`:
  - Add `signInWithApple: () => Promise<void>` to `AuthContextValue`.
  - It uses `new OAuthProvider("apple.com")` with the scopes `email` and `name`, through `signInWithPopup`.
- Modify: `src/components/auth/login-panel.tsx`:
  - Show the Apple button under Google when `APPLE_SIGN_IN_ENABLED`.
  - Same size as the Google button; black background, white Apple logo, the label "Continue with Apple".
  - The existing name prompt already covers Apple accounts without a name.
- Modify: `.env.example`: add `# NEXT_PUBLIC_APPLE_SIGN_IN=1   # only after the Apple provider is enabled in Firebase Auth`.
- Test: `src/lib/server/repositories/firestore/write-contract.test.ts`

**Interfaces:**
- Consumes: `propertyOut`, `contactOut`, `ratingOut` and `ownerOut` from `schema.ts`, plus `makeProperty`.
- Produces: no new runtime API. The test pins the write contract.

- [ ] **Step 1: Write the failing or guarding test.** This pins the guide's reserved fields. It may pass at once; if it fails, fix `schema.ts`.

```ts
const NEVER_ON_PROPERTY = ["rating", "unitId", "availableBeds", "contactCount", "featuredUntil", "adminBlocked", "adminBlockReason", "adminBlockNotified"];
test("propertyOut never writes Worker/EasyStay fields", () => {
  const out = propertyOut(makeProperty({ adminBlocked: true, adminBlockReason: "x", featuredUntil: new Date(), unitId: "u1", availableBeds: 2 }), idx);
  for (const k of NEVER_ON_PROPERTY) expect(out).not.toHaveProperty(k);
});
test("ratingOut never writes verified", () => {
  expect(ratingOut({ propertyId: "p1", userId: "s1", reviewerName: "Asha", relation: "visited", scores: { property: 4, owner: 5, environment: 4, value: 4, food: null }, text: "", updatedAt: new Date() } as any)).not.toHaveProperty("verified");
});
test("ownerOut never writes role, plan or Worker fields", () => {
  const out = ownerOut({ /* minimal OwnerSettings from types.ts */ } as any);
  for (const k of ["role", "plan", "trialEndsAt", "superAdmin", "contacted", "activeTenancyId"]) expect(out).not.toHaveProperty(k);
});
```

- [ ] **Step 2: Run `npx vitest run src/lib/server/repositories/firestore/write-contract.test.ts`.** Expected: PASS, or FAIL naming the field that leaks. Fix `schema.ts` if it fails.

- [ ] **Step 3: Implement** the Apple provider, the button and the flag.

- [ ] **Step 4: Check it.**
  - Run `npm test && npm run typecheck && npm run lint && npm run build`. Expected: PASS.
  - Run `NEXT_PUBLIC_APPLE_SIGN_IN=1 npm run dev` and open the sign-in dialog. Expected: two buttons of the same size. Clicking Apple opens Apple's popup, or fails with `auth/operation-not-allowed` until the provider is enabled; both are acceptable here.

- [ ] **Step 5: Commit** with the message `feat: Sign in with Apple behind NEXT_PUBLIC_APPLE_SIGN_IN; pin the web's write contract`.

### Task 8: Final verification

- [ ] **Step 1:** Run `npm test && npm run typecheck && npm run lint && npm run build`. Expected: all green.
- [ ] **Step 2:** Run `DATA_BACKEND=memory npm run dev` and check by hand:
  - (a) A demo listing changed to `adminBlocked: true` in the memory store disappears from `/properties` and its page says it's unavailable.
  - (b) A listing with `featuredUntil` in the future comes first with a "Featured" chip.
  - (c) The listing page shows only WhatsApp and Call.
  - (d) `/inbox` redirects to `/profile`.
  - (e) `/delete-account`, `/terms` and `/privacy` load while signed out, with no `[PLACEHOLDERS]`.
- [ ] **Step 3:** Write the launch checklist into the PR description. These are console steps for Shyam:
  - Enable the Apple provider in Firebase Auth (`~/easystay_flutter/backend/SETUP.md` §1.8), then set `NEXT_PUBLIC_APPLE_SIGN_IN=1` on Vercel.
  - Add `admin.easystay.in` to Firebase Auth's authorised domains. Today the list has only `www.admin.easystay.in`.
  - Set the Play Console "Delete account URL" to `https://www.easystay.in/delete-account`.

## Follow-ups (not Phase 0)

- **`/api/me/delete`:** no screen on the web calls it. Align it with the guide's deletion order (guide §10) and the Apple token revoke when the web adds a delete-account screen.
- **The old enquiry threads and their data:** delete them after launch (spec §9 step 10).
