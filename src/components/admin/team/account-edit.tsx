"use client";

import { Trash2, UserRoundPen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmButton, ErrorCallout, Field, Note, Panel, field, useAction, useAdminGet } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { WhatsAppLabel } from "@/components/ui/whatsapp-icon";
import { AdminApiError, adminFetch, fieldProblem } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminAccountEdit } from "@/types/api";

const shown = (p: string | null) => (p ? formatPhone(p) : "");

function Form({ a, onSaved }: { a: AdminAccountEdit; onSaved: () => void }) {
  const [name, setName] = useState(a.name);
  const [phone, setPhone] = useState(shown(a.phone));
  const [contact, setContact] = useState(shown(a.owner?.contactPhone ?? null));
  const [whatsapp, setWhatsapp] = useState(shown(a.owner?.whatsappPhone ?? null));
  const [enabled, setEnabled] = useState(a.owner?.enabled ?? false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const act = useAction();
  const bad = (k: string) => (problems[k] ? true : undefined);
  // The server names each field it refused; that field's own problem goes under it.
  const why = (k: string) => fieldProblem(problems, k, act.error);
  const placed = Object.keys(problems).some((k) => ["name", "phone", "contactPhone", "whatsappPhone"].includes(k));
  const save = () =>
    act.run(async () => {
      setProblems({});
      try {
        await adminFetch(`/users/${encodeURIComponent(a.id)}/account`, {
          method: "PUT",
          body: { name, phone, ...(a.owner ? { owner: { enabled, contactPhone: contact, whatsappPhone: whatsapp } } : {}) },
        });
        onSaved();
      } catch (e) {
        if (e instanceof AdminApiError && e.details) setProblems(e.details);
        throw e;
      }
    }, "Saved.");
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 *:min-w-0 sm:grid-cols-2">
        <Field label="Name" error={why("name")}>
          <input className={field} maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={bad("name")} />
        </Field>
        <Field label="Mobile number" optional error={why("phone")}>
          <input className={field} type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={bad("phone")} />
        </Field>
        {a.owner && (
          <>
            <Field label="Listing contact number" error={why("contactPhone")} hint="Seekers call this. A change is copied onto all their listings.">
              <input className={field} type="tel" inputMode="tel" autoComplete="off" value={contact} onChange={(e) => setContact(e.target.value)} aria-invalid={bad("contactPhone")} />
            </Field>
            <Field label={<WhatsAppLabel>WhatsApp number</WhatsAppLabel>} optional error={why("whatsappPhone")} hint="Only if it differs from the contact number.">
              <input className={field} type="tel" inputMode="tel" autoComplete="off" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} aria-invalid={bad("whatsappPhone")} />
            </Field>
            <label className="flex cursor-pointer gap-2.5 text-sm sm:col-span-2">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              <span>
                <span className="block font-bold">Owner tools on</span>
                <span className="block max-w-[60ch] text-muted-2">Off hides Manage for this person, as when they switch it off themselves. It doesn’t change their role: to stop an owner, block them under Access.</span>
              </span>
            </label>
          </>
        )}
      </div>
      <div className="mt-4">
        <Button type="submit" size="sm" loading={act.busy}>Save changes</Button>
      </div>
      <Note error={placed ? null : act.error} done={act.done} />
    </form>
  );
}

/** Corrects a person's name and numbers; for an owner, the number on their listings and owner tools. */
export function AccountEdit({ uid, onSaved }: { uid: string; onSaved: () => void }) {
  // `fresh`: the form writes back what it opened with, so it opens only on an answer asked for after this panel did.
  const { data, error, reload } = useAdminGet<AdminAccountEdit>(`/users/${encodeURIComponent(uid)}/account`, { fresh: true });
  return (
    <>
      <Panel icon={UserRoundPen} title="Edit details">
        {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load these details: {error}</ErrorCallout>}
        {data && (
          <Form
            key={data.id}
            a={data}
            onSaved={() => {
              void reload();
              onSaved();
            }}
          />
        )}
      </Panel>
    </>
  );
}

/** Deletes the account for good, with the reason kept in the audit log. */
export function DeleteAccount({ uid, name }: { uid: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const act = useAction();
  return (
    <Panel icon={Trash2} title="Delete account">
      <p className="max-w-[62ch] text-sm text-muted-2">
        Removes {name || "this person"}’s profile, their listings and their sign-in for good, the same as when someone deletes their own account. Chats keep the other person’s side under “Deleted user”. To only stop someone using EasyStay, ban the account under Access instead.
      </p>
      {open ? (
        <div className="mt-3">
          <Field label="Reason" hint="Kept in the audit log. For example: asked by phone on 25 Dec.">
            <input className={field} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <ConfirmButton
              confirmText="Yes, delete permanently"
              disabled={act.busy || !reason.trim()}
              onConfirm={() =>
                void act.run(async () => {
                  await adminFetch(`/users/${encodeURIComponent(uid)}/account`, { method: "DELETE", body: { reason } });
                  router.push("/users");
                }, "Deleted.")
              }
            >
              Delete account
            </ConfirmButton>
            <Button size="sm" variant="ghost" disabled={act.busy} onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <Button className="mt-3" size="sm" variant="neutral" onClick={() => setOpen(true)}>Delete this account…</Button>
      )}
      <Note error={act.error} />
    </Panel>
  );
}
