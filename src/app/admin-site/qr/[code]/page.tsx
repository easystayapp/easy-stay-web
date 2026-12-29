"use client";

import { ArrowLeft, Building2, ExternalLink, House, Link2, Plus, Printer, QrCode, UserRoundPlus } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useSuperAdmin } from "@/components/admin/admin-shell";
import { OwnerForm, newListingHref } from "@/components/admin/field/parts";
import { QR, QrStatus, assignQr, propertyHref, qrHref, qrPrintHref } from "@/components/admin/qr/parts";
import { ConfirmButton, ErrorCallout, ListSkeleton, Note, PageHeader, Pager, Panel, field, useAction, useAdminGet, usePaged } from "@/components/admin/ui";
import { CopyLinkButton } from "@/components/manage/website-link";
import { Button, ButtonLink } from "@/components/ui/button";
import { adminFetch, dateIN } from "@/lib/client/admin-api";
import type { QrDetail, QrProperty, QrPropertyList } from "@/types/api";

/** One QR code: where a scan of a blank code lands the team, to assign it on the spot. */
export default function QrCodePage() {
  const { code } = useParams<{ code: string }>();
  const { data, error, loading, reload } = useAdminGet<QrDetail>(qrHref(code));
  return (
    <>
      <PageHeader title={`QR code ${data?.code ?? code}`} description="A scan opens the property this code is assigned to." />
      <Link href={QR} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden /> QR codes
      </Link>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t open this QR code: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : (
        data && (
          <>
            <Details d={data} onDone={() => void reload()} />
            {!data.target && <Assign code={data.code} onDone={() => void reload()} />}
          </>
        )
      )}
    </>
  );
}

function Details({ d, onDone }: { d: QrDetail; onDone: () => void }) {
  const act = useAction();
  const superAdmin = useSuperAdmin();
  const p = d.property;
  return (
    <Panel icon={QrCode} title="This code" right={<QrStatus row={d} />}>
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted-2">QR link</dt>
        <dd className="break-all">{d.url}</dd>
        {p && (
          <>
            <dt className="text-muted-2">Property</dt>
            <dd>
              <Link href={propertyHref(p)} className="font-bold">{p.name}</Link>
              <span className="block text-muted-2">{[p.ownerName, p.place].filter(Boolean).join(" · ")}</span>
            </dd>
            <dt className="text-muted-2">Website link</dt>
            <dd className="break-all">
              {d.opens ? (
                <a href={d.opens} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1">
                  {d.opens} <ExternalLink className="size-3.5 shrink-0" aria-hidden /><span className="sr-only"> (new tab)</span>
                </a>
              ) : (
                <span className="font-semibold text-warn">No room is online, so a scan says there is nothing to let. Put a room online from the property’s page.</span>
              )}
            </dd>
          </>
        )}
        <dt className="text-muted-2">Made</dt>
        <dd>{dateIN(d.createdAt)}{d.label && ` · ${d.label}`}{d.assignedAt != null && ` · Assigned ${dateIN(d.assignedAt)}`}</dd>
      </dl>
      {d.target && !p && <p className="mt-3 text-sm font-semibold text-brand-dark">Its property was deleted.{d.source === "batch" && (superAdmin ? " Unassign the code to use it for another one." : " Ask a super admin to unassign the code.")}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <CopyLinkButton url={d.url} />
        <ButtonLink href={qrPrintHref({ code: d.code })} size="sm" variant="neutral"><Printer aria-hidden /> Print</ButtonLink>
        {superAdmin && d.target && d.source === "batch" && (
          <ConfirmButton
            confirmText="Yes, unassign"
            disabled={act.busy}
            onConfirm={() =>
              void act.run(async () => {
                await adminFetch(qrHref(d.code), { method: "DELETE" });
                onDone();
              }, "Unassigned. The code is blank again.")
            }
          >
            Unassign
          </ConfirmButton>
        )}
      </div>
      <Note error={act.error} done={act.done} />
    </Panel>
  );
}

/** A property's website link or id, as opposed to words of its name. */
const isLink = (q: string) => q.includes("/properties/") || /^(?=.*\d)[A-Za-z0-9_-]{18,}$/.test(q);

function Assign({ code, onDone }: { code: string; onDone: () => void }) {
  const router = useRouter();
  const act = useAction();
  const [find, setFind] = useState("");
  const [newOwner, setNewOwner] = useState(false);
  const typed = find.trim();
  const lookup = isLink(typed);
  const { data, error, loading } = useAdminGet<QrPropertyList>(`/qr/properties${lookup ? `?find=${encodeURIComponent(typed)}` : ""}`);
  const q = typed.toLowerCase();
  const rows = (data?.items ?? []).filter((p) => lookup || !q || [p.name, p.ownerName, p.place].some((s) => s?.toLowerCase().includes(q)));
  const paged = usePaged(rows, q, 10);
  const assign = (p: QrProperty) =>
    act.run(async () => {
      await assignQr(code, p);
      onDone();
    }, `Assigned to ${p.name}.`);
  return (
    <>
      <Panel icon={Link2} title="Assign to a property already on EasyStay">
        <input
          type="search"
          aria-label="Find a property"
          placeholder="Name, owner or area, or paste its website link"
          className={field}
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
        <Note error={act.error} />
        {error && <p role="alert" className="mt-3 text-sm font-semibold text-brand-dark">Couldn’t load the properties: {error}</p>}
        {loading && !data && <p className="mt-3 text-sm text-muted-2">Loading properties…</p>}
        {data && rows.length === 0 && !loading && <p className="mt-3 text-sm text-muted-2">No property matches. {data.capped && "Paste its website link to find it. "}If it is new, add it below.</p>}
        <ul className="mt-2 divide-y divide-ink/[0.07]">
          {paged.rows.map((p) => (
            <li key={`${p.kind}:${p.id}`} className="flex items-center gap-3 py-2.5 text-sm">
              {p.kind === "building" ? <Building2 className="size-4 shrink-0 text-muted-2" aria-hidden /> : <House className="size-4 shrink-0 text-muted-2" aria-hidden />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{p.name}</span>
                <span className="block truncate text-muted-2">{[p.ownerName, p.place].filter(Boolean).join(" · ")}</span>
              </span>
              <Button size="sm" variant="soft" disabled={act.busy} aria-label={`Assign to ${p.name}`} onClick={() => void assign(p)}>Assign</Button>
            </li>
          ))}
        </ul>
        <Pager {...paged} />
      </Panel>

      <Panel icon={UserRoundPlus} title="Or add a new property">
        <p className="mb-3 max-w-[65ch] text-sm text-muted-2">This code is assigned to the property as soon as you save it.</p>
        {newOwner ? (
          <OwnerForm onCancel={() => setNewOwner(false)} onSaved={(o) => router.push(newListingHref(o.id, code))} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setNewOwner(true)}><UserRoundPlus aria-hidden /> New owner</Button>
            <ButtonLink href={newListingHref(undefined, code)} size="sm" variant="neutral"><Plus aria-hidden /> Owner already added</ButtonLink>
          </div>
        )}
      </Panel>
    </>
  );
}
