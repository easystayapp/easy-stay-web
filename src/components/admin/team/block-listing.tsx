"use client";

import { Button } from "@/components/ui/button";
import { ConfirmButton, Field, Note, field, useAction } from "@/components/admin/ui";
import { adminFetch } from "@/lib/client/admin-api";
import { useState } from "react";

/**
 * Block (adminBlocked + a reason the owner reads) or unblock a listing. The Worker
 * pauses it, takes it out of search and tells the owner within 15 minutes.
 */
export function BlockListing({ id, blocked, reason, onDone }: { id: string; blocked: boolean; reason: string | null; onDone: () => void }) {
  const [text, setText] = useState("");
  const { busy, error, done, run } = useAction();
  const send = (b: boolean) =>
    run(async () => {
      await adminFetch(`/properties/${encodeURIComponent(id)}/block`, { method: "POST", body: { blocked: b, reason: text } });
      setText("");
      onDone();
    }, b ? "Blocked. The owner is told within 15 minutes." : "Unblocked. The owner can repost it.");

  if (blocked) {
    return (
      <div>
        <p className="text-sm text-muted-2"><span className="font-bold text-ink">Blocked:</span> {reason || "No reason given"}</p>
        <Button className="mt-2" size="sm" variant="neutral" disabled={busy} onClick={() => send(false)}>Unblock</Button>
        <Note error={error} done={done} />
      </div>
    );
  }
  return (
    <div>
      <Field label="Reason" hint="The owner reads this. Within 15 minutes the listing is paused and removed from search.">
        <input className={field} value={text} onChange={(e) => setText(e.target.value)} maxLength={300} />
      </Field>
      <div className="mt-2">
        <ConfirmButton confirmText="Block it now" disabled={busy || !text.trim()} onConfirm={() => send(true)}>Block listing</ConfirmButton>
      </div>
      <Note error={error} done={done} />
    </div>
  );
}
