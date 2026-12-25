"use client";

import { useEffect, useState } from "react";
import { ConfirmButton, Field, Note, field, useAction } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { adminFetch } from "@/lib/client/admin-api";

let asked: Promise<boolean> | null = null;
/** Whether the signed-in admin is a super admin. Asked once per page load. */
export function useSuperAdmin(): boolean {
  const [yes, setYes] = useState(false);
  useEffect(() => {
    let live = true;
    asked ??= adminFetch<{ superAdmin?: boolean }>("/me").then((m) => m.superAdmin === true, () => false);
    void asked.then((v) => {
      if (live) setYes(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return yes;
}

/**
 * Deletes a record for good, with a reason kept in the audit log. Only a super admin sees it:
 * the rest of the team closes or decides records instead. `path` is the admin API path to DELETE.
 */
export function SuperDelete({ path, what, onDone }: { path: string; what: string; onDone: () => void }) {
  const superAdmin = useSuperAdmin();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const act = useAction();
  if (!superAdmin) return null;
  return (
    <div className="mt-4 border-t border-ink/[0.07] pt-3">
      {open ? (
        <>
          <Field label={`Why delete ${what}`} hint="Kept in the audit log. Deleting can’t be undone.">
            <input className={field} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          </Field>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <ConfirmButton
              size="xs"
              confirmText="Yes, delete permanently"
              disabled={act.busy || !reason.trim()}
              onConfirm={() =>
                void act.run(async () => {
                  await adminFetch(path, { method: "DELETE", body: { reason } });
                  onDone();
                }, "Deleted.")
              }
            >
              Delete
            </ConfirmButton>
            <Button size="xs" variant="ghost" disabled={act.busy} onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </>
      ) : (
        <button type="button" className="text-xs font-bold text-muted-2 underline-offset-2 hover:text-brand-dark hover:underline" onClick={() => setOpen(true)}>
          Delete {what}…
        </button>
      )}
      <Note error={act.error} />
    </div>
  );
}
