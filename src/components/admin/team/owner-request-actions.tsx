"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Note, field, useAction } from "@/components/admin/ui";
import { adminFetch } from "@/lib/client/admin-api";

/** Approve (role → owner) or reject with a reason the person reads in the app. */
export function OwnerRequestActions({
  uid,
  onDone,
  align = "start",
}: {
  uid: string;
  /** Told which way it went, so a list can show the outcome in place. */
  onDone: (decision: "approve" | "reject") => void;
  /** "end" right-aligns the buttons on wider screens, for a row with the actions on the right. */
  align?: "start" | "end";
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, error, done, run } = useAction();
  const decide = (decision: "approve" | "reject") =>
    run(
      async () => {
        await adminFetch(`/owner-requests/${encodeURIComponent(uid)}`, { method: "POST", body: { decision, reason } });
        onDone(decision);
      },
      decision === "approve"
        ? "Approved. They’re told within 15 minutes and get 6 months of free premium."
        : "Rejected. They see your reason and can ask again.",
    );

  return (
    <div>
      {rejecting ? (
        <>
          <Field label="Why we couldn’t approve them" hint="They read this in the app, with a button to update their details and ask again.">
            <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus />
          </Field>
          <div className={`mt-2 flex gap-2 ${align === "end" ? "md:justify-end" : ""}`}>
            <Button size="sm" variant="destructive" disabled={busy || !reason.trim()} onClick={() => decide("reject")}>
              Reject request
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRejecting(false)}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <div className={`flex flex-wrap gap-2 ${align === "end" ? "md:justify-end" : ""}`}>
          <Button size="sm" disabled={busy} onClick={() => decide("approve")}>
            Approve
          </Button>
          <Button size="sm" variant="neutral" disabled={busy} onClick={() => setRejecting(true)}>
            Reject
          </Button>
        </div>
      )}
      <Note error={error} done={done} />
    </div>
  );
}
