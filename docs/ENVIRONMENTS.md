# Production and testing

Production is what runs today: the Firebase project `easy-stay-b8014` with its Worker and photo bucket. Testing (UAT) gets a new Firebase project, Worker and bucket, so tests can never touch real users.

![The two environments](../architecture/environments.svg)

The same code runs on both: only the settings differ.

| | Production | UAT / development |
|---|---|---|
| Website | `easystay.in` | `uat.easystay.in` |
| Admin console | `admin.easystay.in` | `uat.admin.easystay.in` |
| Firebase project | `easy-stay-b8014` | the new project |
| Settings file on your machine | `.env.prod.local` | `.env.local` |
| Service-account key | `service-account.json` | `service-account.uat.json` |
| Vercel environment | Production | Preview |
| Scripts | add `--env=prod` | nothing to add |

All of these files are git-ignored. The production file is deliberately not named `.env.production.local`: Next loads that name by itself in local builds.

**Until step 4 is done, `npm run dev` on your machine works on production data.** The scripts already refuse production's settings unless you add `--env=prod`.

## 1. Keep today's settings as production

```bash
cp .env.local .env.prod.local
npm run env:service-account -- --env=prod
npm run check:firebase -- --env=prod
```

`NEXT_PUBLIC_SITE_URL` in `.env.prod.local` should be the address people use now. Nothing on Vercel Production has to change.

## 2. Create the testing Firebase project

1. Firebase console → **Add project**, on the Blaze plan (the `cacheSync` function needs it).
2. **Firestore Database → Create database**: Native mode, production rules, location **`asia-south1` (Mumbai)**. The location can't be changed later.
3. **Authentication → Sign-in method**: enable **Google** and **Email/Password** (the admin console uses it).
4. **Authentication → Settings → Authorized domains**: add `uat.easystay.in` and `uat.admin.easystay.in`; keep `localhost`, and add `admin.localhost`.
5. **Project settings → Your apps → Web**: register the site and keep the config it shows.
6. **Project settings → Service accounts → Generate new private key**: save it in this folder as `service-account.uat.json`. Don't overwrite `service-account.json`, which is production's.

## 3. Create the testing bucket and Worker (Cloudflare)

1. A new R2 bucket, for example `easystay-images-uat`, with a public address and an API token limited to it. In its CORS rule (see the README) allow `https://uat.easystay.in`, `https://uat.admin.easystay.in`, `http://localhost:3000` and `http://admin.localhost:3000`.
2. A second Worker. Add this to the end of `backend/worker/wrangler.toml` in the app repository, with your own values:

   ```toml
   [env.uat]
   name = "easystay-worker-uat"

   [[env.uat.r2_buckets]]
   binding = "BUCKET"
   bucket_name = "easystay-images-uat"

   [env.uat.vars]
   FIREBASE_PROJECT_ID = "<testing project id>"
   PUBLIC_BASE_URL = "<the testing bucket's public address>"
   ```

   Then, from `backend/worker` (the path is to the key saved in this repository):

   ```bash
   npx wrangler deploy --env uat
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --env uat < /path/to/service-account.uat.json
   ```

   **Without `--env uat` both commands change production's Worker.** The address the first one prints is testing's `EASYSTAY_WORKER_URL`. The Worker can wait: use `EASYSTAY_WORKER_URL=off`, and testing has no notifications, reminders or rating stars until then.

## 4. Point your machine at testing

Do step 1 first: this replaces `.env.local`.

```bash
mv .env .env.prod.old          # it holds production settings too, and Next reads it underneath .env.local
cp .env.example .env.local
```

Fill in `.env.local`: the new project's web config and `FIREBASE_PROJECT_ID`, the testing bucket's R2 values, `EASYSTAY_WORKER_URL`, `NEXT_PUBLIC_SITE_URL=http://localhost:3000`, and a new `CACHE_SYNC_SECRET` (`openssl rand -hex 32`). Then:

```bash
npm run env:service-account
npm run check:firebase
npm run check:r2
```

Restart `npm run dev`. The scripts stop if the project, key, bucket or Worker in `.env.local` is production's.

## 5. Prepare the testing database

```bash
npm run deploy:firestore                                # security rules and indexes
npm run seed:content                                    # cities, home page, help and legal pages
ADMIN_PASSWORD='…' npm run admin:create -- you@easystay.in --live
npm run seed -- --live                                  # optional: demo listings
```

Wait until every index shows **Enabled** in Firestore → Indexes.

## 6. The testing site on Vercel

1. **Settings → Domains**: add `uat.easystay.in` and `uat.admin.easystay.in`, both assigned to the **Preview** environment and the branch you test from (for example `uat`), not to Production. Create the DNS records Vercel shows.
2. Send the testing settings, then redeploy that branch:

   ```bash
   npm run vercel:env -- --target=preview --site-url=https://uat.easystay.in
   ```

3. **Settings → Deployment Protection**: if it covers Preview, testers must sign in to Vercel first and the function below can't reach the site. Turn it off for Preview or add an exception for these addresses.
4. Deploy the function that refreshes the site when the database changes. Give it `https://uat.easystay.in` and testing's `CACHE_SYNC_SECRET`:

   ```bash
   npx firebase-tools@14 deploy --only functions --project <testing project id>
   ```

   **Always name the project:** without `--project` it deploys to production.

If the testing site is a separate Vercel project, add the domains there, link this folder to that project, and use `--allow-uat` in place of `--target=preview`. Check which project the folder is linked to before each run.

Search engines are told not to list any `uat.` address. QR codes made on the testing site open the testing site, so don't print those for real use.

## 7. Check

- Add a property on uat.easystay.in. It must appear in the testing project and **not** in `easy-stay-b8014`.
- Sign in on uat.admin.easystay.in and approve an owner there.
- Open easystay.in: listings, photos and sign-in work as before.

## Before real users arrive on production

- **Remove the demo data.** Preview what is public first; this deletes exactly what the demo script wrote to that account, and it only works on the machine that wrote it (it reads `.seed/`):

  ```bash
  npm run seed:account -- <owner email> --remove --env=prod --live
  ```

  Other test accounts, listings and QR codes have to be removed by hand in the admin console. QR codes for a removed listing stop opening it.
- Firestore → **Backups**: turn on a daily schedule, and point-in-time recovery if you want it.
- Give the photo bucket a custom domain if it still uses an `r2.dev` address, which is rate-limited.
- Block `/owners-kyc-docs/` and `/docs/` (tenants' documents) on that domain: Security → WAF → custom rule, `URI Path starts with` either one → Block.
- The mobile app's current settings are production's, so its first release can use them. Its test builds use production too until they get the testing project's settings.
