"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Note, field, useAction } from "@/components/admin/ui";
import { adminFetch } from "@/lib/client/admin-api";

export type Decision = "approve" | "reject" | "stop" | "allow";

const DONE: Record<Decision, string> = {
  approve: "Approved. They’re told within 15 minutes and get 6 months of free premium.",
  reject: "Rejected. They see your reason and can ask again.",
  stop: "Stopped. They can’t ask to be an owner again until you let them.",
  allow: "Done. They can update their details and ask again.",
};

/**
 * What the team can do with an owner request:
 *   pending   approve (role → owner), reject with a reason they read, or stop them asking
 *   rejected  stop them asking again
 *   stopped   let them ask again
 * Stopping sets role "blocked", which the shared rules keep out of the queue for good.
 */
export function OwnerRequestActions({
  uid,
  onDone,
  state = "pending",
  align = "start",
}: {
  uid: string;
  /** Told which way it went, so a list can show the outcome in place. */
  onDone: (decision: Decision) => void;
  state?: "pending" | "rejected" | "stopped";
  /** "end" right-aligns the buttons on wider screens, for a row with the actions on the right. */
  align?: "start" | "end";
}) {
  const [asking, setAsking] = useState<"reject" | "stop" | null>(null);
  const [reason, setReason] = useState("");
  const { busy, error, done, run } = useAction();
  const decide = (decision: Decision) =>
    run(async () => {
      await adminFetch(`/owner-requests/${encodeURIComponent(uid)}`, { method: "POST", body: { decision, reason } });
      setAsking(null);
      setReason("");
      onDone(decision);
    }, DONE[decision]);
  const row = `flex flex-wrap gap-2 ${align === "end" ? "md:justify-end" : ""}`;

  return (
    <div>
      {asking ? (
        <>
          {asking === "reject" ? (
            <Field label="Why we couldn’t approve them" hint="They read this in the app, with a button to update their details and ask again.">
              <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus />
            </Field>
          ) : (
            <Field label="Why stop them asking" hint="Kept in the audit log. They’re told EasyStay can’t take owner requests from this account.">
              <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus />
            </Field>
          )}
          <div className={`mt-2 ${row}`}>
            <Button size="sm" variant="destructive" disabled={busy || !reason.trim()} onClick={() => decide(asking)}>
              {asking === "reject" ? "Reject request" : "Stop them asking"}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(null)}>
              Cancel
            </Button>
          </div>
        </>
      ) : state === "stopped" ? (
        <>
          <p className="mb-2 text-xs text-muted-2">They can’t ask to be an owner. Letting them puts them back as turned down, free to update their details and ask again.</p>
          <div className={row}>
            <Button size="sm" variant="neutral" disabled={busy} onClick={() => decide("allow")}>
              Let them ask again
            </Button>
          </div>
        </>
      ) : (
        <div className={row}>
          {state === "pending" && (
            <>
              <Button size="sm" disabled={busy} onClick={() => decide("approve")}>
                Approve
              </Button>
              <Button size="sm" variant="neutral" disabled={busy} onClick={() => setAsking("reject")}>
                Reject
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" className="text-brand-dark" disabled={busy} onClick={() => setAsking("stop")}>
            Stop them asking
          </Button>
        </div>
      )}
      <Note error={error} done={done} />
    </div>
  );
}
