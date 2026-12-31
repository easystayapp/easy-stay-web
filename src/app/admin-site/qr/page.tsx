"use client";

import { Printer, QrCode, ScanLine } from "lucide-react";
import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { Suspense, useState } from "react";
import { useSuperAdmin } from "@/components/admin/admin-shell";
import { QrStatus, propertyHref, qrHref, qrPrintHref } from "@/components/admin/qr/parts";
import { CardHead, EmptyState, ErrorCallout, Field, ListSkeleton, Note, Notice, PageHeader, Pager, Panel, Segmented, field, useAction, useAdminGet, usePaged, useUrlState } from "@/components/admin/ui";
import { RowButtons, Table, Toolbar, stackedLabel, td } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { adminFetch, dateIN } from "@/lib/client/admin-api";
import { QR_BATCH_MAX, parseQrCode } from "@/lib/domain/qr";
import type { QrBatch, QrList } from "@/types/api";

const TABS = [["all", "All"], ["blank", "Not assigned"], ["assigned", "Assigned"]] as const;
type Tab = (typeof TABS)[number][0];
const VIEW = { tab: "all", q: "" };

export default function Page() {
  const superAdmin = useSuperAdmin();
  return (
    <>
      <PageHeader title="QR codes" description="Print QR codes first, then scan each one at the property to assign it." />
      {superAdmin ? (
        <Suspense>
          <Codes />
        </Suspense>
      ) : (
        // Any admin assigns a code they have in hand; making and listing them is a super admin's.
        <OpenCode />
      )}
    </>
  );
}

function Generate() {
  const router = useRouter();
  const act = useAction();
  const [count, setCount] = useState("12");
  const [label, setLabel] = useState("");
  const make = () =>
    act.run(async () => {
      const made = await adminFetch<QrBatch>("/qr", { method: "POST", body: { count: Number(count), label } });
      router.push(made.codes.length === 1 ? qrHref(made.codes[0]) : qrPrintHref({ batch: made.batch }));
    }, "QR codes made.");
  return (
    <Panel icon={QrCode} title="Generate QR codes">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void make();
        }}
        className="flex flex-wrap items-start gap-3"
      >
        <Field label="How many" hint={`1 to ${QR_BATCH_MAX}, 12 to a page`} className="w-40">
          <input className={field} type="number" inputMode="numeric" min={1} max={QR_BATCH_MAX} value={count} onChange={(e) => setCount(e.target.value)} />
        </Field>
        <Field label="Label" optional hint="To find them later: an area or a person." className="min-w-48 flex-1">
          <input className={field} maxLength={60} placeholder="Madhapur, January" value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Button type="submit" size="sm" className="mt-5" loading={act.busy}>Generate</Button>
      </form>
      <Note error={act.error} />
    </Panel>
  );
}

function OpenCode() {
  const router = useRouter();
  const [raw, setRaw] = useState("");
  const [bad, setBad] = useState(false);
  return (
    <Panel icon={ScanLine} title="Assign a printed code">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const code = parseQrCode(raw);
          if (code) router.push(qrHref(code));
          else setBad(true);
        }}
        className="flex items-start gap-3"
      >
        <Field label="Code under the QR" hint="Or scan it with your phone’s camera." error={bad && "That isn’t a QR code of ours: it has 10 letters and numbers."} className="min-w-0 flex-1">
          <input
            className={field}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            value={raw}
            aria-invalid={bad || undefined}
            onChange={(e) => {
              setRaw(e.target.value);
              setBad(false);
            }}
          />
        </Field>
        <Button type="submit" size="sm" variant="neutral" className="mt-5">Open</Button>
      </form>
    </Panel>
  );
}

function Codes() {
  const { data, error, loading, reload } = useAdminGet<QrList>("/qr");
  const [{ tab: tabParam, q: find }, setUrl] = useUrlState(VIEW);
  const tab: Tab = TABS.some(([t]) => t === tabParam) ? (tabParam as Tab) : "all";
  const q = find.trim().toLowerCase();
  const matching = (data?.items ?? []).filter((r) => !q || [r.code, r.label, r.property?.name, r.property?.ownerName, r.property?.place].some((s) => s?.toLowerCase().includes(q)));
  const by: Record<Tab, typeof matching> = { all: matching, blank: matching.filter((r) => !r.target), assigned: matching.filter((r) => r.target) };
  const paged = usePaged(by[tab], `${tab}:${q}`);
  return (
    <>
      <div className="grid items-start gap-x-4 lg:grid-cols-2">
        <Generate />
        <OpenCode />
      </div>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the QR codes: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : data && data.items.length === 0 ? (
        <EmptyState title="No QR codes yet">Generate a page of them, print it, and assign each code when you put it up at a property.</EmptyState>
      ) : (
        data && (
          <>
            {data.capped && <Notice>Showing the newest {data.items.length} codes. Open an older one by its code above.</Notice>}
            <Toolbar>
              <Segmented label="Which codes" options={TABS} value={tab} onChange={(t) => setUrl({ tab: t })} counts={{ all: by.all.length, blank: by.blank.length, assigned: by.assigned.length }} />
              <input
                type="search"
                aria-label="Find a QR code"
                placeholder="Find by code, label or property"
                className="admin-field h-10 w-full sm:w-64 rounded-xl px-3 text-sm text-ink outline-none"
                value={find}
                onChange={(e) => setUrl({ q: e.target.value })}
              />
            </Toolbar>
            <section className="admin-card overflow-hidden rounded-2xl">
              <CardHead title="QR codes" icon={QrCode} />
              {paged.total === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-muted-2">Nothing matches.</p>
              ) : (
                <Table head={["Code", "Status", "Property", "Made", ""]} min="40rem">
                  {paged.rows.map((r) => (
                    <tr key={r.code}>
                      <td className={td("first")}>
                        <Link href={qrHref(r.code)} className="font-mono font-bold text-ink hover:text-brand-dark">{r.code}</Link>
                        {r.label && <span className="block text-muted-2">{r.label}</span>}
                      </td>
                      <td className={`${td()} whitespace-nowrap`}><QrStatus row={r} /></td>
                      <td className={td()}>
                        {r.property ? (
                          <>
                            <Link href={propertyHref(r.property)} className="font-semibold">{r.property.name}</Link>
                            <span className="block text-muted-2">{[r.property.ownerName, r.property.place].filter(Boolean).join(" · ")}</span>
                          </>
                        ) : (
                          <span className="text-muted-2">None</span>
                        )}
                      </td>
                      <td className={`${td()} whitespace-nowrap text-muted-2`}>
                        <span className={stackedLabel}>Made </span>{dateIN(r.createdAt)}
                        {r.source === "property" && <span className="block text-xs">For its To-Let board</span>}
                      </td>
                      <td className={td("last")}>
                        <RowButtons>
                          {r.batch && (
                            <ButtonLink href={qrPrintHref({ batch: r.batch })} size="xs" variant="neutral" title="Print the codes made together with this one">
                              <Printer aria-hidden /> Print set
                            </ButtonLink>
                          )}
                          <ButtonLink href={qrHref(r.code)} size="xs" variant={r.target ? "neutral" : "soft"}>{r.target ? "Open" : "Assign"}</ButtonLink>
                        </RowButtons>
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
              <Pager {...paged} />
            </section>
          </>
        )
      )}
    </>
  );
}
