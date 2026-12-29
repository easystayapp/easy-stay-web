# Architecture Summary

> **Status: proposed, not built.** This file, `model.yaml`, `views/` and `diagram.html` describe the target (three apps in a monorepo). Today the repo is one Next.js app serving all three surfaces: see `current-state.html` and the README's project structure.

## System Purpose
EasyStay is a PG/rental marketplace plus a property-management toolkit. The target web platform brings every feature of the Flutter app (`~/easystay_flutter`) to the web, across three sites:
- `easystay.in`: public pages, seekers and the tenants' My Stay.
- `owner.easystay.in`: owners and caretakers.
- `admin.easystay.in`: the EasyStay team.

The web and the app share one Firestore database, one set of Security Rules and one Cloudflare Worker.

## Repo Archetype
`full_stack_product`, laid out as a monorepo. It holds three Next.js apps deployed as three Vercel projects, plus shared packages: `domain`, `data`, `server`, `ui` and `firebase`.

## Primary Containers or Modules
- Public Web App (`apps/web`):
  - Server-rendered public pages built from the Worker feed and server-side reads.
  - Seeker actions and My Stay as client screens, writing through the client SDK under the shared rules.
- Owner App (`apps/owner`): owner and caretaker screens. The data layer ports the Flutter repository writes exactly, and the server only relays to the Worker.
- Admin App (`apps/admin`): the team dashboard. Server routes check `users.superAdmin` and make the admin guide's writes with the Admin SDK.
- Shared backends: Cloud Firestore, Firebase Auth, the EasyStay Worker, Cloudflare R2 (reached only through the Worker) and FCM.

## Critical Flows
- **Owner or tenant write:** the browser writes with the client SDK, the Security Rules allow or refuse it (the same rules as the app), then the app's `/api/worker` relay sends the event to the Worker. The Worker handles notifications and derived fields.
- **Management transactions:** these are line-by-line ports of the Dart code. The rules check the result with `getAfter`, so any difference breaks availability.
- **Public browsing:** a cached `GET /feed` serves city pages, and the server reads a single listing directly for its page.
- **Admin action:** the server checks `superAdmin`, writes exactly the fields the guide lists, logs to `adminLog`, and the Worker's jobs do the rest.

## Key Decisions
- [DEC-001] Monorepo with three apps and three Vercel projects (approach B), chosen by Shyam. | covers: web-app,owner-app,admin-app,container
- [DEC-002] One rulebook: every user-originated write goes through the client SDK under the shared Security Rules or through a Worker event. | covers: r-webapp-firestore,r-ownerapp-firestore,r-android-firestore,owner-data-layer,web-data-layer,cloud-firestore
- [DEC-003] Separate logins per subdomain, chosen by Shyam. | covers: r-webapp-auth,r-ownerapp-auth,r-adminapp-auth,firebase-auth
- [DEC-004] Worker calls go through server relays, because the Worker allows no browser calls. Uploads are resized in the browser to stay under Vercel's body limit. | covers: owner-worker-relay,web-worker-relay,r-ownerrelay-worker,r-webrelay-worker,easystay-worker
- [DEC-005] Management writes are exact ports of the Flutter repositories, each with an emulator test. | covers: owner-data-layer,manage-ui,r-manage-data
- [DEC-006] Admin moves to its own app with today's queues kept, then adds the guide's `superAdmin` screens on Next server routes (Admin SDK). | covers: admin-app,admin-api,r-adminapi-firestore,component-admin-app
- [DEC-007] My Stay lives on easystay.in, and caretakers use owner.easystay.in. | covers: my-stay-ui,owner-gate,component-web-app,component-owner-app

## Data Ownership Notes
- All business entities live in Cloud Firestore, the single system of record.
- `adminLog` and `planPayments` are written only by admin-app.
- Worker-only fields are written only by the Worker: `rating`, `contacted`, `contactCount`, `featuredUntil`, `teamUntil`, `members`, `tenantUids`, `linkedUid` and `trialEndsAt`.
- Files live in R2, reached through the Worker.

## Major Risks or Unknowns
- The Flutter project, which holds the rules, the Worker and their tests, isn't in git.
- Web ports could drift from the Dart behaviour.
- **Open questions:**
  - Q1 decided: one monorepo including the Flutter app and the Worker.
  - Q2 decided: keep today's admin queues until replaced.
  - Q3 open: defaults proposed in design §12.
  - Q4 decided: only Phase 0 before launch.
  - Data decided: throwaway.

## Recommended Next Reads
- `docs/superpowers/specs/2026-12-11-three-sites-monorepo-design.md`: the full design and the feature inventory.
- `~/easystay_flutter/project_guide/WEBSITE_DEVELOPER_GUIDE.md`: the data contract.
- `~/easystay_flutter/project_guide/ADMIN_DASHBOARD_DEVELOPER_GUIDE.md`: the admin writes.

## Artifact Index
- `architecture/model.yaml`: canonical architecture model (target)
- `architecture/views/system-context.yaml`: system context view
- `architecture/views/container.yaml`: container view
- `architecture/views/component-owner-app.yaml`: owner app components
- `architecture/views/component-web-app.yaml`: public web app components
- `architecture/views/component-admin-app.yaml`: admin app components
- `architecture/diff.yaml`: changes from today's architecture
- `architecture/diagram.html`: interactive diagram (target)
- `architecture/current-state.html`: interactive diagram of today's architecture
