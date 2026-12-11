# EasyStay web: every app feature, three sites, one monorepo — design

- **Date:** 2026-12-11
- **Status:** Revised with Shyam's answers; awaiting approval
- **Diagrams:** [architecture/diagram.html](../../../architecture/diagram.html) shows the target. [architecture/current-state.html](../../../architecture/current-state.html) shows today.

Each decision is labelled. **[Shyam]** means Shyam decided it in conversation. **[Claude]** means it's a proposal from Claude that Shyam can overrule. **[Q#]** points to an open question in §13.

## 1. Intent

The EasyStay mobile app (`~/easystay_flutter`, Flutter, v1.5.1+8) is the product. Shyam wants **every feature of that app available on the web [Shyam]**, split across three sites **[Shyam]**:

| Site | Audience | Gets |
|---|---|---|
| `easystay.in` | Everyone; seekers; tenants | Browsing, search, map, listing pages, contact, visits, waitlist, alerts, ratings, reports, notifications. Also **My Stay** for linked tenants. It must rank on Google. |
| `owner.easystay.in` | Verified owners and their caretakers | My listings, Manage (buildings, rooms, tenants, rent, notices, complaints, move-outs, history), premium tools, caretakers and plans. It matches the app feature for feature. **[Shyam]** |
| `admin.easystay.in` | The EasyStay team | Owner requests, property and user blocking, plan activation, reports and an overview, per `project_guide/ADMIN_DASHBOARD_DEVELOPER_GUIDE.md`. **[Q2]** |

The goal is long-term support:
- Boundaries hold without relying on discipline.
- Each site ships on its own.
- The web and the app follow **one** set of data rules, so neither can corrupt the other's data.

## 2. Goals, non-goals, anti-goals

