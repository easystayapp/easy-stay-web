# Easy Stay — Feature List (Firebase, web + mobile)

Phone OTP is removed. Tags: **[Launch]** ships by 1 January; **[Later]** follows after launch.

## 1. Login and accounts
- [Launch] Google sign-in
- [Launch] Email + password sign-in, with forgot password
- [Launch] Sign in with Apple (iPhone app)
- [Launch] Guest browsing, with login required only to send an enquiry
- [Launch] Email verification before enquiring or listing
- [Launch] Roles: seeker, tenant, caretaker, owner, super admin (where two apply, the later one shows: super admin > owner > caretaker > tenant > seeker)
  - Caretaker is not stored on the user: it comes from the building. Someone is a caretaker while an owner lists them in that building's members as caretaker, paused included (the owner's plan no longer covers caretakers). An approved owner may also caretake someone else's building, and shows as Owner, "Also a caretaker".
  - A tenant (a stay that hasn't ended) can't be a caretaker, for now, both ways:
    - A tenant can't accept a caretaker invite for any building. The Worker refuses with 409 `tenant_here` when the stay is in that building, otherwise `is_tenant`: "You’re living in a place as a tenant on EasyStay, so you can’t also be a caretaker. You can accept once your stay ends." Their invites still list, marked `blocked: "tenant"`.
    - A caretaker can't check or redeem a tenant invite code. The Worker refuses with 409 `caretaker_here` for a building they caretake, otherwise `is_caretaker`: "You look after a place for its owner as a caretaker, so you can’t also join a stay as a tenant. Ask the owner who added you to remove you first."
  - People who were already both before this rule: `npm run report:tenant-caretakers` lists them (read-only; emulators unless `--live`).
- [Later] Passwordless email-link login
- [Later] Phone number confirmation through WhatsApp

## 2. Seeker app

### Search and discovery
- [Launch] Map and list view of nearby rooms (GPS)
- [Launch] Filters: price, type (PG, flat, hotel, home), gender, sharing, furnishing, food
- [Launch] Women-First filter (female caretaker, guard, well-lit road)
- [Launch] Sort by distance, price or freshness
- [Later] Time-to-Desk commute search (office address + arrival time)
- [Later] Metro and auto stand layer on the map
- [Later] AI smart search ("girls PG near Cyber City under 12k")

### Room details
- [Launch] Verified photo gallery
- [Launch] Rent, deposit, amenities and house rules
- [Launch] "Updated X days ago" freshness label
- [Launch] Live available or sold-out status
- [Launch] Safety Badge: health score and NOC expiry dates
- [Later] True total monthly cost (rent + electricity + food + Wi-Fi + maintenance)
- [Later] Pulse: "X people viewing now"
- [Later] Video tour, sunlight and noise score
- [Later] Verified tenant reviews

### Actions
- [Launch] Send enquiry
- [Launch] Book a visit time slot
- [Launch] Chat with owner (phone numbers hidden until the owner accepts)
- [Launch] Save rooms
- [Launch] Report a listing
- [Launch] SOS button during visits (shares live location)
- [Later] Saved-area alerts for new listings
- [Later] "Notify me when available" waitlist
- [Later] Token payment to lock a room
- [Later] Roommate matcher

## 3. Owner app
- [Launch] KYC: selfie + Aadhaar/PAN upload
- [Launch] Add buildings and rooms with photos
- [Launch] Upload Fire, Structural and Electrical NOCs
- [Launch] One-tap available/occupied toggle
- [Launch] Leads inbox: accept, reschedule or decline visits
- [Launch] Chat with seekers
- [Launch] Basic stats: views, enquiries, response time
- [Later] Weekly WhatsApp "Still available? Y/N" bot
- [Later] NOC expiry reminders
- [Later] Response-time badge ("Replies within 2 hrs")
- [Later] Caretaker sub-account
- [Later] Digital rent receipts (PDF)
- [Later] WhatsApp rent reminders
- [Later] Tenant KYC locker with auto-delete
- [Later] Move-out and deposit-return tracker
- [Later] AI listing description writer
- [Later] Auto-read NOC expiry date from an uploaded document
- [Later] Owner referral rewards

## 4. Admin console (web)
- [Launch] Verification queue: KYC, NOCs, photos
- [Launch] Health score: enter, publish, reject
- [Launch] Moderation: hide listing, ban user
- [Launch] Report and complaint handling
- [Launch] Grievance tracker (24-hour acknowledge, 15-day resolve)
- [Launch] Audit log of score changes
- [Launch] 36-hour takedown tool
- [Later] Auto-hide listings stale for 7+ days
- [Later] Auto score drop when an NOC expires or tenants report issues
- [Later] AI fake and stolen photo detection
- [Later] AI safety check (fire extinguishers, CCTV) from photos and videos
- [Later] Video verification with a spoken passcode
- [Later] Chat filter that blocks UPI IDs and phone numbers

## 5. Privacy and legal (DPDP / IT Rules)
- [Launch] Separate consent toggles (core use, marketing, partner sharing)
- [Launch] Delete my account
- [Launch] Download my data
- [Launch] Terms, Privacy Policy and RERA disclaimer screens
- [Launch] Grievance officer contact page
- [Later] Auto-purge tenant KYC when a stay ends

## 6. Notifications
- [Launch] Push: new enquiry, visit accepted or changed, new chat message
- [Launch] Email: account verification, password reset
- [Later] Push: room available again, new listing in a saved area, NOC expiring
- [Later] WhatsApp: availability check, rent reminders

## 7. Platform and quality
- [Launch] App Check and Security Rules
- [Launch] Analytics funnel: search → view → enquiry → visit
- [Launch] Crashlytics
- [Launch] Image thumbnails (Resize Images extension)
- [Later] Remote Config feature switches and A/B tests
- [Later] Performance Monitoring
- [Later] Hindi language option
- [Later] Corporate HR relocation portal links
- [Later] Full-text search (Algolia/Typesense)

## Parked until there is real traction
3D floor plans, parent portal, concierge services, zero-deposit loans, enterprise API, data licensing.
