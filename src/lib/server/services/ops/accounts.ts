/** Changing and deleting a person's account from the admin console. */
import { DomainError } from "@/lib/domain/errors";
import { normalizeIndianMobile } from "@/lib/domain/format";
import type { OwnerSettings } from "@/lib/domain/types";
import type { AdminAccountEdit } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, requireAdmin } from "./guard";
import { eraseAccount, erasureBlock, signInLeft } from "./privacy";
import { text } from "./team-shared";

async function load(repos: Repositories, uid: string) {
  const u = await repos.users.get(uid);
  if (!u) throw new DomainError("not_found", "User not found.");
  return u;
}

const editOf = (u: Awaited<ReturnType<typeof load>>): AdminAccountEdit => ({
  id: u.id,
  name: u.displayName,
  phone: u.phone ?? null,
  owner: u.owner ? { enabled: u.owner.enabled, contactPhone: u.owner.contactPhone, whatsappPhone: u.owner.whatsappPhone } : null,
});

export async function getAccountEdit(repos: Repositories, auth: AuthUser, uid: string): Promise<AdminAccountEdit> {
  await requireAdmin(repos, auth);
  return editOf(await load(repos, uid));
}

function mobile(v: unknown, key: string, errors: Record<string, string>, required: boolean): string | null {
  const raw = text(v, 20);
  if (!raw) {
    if (required) errors[key] = "Enter a 10-digit mobile number.";
    return null;
  }
  const n = normalizeIndianMobile(raw);
  if (!n) errors[key] = "Enter a valid 10-digit mobile number.";
  return n;
}

/**
 * Body: { name, phone, owner?: { enabled, contactPhone, whatsappPhone } }. `owner` is read only for
 * someone who has owner settings. A new contact number is copied onto each of their listings,
 * as it is when the owner changes it themselves.
 */
export async function updateAccount(repos: Repositories, auth: AuthUser, uid: string, body: Record<string, unknown>): Promise<AdminAccountEdit> {
  await requireAdmin(repos, auth);
  const u = await load(repos, uid);
  const errors: Record<string, string> = {};
  const name = text(body.name, 60);
  if (name.length < 2) errors.name = "Enter the name.";
  const phone = mobile(body.phone, "phone", errors, false);
  let owner: OwnerSettings | null = u.owner ?? null;
  const o = body.owner as Record<string, unknown> | null | undefined;
  if (u.owner && o && typeof o === "object") {
    const contactPhone = mobile(o.contactPhone, "contactPhone", errors, true);
    const whatsapp = mobile(o.whatsappPhone, "whatsappPhone", errors, false);
    owner = {
      ...u.owner,
      enabled: typeof o.enabled === "boolean" ? o.enabled : u.owner.enabled,
      contactPhone: contactPhone ?? u.owner.contactPhone,
      whatsappPhone: whatsapp && whatsapp !== contactPhone ? whatsapp : null,
    };
  }
  const first = Object.values(errors)[0];
  if (first) throw new DomainError("invalid_input", first, errors);

  await repos.users.update(uid, { displayName: name, phone, ...(owner ? { owner } : {}), updatedAt: new Date() });
  if (owner && u.owner && owner.contactPhone !== u.owner.contactPhone) {
    for (const p of await repos.properties.listByOwner(uid)) {
      if (p.contact.phone !== owner.contactPhone) await repos.properties.update(p.id, { contact: { ...p.contact, phone: owner.contactPhone } });
    }
  }
  await audit(repos, {
    actorId: auth.uid, action: "user.edit", targetType: "user", targetId: uid,
    before: { name: u.displayName, phone: u.phone ?? null, contactPhone: u.owner?.contactPhone ?? null, ownerTools: u.owner?.enabled ?? null },
    after: { name, phone, contactPhone: owner?.contactPhone ?? null, ownerTools: owner?.enabled ?? null },
  });
  return editOf(await load(repos, uid));
}

/**
 * Deletes an account as the person's own "delete my account" does: their listings and profile go,
 * chats keep the other side's copy under "Deleted user", and the sign-in is removed. Body: { reason }.
 * Refused for an admin, for someone with a paid plan still running, and for an owner who still has
 * properties with rooms (their tenants' records hang on those).
 */
export async function deleteAccount(repos: Repositories, auth: AuthUser, uid: string, body: Record<string, unknown>) {
  await requireAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (!reason) throw new DomainError("invalid_input", "Say why this account is being deleted.", { reason: "required" });
  if (uid === auth.uid) throw new DomainError("forbidden", "You can’t delete your own account here.");
  const u = await repos.users.get(uid);
  // No profile: gone already, unless an earlier try removed the data and then couldn't remove
  // the sign-in. That one is finished by running the deletion again.
  if (!u && !(await signInLeft(uid))) throw new DomainError("not_found", "User not found.");
  const block = await erasureBlock(repos, uid);
  if (block === "admin") throw new DomainError("conflict", "This person is an admin. Remove them from the admin team first.");
  if (block === "plan") throw new DomainError("conflict", "This person has a paid plan that is still running. End the plan first.");
  if (block === "rooms") throw new DomainError("conflict", "This owner still has properties with rooms and tenant records. Those must be removed first.");
  const listings = (await repos.properties.listByOwner(uid)).length;
  await eraseAccount(repos, uid, { actorId: auth.uid, action: "user.delete", targetType: "user", targetId: uid, before: { name: u?.displayName ?? null, email: u?.email ?? null, listings }, after: null, note: reason });
  return { ok: true, listings };
}
