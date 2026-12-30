/**
 * accountCleanup: a sign-in deleted straight in the Firebase console leaves the profile
 * (users/{uid}) behind. The same person signing in again gets a new account, and then there are two
 * profiles with one email. This removes what was left: the profile and its inbox.
 *
 * It deletes nothing when other records depend on the account (properties, listings, ID documents, a
 * live stay or a running plan): those need a person's decision. The profile then stays, tagged
 * "Sign-in deleted" in the admin console, where Delete account finishes the job.
 *
 * The website, the console and the app delete the profile before the sign-in, so for them there is
 * nothing left to do here.
 */
import type { Firestore } from "firebase-admin/firestore";

/** Collections whose documents name their owner in `ownerId`. */
const OWNED = ["buildings", "properties", "verifications"] as const;

export type Cleanup = { deleted: true } | { deleted: false; why: string };

export async function removeLeftProfile(db: Firestore, uid: string, hasSignIn: (uid: string) => Promise<boolean>, now = Date.now()): Promise<Cleanup> {
  // An event can arrive late or twice; the account may have been restored under the same id.
  if (await hasSignIn(uid)) return { deleted: false, why: "the sign-in exists" };
  const ref = db.collection("users").doc(uid);
  const [profile, ...owned] = await Promise.all([
    ref.get(),
    ...OWNED.map((c) => db.collection(c).where("ownerId", "==", uid).limit(1).get()),
  ]);
  const held = OWNED.filter((_, i) => !owned[i].empty) as string[];
  if (profile.get("activeTenancyId")) held.push("a stay");
  if (Number(profile.get("plan")?.activeUntil ?? 0) > now) held.push("a running plan");
  if (held.length) return { deleted: false, why: `it still has ${held.join(", ")}` };
  // With its subcollections: deleting only the document would leave the inbox.
  await db.recursiveDelete(ref);
  return { deleted: true };
}