**Goals**
- Feature parity with the Flutter app. The checklist is Appendix A.
- The web writes data exactly as the app does. That means the same fields, the same transactions and the same Worker events, as specified in `project_guide/WEBSITE_DEVELOPER_GUIDE.md` and the Flutter use cases in `lib/domain/*_use_cases.dart`.
- **One rulebook.** Every user-originated write goes through the Firestore client SDK under the shared Security Rules, or through a Worker event, which are the same two paths the app uses. **[Claude, extending Shyam's choice]**
- Each site deploys, rolls back and keeps its secrets independently of the others. **[Shyam: approach B]**

**Non-goals**
- Shared login across subdomains. Each site has its own sign-in. **[Shyam]**
- Features the app doesn't have yet (OTP, online rent payment, rent receipts, referrals; see `project_guide/03_PENDING_AND_LIMITS.md`).
- Native push on the web in v1. People see their inbox in the site. **[Claude]** Web push through FCM can follow.
- Separate databases per customer. There is one Firestore project, and isolation per owner comes from the rules.

**Anti-goals**
- Web-side TypeScript permission logic for data the app also writes. That is the two-rulebook problem.
- Web-only data models for things the app already models. Today's web `enquiries` chat and the `cases` reports are examples; owners on the app never see them. **[Q3]**
- Writing a field the app's guides reserve for the Worker or EasyStay. Examples: `role: "owner"`, `rating`, `contacted`, `contactCount`, `featuredUntil`, `teamUntil`, `members`, `tenantUids`, `linkedUid`, `trialEndsAt` and `plan`.
- Rules, Worker or app code existing in only one place, unversioned. **[Q1]**

## 3. Constraints (facts found on 2026-12-11)

**The live system**
- Firestore project `easy-stay-b8014` is shared by the app, the web and the Worker.
- The live rules (705 lines) are identical to `~/easystay_flutter/backend/firestore.rules` and to this repo's `firestore.rules` (commit `f19a7a4`).
- Indexes match `firestore.indexes.json`.

**The Flutter project isn't in git.** The rules, the Worker (`backend/worker`, 22 source files) and their emulator tests (`test/rules.test.mjs`, `test/worker.test.mjs`) exist only on this Mac. The project's own guide lists "back up the code" as pending item 7.

**Worker contract** (`easystay-worker.easystayapp.workers.dev`)

| Route | Notes |
|---|---|
| `PUT /upload?folder=…` | 5 MB, JPEG/PNG/WebP |
| `GET /files/…` | |
| `DELETE /photos` | |
| `GET /feed?city=` | |
| `GET /docs/…` | Tenant documents; owner and caretakers only |
| `POST /events` | 24 event types; see Appendix B |

- **No CORS.** Browsers can't call the Worker; a Next.js server relays the calls (`WEBSITE_DEVELOPER_GUIDE.md` §8).
- **Background jobs:** the Worker's 15-minute and 09:00 IST jobs handle approvals, reminders, move-outs, trial and plan expiry, clean-up and notifications.

**Rules the web must follow (from the guide)**
- Times are always milliseconds and money is whole rupees.
- `users` documents are always written with `merge`.
- Contact numbers go in `properties/{id}/private/contact`.
- A listing is shown only when `status == ACTIVE && expiresAt > now && adminBlocked != true`.
- Views count once per person per day: exactly +1, on today's UTC date.

**The guide's two web restrictions**
- "The website should not write buildings / units / tenancies", because rooms and listings change together in one transaction.
- Listings with a `unitId` are read-only on the web.

Full parity **lifts both [Shyam]**. The web must therefore port the app's management transactions exactly (§6.4), and the guide is updated to match.

**Stack and hosting**
- Next.js 16 (it uses `proxy.ts`), React 19, Tailwind 4, Firebase JS SDK 13, firebase-admin 13, npm, Node 22.
- Hosting is Vercel in `bom1`. A Vercel function accepts request bodies of 4.5 MB at most, which is smaller than the Worker's 5 MB upload limit.

**Launch:** 1 January 2027 (`docs/FEATURES.md`). Free premium for owners verified before launch runs until 1 Jul 2027 (`07_PLANS.md`).

## 4. Approaches considered

| | Approach | Verdict |
|---|---|---|
| A | One Next.js app serving three hostnames through `proxy.ts` | Rejected. All three sites release together, the boundaries aren't enforced, and the public deployment carries admin secrets. |
| **B** | **A monorepo with three Next.js apps and shared packages, deployed as three Vercel projects** | **Chosen [Shyam]** |
| C | Three separate repos | Rejected. UI, types and rules would be copied three times and drift apart. |

**How the web talks to data:**

| Option | Verdict |
|---|---|
| (i) Keep the current pattern: Admin SDK behind Next API routes, with permission checks re-written in TypeScript | Rejected. It means about 700 lines of rules re-implemented and kept in sync with the app forever. |
| **(ii) Client SDK under the shared rules, plus a Worker relay, the same way the app works** | **Chosen [Shyam, for owners; Claude, extended to seekers and tenants]** |

The Next servers keep three jobs:
1. Server rendering for public pages.
2. Relaying Worker calls.
3. Admin.

## 5. Target layout

```
easystay/                           (repo; rename optional)
├── apps/
│   ├── web/      easystay.in        public pages (SSR/ISR) + seeker & tenant screens (client SDK)
│   ├── owner/    owner.easystay.in  owner & caretaker screens (client SDK)
│   ├── admin/    admin.easystay.in  team dashboard (server-only data access)
│   ├── mobile/   the Flutter app (today's ~/easystay_flutter minus backend/)   [Shyam: Q1 = c]
│   └── worker/   the EasyStay Cloudflare Worker (today's backend/worker), deployed by CI with wrangler
├── packages/
│   ├── domain/       isomorphic: document types + converters for every collection, enums,
│   │                 limits (e.g. name ≤ 60, text ≤ 500), pure use-case logic ported from
│   │                 lib/domain/*_use_cases.dart (rent due, analytics, period reports, plan
│   │                 checks, visit slots, agreement fields), cities.json
│   ├── data/         browser: Firebase init, AuthProvider, Firestore hooks (onSnapshot), write
│   │                 helpers that mirror the app's repositories (lib/data/firebase_*_repository.dart),
│   │                 Worker client (calls the app's own /api/worker relay)
│   ├── server/       server-only: Admin SDK, verifyBearer, Worker relay handler, feed cache,
│   │                 admin services
│   ├── ui/           design system (current src/components/ui), maps, PDF helpers
│   └── firebase/     THE canonical rules, indexes, firebase.json and rule tests (today's
│                     backend/firestore.rules + worker/test/rules.test.mjs), deploy  [Shyam: Q1 = c]
└── turbo.json · package.json (npm workspaces) · tsconfig.base.json · .github/workflows/
```

**Import boundaries [Claude]**

| Package | Allowed importers |
|---|---|
| `server` | Server code in the apps only |
| `data` | Client code only |
| `domain`, `ui` | Any app |
| Anything under `apps/` | Never imported by another app |

- Packages are used as TypeScript source through `transpilePackages`; Next 16 doesn't bundle workspace packages otherwise (`node_modules/next/dist/docs/01-app/02-guides/package-bundling.md`).
- Boundaries are enforced by `package.json` dependencies and ESLint `no-restricted-imports`.

## 6. How each site works

### 6.1 Shared mechanics (all apps) [Claude]

**Reads**
- **Signed-in screens:** `onSnapshot` with typed converters from `packages/domain`. The Firestore cache is `persistentLocalCache` with a multi-tab manager.
- **Public pages:** they read on the server with the Admin SDK (read-only) or through the cached Worker feed.

**Writes**
- They go through `packages/data` helpers. Each helper mirrors one method of the app's repositories, with the same fields, batches and transactions, and sends the same Worker event after the write succeeds.
- **The port is the spec:** each helper names the Dart method it ports. For example `// port of FirebaseManagementRepository.vacate`.

**Worker relay**
- Each app has `POST /api/worker/[...path]`, which forwards `events`, `upload` and `photos` to the Worker with the caller's `Authorization` header.
- Server-to-server only; the Worker stays closed to browsers. `docs` reads are proxied the same way.

**Uploads**
- The browser resizes images before upload (longest side 1600 px, JPEG/WebP at about 0.8 quality, under 1.5 MB). The resized file then goes through the relay to `PUT /upload?folder=<properties|complaints|stays|payments|meters|docs>/<uid>`.
- This keeps uploads under the Vercel body limit and matches what the app stores.

**Times and money:** shown in IST (`Asia/Kolkata`) and stored in milliseconds and whole rupees, matching the app.

**Sign-in**
- Google and Apple, on each origin. Apple sign-in on the web needs the Services ID (`backend/SETUP.md` §1.8.4).
- Add `owner.easystay.in` and `admin.easystay.in` to the authorised domains.

**App Check:** reCAPTCHA Enterprise on `web` and `owner`. Enforcement happens only once the app and the web both send tokens.

### 6.2 `apps/web` (easystay.in)

**Browsing and SEO**
- City, area, search and listing pages stay server-rendered with ISR.
- City lists come from `GET /feed?city=`, cached with `revalidate: 60`, instead of Firestore queries (guide §9).
- **Listing page:** reads the one listing plus up to 100 reviews. Featured listings come first, with a chip. Stars show only once `rating.count >= 3`.
- **Listing page shows:** the food menu, "N beds available", "Available from", Full plus the waitlist, and Book a visit.
- **List and Map toggle:** Google Maps JS with rent-labelled pins. The browser's location is asked only for "Use my location" or the map, then used for the "Nearest" sort, distances and Directions links.

**Seeker actions (client SDK + events, guide §6)**

| Action | How |
|---|---|
| Save | `arrayUnion` on `users.saved` |
| Contact | Read `private/contact`, then send the `contact` event |
| Count a view | +1 a day, with a localStorage note |
| Rate | `reviews/r_<id>_<uid>`, then the `rating` event |
| Book a visit | `visits/<id>_<uid>`, then the `visit` event |
| Waitlist | `waitlist/<id>_<uid>` |
| Alerts | `users.alertPrefs`, with "Notify me" on empty searches |
| Report | `reports/<id>_<uid>`, then the `report` event |
| Notification settings | `users.mutedNotices` |
| Inbox | `users/{uid}/inbox` |

**My Stay** (`/my-stay`, signed in, noindex) for tenants:
- Link a stay with a 6-digit code: `invite_check`, then `invite_redeem`.
- **Stay summary:** room, rent due (rent plus the electricity share), deposit record, house info and food menu.
- **Pay rent by UPI:** a QR code of `upi://pay…` and the UPI ID, then "I've paid" with the UTR and/or a screenshot (`rent_sent`). Rent history comes from `rentLog`.
- Complaints: raise, reply and reopen. Notices: read.
- **Move-out:** give or withdraw notice (`stay_notice` / `_withdraw`). Move-in and move-out photos (`stay_photo`).
- **Away and meals:** away days and meal skips.
- **Electricity:** "View reading" for the tenant's own share.
- **Ratings:** rate the stay, which gets "Verified tenant" when it qualifies.

**Account**
- Edit name.
- **Delete account** in the guide's order (§10):
  1. `stay_leave`
  2. `DELETE /photos`
  3. Listings and their contact records
  4. Buildings, units and tenancies
  5. Anonymise reviews
  6. The inbox
  7. `users/{uid}`
  8. The Auth user, with an Apple token revoke for Apple accounts
- Add a `/delete-account` page (required by Play Store), alongside `/terms` and `/privacy`, using the texts in `project_guide/website/`.

**Leaving `apps/web`:** owner pages and listing write APIs (moved to `apps/owner`), all admin code, and the web-only flows decided under Q3.

### 6.3 `apps/owner` (owner.easystay.in)

**Gate**
- **Owner:** `users.ownerSettings` exists **and** `role ∈ {owner, admin}`, lower-cased and trimmed (guide §2).
- **States to show:** pending, rejected (with the reason and "Update and ask again") and blocked.
- **Caretakers:** they enter through accepted invites (`caretaker_invites`, `caretaker_accept`) and see only the buildings they manage ("Managing for {owner}"), with the app's limits: no adding or deleting properties or rooms, no UPI ID, no caretaker management.

**Screens (port of the app's owner screens; Appendix A §C):**
- **Owner request.**
- **My listings:** add, edit, preview, pause, mark rented, repost and delete. Photos go through the Worker. Map pin, food menu, statistics, insights and Feature for 7 days.
- **Owner settings:** changing the numbers or the contact method updates `private/contact` on **all** of the owner's listings.
- **Visits:** accept, reschedule or decline. **Waitlist** names.
- **Manage dashboard.**
- **Buildings, floors, rooms, beds and flats:** To-Let, list ahead, vacate with a reason, and "Keep showing when full".
- **Tenants:** due day, reminder pause, invite codes, Remind and Remind all.
- **Rent:** the rent dashboard, Mark paid and Undo with `rentLog`, and confirming UPI reports with proof.
- **Move-out and history:** confirm move-out notices, tenant history, deposit record, stay photos.
- **Building details:** complaints, notice board, house info, food menu, and who's away with meal counts.
- **UPI and plans:** Rent by UPI, plus the trial banner, plan cards and Ask for a plan (`plan_request`). (see §12)
- **Premium:** electricity (meter chain, 24-hour lock, meter photo), expenses and profit with CSV/PDF export, analytics, staff, inventory, rent agreement PDF and tenant documents. Each is locked while there's no trial and no plan, matching `premiumOn()` in the rules and `PlanLocked` in the app.
- **Caretakers:** invite by email, remove, and a "Caretaker invites" page for the invited person.
- **Notifications:** the inbox and notification settings.

**Charts and PDFs:** both are generated in the browser, as the app does on the phone. Analytics are computed client-side from the owner's own records.

**Indexing:** every page carries `noindex`.

### 6.4 Management transactions: port exactly [Claude]

Rooms, beds, tenancies and their listings change together inside Firestore transactions, and the rules check the result with `getAfter` (for example `unitOffered()`). Examples are vacate, add tenant, To-Let, list ahead, and the move-out that frees a space.

The web ports each transaction **from the Dart source, line by line**, into `packages/data`. Each port gets:
1. A comment naming the Dart method.
2. An emulator test against the real rules that runs the same scenario as the app.

Where a transaction's exact field set is unclear, the Dart code decides, not the guide's prose.

### 6.5 `apps/admin` (admin.easystay.in)

**Transition [Shyam: keep today's queues]:**
- Today's admin moves into `apps/admin` as it is: email/password sign-in, the `admin` claim, and the `verifications`, `cases` and `auditLog` queues and screens.
- The guide's screens below are added next to them.
- An old queue is retired only once a new screen fully replaces it.
- The grievance tracker and the takedown tool have no counterpart in the guide, so they stay (see §12).
- **[Claude]** During the transition the server accepts either the `admin` claim or `users.superAdmin`. Once the old screens are gone, only `superAdmin` remains.

The guide's screens, each making exactly the console changes it lists:

| Screen | Actions |
|---|---|
| Owner requests | Approve: `role → owner`. Reject: `role → rejected` + `rejectReason`. |
| Properties | Block or unblock: `adminBlocked`, `adminBlockReason`. |
| Users | Block or unblock: `role`; edit `trialEndsAt`. |
| Plan requests | Activate: `users.plan` (renewals add to `activeUntil`), plus a `planPayments` history. |
| Reports | List open reports, close (`status: DONE`, `handledBy`, `handledAt`). |
| Overview | Count-aggregation queries, cached. |

- **Every action** is logged to `adminLog`.
- **Access:** only users with `users.superAdmin == true`, checked on the server on every request.
- **No direct Firestore access from the browser**, so the rules need no "admin may do anything" exception.
- **Where the privileged code runs:** the guide puts it in new Worker `/admin` routes. This design proposes Next server routes in `apps/admin`, using the Admin SDK and the same `superAdmin` check. That keeps admin deploys and code with the dashboard and leaves the Worker unchanged. Both options are equally server-side.

### 6.6 Who checks permissions

| Path | Checked by |
|---|---|
| App → Firestore | Security Rules |
| Web / owner browser → Firestore | **The same** Security Rules |
| Web / owner → Worker (relayed) | Worker (`verifyCaller` + its own checks) |
| Public pages (server reads) | Read-only, public data |
| Admin server → Firestore | `superAdmin` check in `packages/server` |
| Worker → Firestore | Worker code |

## 7. Rules and Worker: one home [Shyam: Q1 = c]

- **Everything lives in this monorepo:** the web apps, the Flutter app (`apps/mobile`), the Worker (`apps/worker`), and the rules, indexes and tests (`packages/firebase`). One PR can change all four together.
- The rules and indexes deploy from CI after the emulator tests pass. No console edits.
- The Worker deploys from CI with `wrangler deploy`, using GitHub secrets.
- **Flutter CI:** a separate workflow runs `flutter analyze` and `flutter test` when `apps/mobile` changes. Store builds stay manual.
- **Afterwards, one copy:** the root `firestore.rules` and the Flutter `backend/` copy are deleted, so only `packages/firebase` remains.
- **Until the monorepo exists (after launch):** the Flutter project's `backend/` is canonical. The root `firestore.rules` here is a read-only mirror, and rule changes are made in `backend/` first.
- **Web rule tests:** every web write helper gets an emulator test against the canonical rules, in addition to the existing 18 rules tests and 30 Worker tests in `backend/worker/test`.
- Changes to the rules or the Worker are reviewed by whoever owns the app, because the app depends on them.

## 8. Deployment and CI [Claude]

**Vercel**

| Project | Root | Domain | Notes |
|---|---|---|---|
| `easystay-web` | `apps/web` | `easystay.in` | The existing project, re-pointed |
| `easystay-owner` | `apps/owner` | `owner.easystay.in` | |
| `easystay-admin` | `apps/admin` | `admin.easystay.in` | |

- All three run in `bom1` and skip builds they don't need with `npx turbo-ignore`.
- **Environment variables per project:**

| Variable | Goes to |
|---|---|
| Public Firebase config, Maps key, Worker URL | All three |
| Service account | `web` (read-only rendering) and `admin` only |
| R2 keys | None. Uploads go through the Worker. |

- `scripts/vercel-env.ts` gains a `--project` flag.
- `apps/owner` needs no service account: its server only relays requests with the caller's token. **[Claude]**

**GitHub Actions**
- **On each PR:** `turbo run lint typecheck build --filter=...[origin/main]`, plus the emulator tests for the rules and the web write helpers.
- **On merge to `main`:** CI deploys the rules and indexes if they changed, and Vercel deploys the affected apps.

## 9. Migration sequence

Production stays working after every step. **The data is throwaway [Shyam: Q6]**, so no migration scripts and no period of running old and new side by side are needed. Each switch happens in one step, and leftover web-only test data is deleted.

### Phase 0 — before the 1 January launch, on the repo as it is today [Shyam: Q4 = a]

1. **Back up the Flutter project (today).**
   - Add the missing ignores first: `config/env.json` (API keys), `backend/worker/node_modules`, `backend/worker/.wrangler` and `*.log`.
   - Then `git init`, commit, and push to a new private repo. Its history moves into the monorepo after launch.
2. **Get the web right with the app for launch.** These come from the guide's checklist; the plan audits each one in today's code.
   1. Add a `/delete-account` page. `/terms` and `/privacy` use the texts in `project_guide/website/`.
   2. Add Sign in with Apple, next to Google.
   3. Never show `adminBlocked` listings. Show the owner "Blocked by EasyStay: {reason}" and hide Repost, Resume and Publish.
   4. **Reports:** "Report this listing" writes `reports/{propertyId}_{uid}` and sends the `report` event. The kept admin queue reads `reports`.
   5. **Contact:** owners on the app never see web enquiries. So the listing page's contact uses the app's flow (`private/contact` + the `contact` event, call or WhatsApp), and the enquiry chat is hidden. See §12.
   6. **Writes:** check that the web never writes the guide's reserved fields, always writes `users` with merge, keeps listings with a `unitId` read-only, and sends `listing`, `contact` and `rating` events.
   7. **Featured listings:** show them first in results, with a chip. This is a "should have", and small.
   8. **Accounts:** Google and Apple only. Remove email/password sign-in from the public site and delete the throwaway email/password test accounts. Admin keeps its own sign-in.

### After launch

3. **Workspace skeleton.**
   - Set up npm workspaces and Turborepo.
   - `git mv` the current app into `apps/web` unchanged, then re-point the Vercel root and verify.
   - Import the Flutter repo with its history into `apps/mobile`, move `backend/worker` to `apps/worker` and the rules to `packages/firebase`, then add the CI workflows.
4. **Packages.**
   - Extract `domain`, `ui`, `server` and `data` from `apps/web`.
   - Add the emulator test harness for the rules to CI.
5. **Admin split.**
   - Create `apps/admin` on its own project and domain, and move today's admin over unchanged (queues kept).
   - Delete the admin code from web.
   - Add the guide's screens one by one, and retire each old queue once it's replaced.
6. **Owner foundation and listings.**
   - Create `apps/owner` with the gate, caretaker entry, the relay and uploads.
   - Port owner request, My listings, owner settings, visits, waitlist, statistics and notifications.
   - Add 301 redirects from `easystay.in/owner*` and `/my-listings*`.
7. **Seeker parity on web.**
   - Move to the feed, map and distance, visits, waitlist, alerts, inbox and the new deletion order.
   - Move the seeker writes off the Admin SDK.
8. **Manage core and My Stay.** This covers buildings, units and beds; tenants and invites; rent, UPI and `rentLog`; complaints; notices; move-out; history, deposit and photos; house info and food menu; away and meals. It covers both the owner side and the tenant side.
9. **Premium, caretakers and plans.**
10. **Retire the old web-only paths** listed in §12: delete their code and their throwaway data.

## 10. Risks

| Risk | Mitigation |
|---|---|
| The Flutter project, the rules and the Worker exist only on one Mac | Phase 0 step 1, today |
| API keys in `config/env.json` get committed | Ignore the file before the first commit, and check the staged files before pushing |
| Two copies of the rules until the monorepo exists | The Flutter `backend/` copy is canonical, and the copy here is a mirror (§7) |
| Web ports drift from the Dart behaviour, so availability or rent breaks for the app | Line-by-line ports naming their source, emulator tests that replay app scenarios, and Dart as the tiebreaker |
| A rule change for the web breaks the app | One canonical rules home, CI tests including the app's existing tests, and review by the app's owner |
| Uploads over 4.5 MB fail through the relay | Resize in the browser before relaying |
| Scope versus the 1 January launch | Only Phase 0 is due before launch. Everything else ships after it, phase by phase. |
| Old links to `easystay.in/owner` and `/my-listings` | Permanent 301 redirects |

## 11. Left to the builder

- Screen layouts on the web. The app's screens and texts (`lib/core/strings.dart`) are the reference for flows and copy.
- Choice of chart, map, QR and PDF libraries.
- The Turborepo task graph and caching.
- Test tooling beyond the emulator tests.

## 12. Calls Claude made (check these)

- Seekers and tenants also write through the client SDK, not just owners (§4 (ii)).
- My Stay lives on `easystay.in`, and caretakers use `owner.easystay.in`.
- Admin runs on Next server routes rather than new Worker routes (§6.5).
- `apps/owner` has no service account; uploads go through the Worker, not this repo's R2 presign.
- Web push notifications are postponed. The inbox lives in the site.
- **Plans on the web (formerly Q5):** the owner site shows the trial banner, the plan cards and "Ask for a plan" (`plan_request`), the same as Android. The App Store rule that hides prices on iPhone doesn't apply to websites. EasyStay still activates plans by hand.
- **Web-only features (Q3), my proposed defaults.** The data is throwaway, so dropping something locks nobody out.

  | Feature | Proposal |
  |---|---|
  | Email/password sign-in on the public site | **Drop.** Google and Apple only, matching the app. Admin keeps its own sign-in while the old queues remain. |
  | Enquiry chat | **Drop.** It's replaced by the app's contact flow (call or WhatsApp + `contact` event) and visit booking, so owners on the app see every lead. Hidden in Phase 0, deleted later. |
  | KYC uploads from owners | **Drop.** Follow the app: owner request, then EasyStay calls, with no document uploads (`05_OWNER_VERIFICATION.md`). The `verifications` admin queue stays until it's replaced. |
  | Listing drafts, HOTEL type, `propertyViews`, extra listing fields | **Drop.** The app can't see them, and the rules refuse some of them. |
  | Women-First filter | **Keep** as a preset of the existing `gender == FEMALE` filter. No new data. |
  | SOS button | **Park.** It's not in the app. Add it later through the app first. |
  | Grievance tracker (24 h / 15 d), 36-hour takedown, audit log | **Keep** in admin, as likely IT Rules 2021 duties. Reports feed it through the `reports` collection. |
  | Consents, data export (DPDP) | **Keep.** These are server-side and concern only the person's own data. |
  | CMS content (`content`, `pages`, guides) | **Keep** for web pages. The city list must match the app's `cities.json`, because `/feed` only knows those cities. |
  | Safety and health badges | **Park** until the app shows them. |
- **The old native Android app:** it counts as retired. The Flutter app installs over it (versionCode 2+). The web doesn't need to stay compatible with the old app's writes, but must stay compatible with installed Flutter builds.

## 13. Decisions recorded on 2026-12-11

| # | Question | Shyam's answer |
|---|---|---|
| Q1 | Home of the rules and the Worker | **(c)** One monorepo: web apps, the Flutter app, the Worker, and the rules with their tests |
| Q6 | Production data | **Throwaway.** No migrations; switch in one step. |
| Q4 | Before 1 January | **(a)** Only Phase 0 on today's repo. Monorepo and parity after launch. |
| Q2 | Admin | **Keep today's queues** until the new screens replace them |
| Q3 | Web-only features | **Open.** Claude's proposed defaults are in §12 and need Shyam's confirmation. |

---

## Appendix A — Feature inventory (Flutter app → web)

Sources: `project_guide/01_PROJECT_OVERVIEW.md`, `03_PENDING_AND_LIMITS.md`, `07_PLANS.md`, `WEBSITE_DEVELOPER_GUIDE.md`, `ADMIN_DASHBOARD_DEVELOPER_GUIDE.md`, `lib/ui/screens/*`, `backend/worker/src/*`.

The "Web today" column means: ✅ done the app's way, ◐ exists but differs from the app (its own data model, or incomplete), ✗ missing.

### A. Everyone and seekers → `easystay.in`

| # | Feature | App source | Data / Worker | Web today |
|---|---|---|---|---|
| A1 | Browse by city, search, filters, sort | `home_screen`, `search_screen`, `results_screen`, `filters_screen` | `GET /feed` | ◐ queries Firestore directly |
| A2 | Featured first + chip | `results_screen` | `featuredUntil` | ✗ |
| A3 | List / Map, distance, Nearest, Directions | `results_map`, `details_screen` | Maps JS, browser location | ✗ |
| A4 | Listing page: stars ≥ 3, food menu, beds available, available from, Full | `details_screen` | `properties` | ◐ |
| A5 | Contact owner (call / WhatsApp) | `contact_screen` | `private/contact` + `contact` event | ◐ enquiry chat instead |
| A6 | Save / Saved | `saved_screen` | `users.saved` | ◐ via server |
| A7 | Rate (relation, scores, verified tenant) | `rate_screen` | `reviews` + `rating` event | ◐ via server |
| A8 | View counting | `details_screen` | +1/day rule | ◐ |
| A9 | Book a visit, my visits, "Did you visit?" | `visits_screen` | `visits` + `visit` event | ✗ |
| A10 | Waitlist on Full rooms | `details_screen` | `waitlist` | ✗ |
| A11 | New place alerts | `alert_settings_screen` | `users.alertPrefs` | ✗ |
| A12 | Report a listing | `details_screen` | `reports` + `report` event | ◐ goes to `cases` |
| A13 | Notifications inbox + group settings | `notifications_screen`, `notice_settings_screen` | `users/{uid}/inbox`, `mutedNotices` | ◐ own `notifications` |
| A14 | Sign in with Google / Apple | `login_sheet` | Auth | ◐ no Apple; email/password extra |
| A15 | Account: edit name, delete account (ordered) | `account_screen` | §6.2 | ◐ different order |
| A16 | Terms, Privacy, Delete-account pages, Help | `help_screen` | `project_guide/website/*` | ◐ no `/delete-account` |

### B. Tenants → `easystay.in/my-stay`

| # | Feature | App source | Data / Worker | Web today |
|---|---|---|---|---|
| B1 | Link stay with a 6-digit code | `my_stay_screen` | `invite_check`, `invite_redeem` | ✗ |
| B2 | Stay summary, rent due incl. electricity, deposit record | `my_stay_screen` | `tenancies`, `units`, `buildings` | ✗ |
| B3 | Pay rent by UPI, "I've paid" (UTR / screenshot), rent history | `my_stay_screen` | `private/payment`, `rent_sent`, `rentLog` | ✗ |
| B4 | Complaints (room / place / caretaker), reply, reopen | `complaint_screens` | `complaints` + `complaint` event | ✗ |
| B5 | Notice board | `notice_board_screen` | `notices` | ✗ |
| B6 | Move-out notice, withdraw | `my_stay_screen` | `stay_notice`, `stay_notice_withdraw` | ✗ |
| B7 | Move-in / move-out photos | `my_stay_screen` | `stay_photo` | ✗ |
| B8 | Away days and meal skips | `away_meals` | `away`, `mealSkips` + `away` event | ✗ |
| B9 | House info (Wi-Fi, gate, rules, numbers) | `house_info_screen` | `buildings/{id}/private/house` | ✗ |
| B10 | Electricity reading view | `electricity_screen` | `meterReadings` | ✗ |
| B11 | Rate your stay | `rate_screen` | `reviews` | ✗ |

### C. Owners and caretakers → `owner.easystay.in`

| # | Feature | App source | Data / Worker | Plan | Web today |
|---|---|---|---|---|---|
| C1 | Owner request, pending / rejected / blocked | `owner_request_screen`, `verification_screen` | `users` + `owner_request` | Free | ◐ via server (`f19a7a4`) |
| C2 | My listings: add, edit, preview, pause, rented, repost, delete, map pin | `dashboard_screen`, `add_property_screen`, `edit_property_screen`, `preview_screen`, `pick_location_screen` | `properties` + `listing` event, `/upload` | Free | ◐ via server |
| C3 | Listing statistics | `stats_screen` | view counters | Free | ◐ |
| C4 | Listing insights funnel, Feature for 7 days | `stats_screen` | `contactCount`, `feature` event | Premium | ✗ |
| C5 | Owner settings, sync numbers to all listings | `owner_settings_screen` | `ownerSettings`, `private/contact` | Free | ◐ |
| C6 | Visits: accept / reschedule / decline | `visits_screen` | `visits` + `visit` event | Free | ✗ |
| C7 | Waitlist names | `unit_screen` | `waitlist` | Free | ✗ |
| C8 | Manage dashboard | `manage_screen` | | Free | ✗ |
| C9 | Buildings, floors, rooms, beds, flats; showWhenFull | `building_screen`, `building_form_screen`, `unit_screen`, `unit_form_screen`, `spaces_screen` | `buildings`, `units` (transactions, §6.4) | Free | ✗ |
| C10 | Tenants: add/edit, due day, reminder pause, invite code, Remind / Remind all | `tenant_form_screen` | `tenancies`, `invites`, `remind`, `remind_all` | Free | ✗ |
| C11 | Rent dashboard, Mark paid / Undo + history, confirm UPI reports | `rent_dashboard_screen`, `rent_confirm_screen` | `tenancies.payments`, `rentLog`, `rentMonths`, `rent_marked` | Free | ✗ |
| C12 | Rent by UPI (UPI ID per place) | `building_form_screen` | `buildings/{id}/private/payment` | Free | ✗ |
| C13 | Move-out notices: confirm / change / record; vacate with reason; list ahead | `unit_screen` | `tenancies.notice`, `units.beds` | Free | ✗ |
| C14 | Tenant history, deposit record, stay photos | `tenant_history_screen` | `tenancies.depositRecord`, `stay_photo` | Free | ✗ |
| C15 | Complaints inbox | `complaint_screens` | `complaints` | Free | ✗ |
| C16 | Notice board post / pin | `notice_board_screen` | `notices` + `notice` event | Free | ✗ |
| C17 | House info; food menu | `house_info_screen`, `food_menu_screen` | `private/house`, `buildings.foodMenu` | Free | ✗ |
| C18 | Who's away, meal counts | `building_screen` | `away`, `mealSkips` | Free | ✗ |
| C19 | Electricity (meter chain, 24-hour lock, photo, split) | `electricity_screen` | `meterReadings`, `tenancies.electricity` | Premium | ✗ |
| C20 | Expenses and profit, export CSV / PDF | `expenses_screen` | `expenses` | Premium | ✗ |
| C21 | Analytics | `analytics_screen` | computed client-side | Premium | ✗ |
| C22 | Staff (salaries, advances → expenses) | `staff_screen` | `staff`, `expenses` | Premium | ✗ |
| C23 | Inventory and maintenance | `inventory_screen` | `inventory` | Premium | ✗ |
| C24 | Rent agreement PDF | `agreement_screen` | tenancy fields | Premium | ✗ |
| C25 | Tenant documents | `tenant_docs` | `tenantDocs`, `GET /docs`, `doc_delete` | Premium | ✗ |
| C26 | Caretakers: invite, remove, accept, scoped Manage | `caretaker_invites_screen` | `caretaker_invites`, `caretaker_accept`, `buildings.members` | Multi | ✗ |
| C27 | Plans: trial banner, plan cards, Ask for a plan | `plans_screen` | `plan_request`, `users.plan`, `trialEndsAt` | — | ✗ |
| C28 | Owner notifications (expiry etc.) | `notifications_screen` | inbox | Free | ◐ |

### D. Team → `admin.easystay.in` (per the admin guide)

| # | Feature | Data | Web today |
|---|---|---|---|
| D1 | Owner requests: approve / reject with reason | `users.role`, `rejectReason` | ◐ KYC queue on `verifications` |
| D2 | Properties: block / unblock | `adminBlocked`, `adminBlockReason` | ◐ |
| D3 | Users: block / unblock, trial edit | `users.role`, `trialEndsAt` | ◐ |
| D4 | Plan requests: activate, payment history | `planRequests`, `users.plan`, `planPayments` | ✗ |
| D5 | Reports: list, block, close | `reports` | ◐ `cases` |
| D6 | Overview counts | aggregation queries | ◐ |
| D7 | Admin action log | `adminLog` | ◐ `auditLog` |

### E. Web-only today, with no counterpart in the app [Q3]

| Feature | Collections |
|---|---|
| Enquiry chat (seeker ↔ owner) | `enquiries`, `enquiries/*/messages` |
| KYC uploads (selfie, Aadhaar/PAN, NOCs) and the verification queue | `verifications` |
| Grievance cases with 24 h / 15 d SLAs, 36-hour takedown | `cases` |
| Consents, data export | `userMeta` |
| Web notifications | `notifications` |
| Safety and health score badges | `propertySafety` |
| Email/password sign-in with an email-verification gate (the app is Google/Apple only) | Auth |
| Listing drafts (the rules only allow creating a listing as ACTIVE) | `listingDrafts` |
| HOTEL listing type (the app doesn't have it) | `properties.type` |
| SOS button, Women-First filter | `docs/FEATURES.md` |
| Per-view analytics | `propertyViews` |
| CMS content. The web's `cities` collection differs from the app's six cities in `cities.json`, and `/feed` returns 404 for any city outside that file | `cities`, `config`, `content`, `pages` |
| Extra listing fields: `createdAt`, `updatedAt`, `ownerSettingsOff`, `savedAt` | `properties`, `users` |

## Appendix B — Worker events the web will send

| Area | Events |
|---|---|
| Seeker | `listing`, `contact`, `rating`, `visit`, `report` |
| Owner | `owner_request`, `feature`, `remind`, `remind_all`, `rent_marked`, `notice`, `complaint` |
| Tenant | `invite_check`, `invite_redeem`, `rent_sent`, `stay_notice`, `stay_notice_withdraw`, `stay_photo`, `away`, `stay_leave` |
| Caretaker | `caretaker_invites`, `caretaker_accept` |
| Documents | `doc_delete` |
| Plans | `plan_request` |

Request and response shapes are in `WEBSITE_DEVELOPER_GUIDE.md` §3 and §8 and in `backend/worker/src/events.ts`.
