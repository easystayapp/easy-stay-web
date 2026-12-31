"use client";

import { ShieldUser, UserRoundPlus } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { CardHead, ConfirmButton, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet } from "@/components/admin/ui";
import { RowButtons, Table, td } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { adminFetch } from "@/lib/client/admin-api";
import type { AdminTeam } from "@/types/api";

/** Who can open this console. A super admin adds people by email and removes them. */
export default function Team() {
  const { data: loaded, error, loading, reload } = useAdminGet<AdminTeam>("/team");
  const [changed, setChanged] = useState<AdminTeam | null>(null);
  const data = changed ?? loaded;
  const [email, setEmail] = useState("");
  const add = useAction();
  const remove = useAction();
  return (
    <>
      <PageHeader title="Admin team" description="The people who can open this console. Every admin can do everything in it except change this list." />
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the team: {error}</ErrorCallout>}
      {data?.canManage && (
        <Panel icon={UserRoundPlus} title="Add an admin">
          <form
            className="flex flex-wrap items-end gap-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void add.run(async () => {
                setChanged(await adminFetch<AdminTeam>("/team", { method: "POST", body: { email } }));
                setEmail("");
              }, "Added. They can sign in to the console now.");
            }}
          >
            <Field label="Email" hint="The Google account they sign in with. They must have signed in at easystay.in once." className="w-80 max-w-full">
              <input className={field} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Button type="submit" size="sm" loading={add.busy} disabled={!email.trim()}>Add admin</Button>
          </form>
          <Note error={add.error} done={add.done} />
        </Panel>
      )}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : (
        data && (
          <section className="admin-card overflow-hidden rounded-2xl">
            <CardHead title="Admins" icon={ShieldUser} right={<span className="text-xs text-muted-2 tabular-nums">{data.items.length}</span>} />
            <Note error={remove.error} done={remove.done} />
            <Table head={["Person", "Kind", ""]} min="34rem">
              {data.items.map((m) => (
                <tr key={m.uid}>
                  <td className={td("first")}>
                    <Link href={`/users?uid=${encodeURIComponent(m.uid)}&from=team`} className="font-bold text-ink hover:text-brand-dark">{m.name || m.email || "No name"}</Link>
                    {m.self && <span className="ml-2 text-xs text-muted-2">You</span>}
                    {m.name && m.email && <span className="block text-muted-2">{m.email}</span>}
                  </td>
                  <td className={td()}>
                    <span className="flex flex-wrap gap-1.5">
                      {m.kind === "super" ? <Pill tone="violet">Super admin</Pill> : <Pill tone="blue">Admin</Pill>}
                      {m.banned && <Pill tone="red">Banned: no access</Pill>}
                    </span>
                  </td>
                  <td className={td("last")}>
                    <RowButtons>
                      {data.canManage && m.kind === "added" && !m.self && (
                        <ConfirmButton
                          size="xs"
                          confirmText="Yes, remove"
                          disabled={remove.busy}
                          onConfirm={() => void remove.run(async () => setChanged(await adminFetch<AdminTeam>(`/team/${encodeURIComponent(m.uid)}`, { method: "DELETE" })), "Removed. Their access ends within a minute.")}
                        >
                          Remove
                        </ConfirmButton>
                      )}
                    </RowButtons>
                  </td>
                </tr>
              ))}
            </Table>
            <p className="border-t border-ink/[0.07] px-5 py-3 text-xs text-muted-2">
              {data.canManage ? "Super admins are set in the Firebase console and can’t be removed here." : "Only a super admin can add or remove admins."}
            </p>
          </section>
        )
      )}
    </>
  );
}
