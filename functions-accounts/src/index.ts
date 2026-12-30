/**
 * accountCleanup: see ./accounts.ts. In a package (codebase "accounts" in firebase.json) of its own, as
 * it needs no settings: the cacheSync functions can't be deployed without their secret.
 */
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import * as v1 from "firebase-functions/v1";
import { removeLeftProfile } from "./accounts";

initializeApp();

const hasSignIn = (uid: string) =>
  getAuth().getUser(uid).then(
    () => true,
    (e: { code?: string }) => {
      if (e?.code === "auth/user-not-found") return false;
      throw e;
    },
  );

/** See ./accounts.ts. Account deletions are only sent to 1st gen functions. Retried until it succeeds. */
export const accountCleanup = v1
  .region("asia-south1")
  .runWith({ failurePolicy: true, memory: "256MB", timeoutSeconds: 60, maxInstances: 5 })
  .auth.user()
  .onDelete(async (user) => {
    const r = await removeLeftProfile(getFirestore(), user.uid, hasSignIn);
    if (r.deleted) logger.info("accountCleanup: profile removed", { uid: user.uid });
    else logger.warn(`accountCleanup: profile kept, ${r.why}`, { uid: user.uid });
  });
